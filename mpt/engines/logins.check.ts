// A disk that takes its time with the file of a player: a pipe gives it only when this check writes into it.
import { deepStrictEqual, ok, strictEqual } from "node:assert"
import { execFileSync, spawn, type ChildProcess } from "node:child_process"
import { once } from "node:events"
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { open } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { createInterface } from "node:readline"
import { setTimeout as sleep } from "node:timers/promises"
import { findEngine, prepare } from "../src/engines.ts"
import type { Action, Place, Received, Status, Welcome } from "../src/protocol.ts"
import { TestPlayers } from "../src/session.ts"

const PATIENCE = 20_000
/** Longer than the time after which a server asks whether somebody is still there. */
const SLOW = Number(process.argv[2] ?? 12) * 1000
const HOME: Place = [6.5, 66, -3.5]

interface Run {
  server: ChildProcess
  port: number
}

const engine = findEngine("papercut")
await prepare(engine)
const folder = mkdtempSync(join(tmpdir(), "mpt-logins-"))
const world = join(folder, "world")
const files = join(world, "players/data")
const recordings: string[] = []
const running = new Set<ChildProcess>()
const players = new TestPlayers(engine)
process.on("exit", () => running.forEach((server) => server.kill("SIGKILL")))

const ask = <T>(method: string, params: object) => players.rpc.request<T>(method, params)
const enter = (player: string, { port }: Run) => ask("join", { player, port, view: 4 })
const act = (player: string, action: Action) => ask("act", { player, action })

try {
  const first = await start()
  await enter("Slow", first)
  for (let step = 1; step <= 10; step++) {
    await act("Slow", { kind: "move", to: [0.5 + (step * 6) / 10, 66, 0.5 - (step * 4) / 10] })
    await sleep(50)
  }
  await stop(first)

  const file = join(files, readdirSync(files).find((name) => name.endsWith(".dat"))!)
  const content = readFileSync(file)
  waitsForUs(file)
  const second = await start()
  await enter("Alice", second)
  const slow = enter("Slow", second)
  let isIn = false
  void slow.then(() => (isIn = true), () => undefined)
  await others(second)
  ok(!isIn, "somebody plays before the disk has given his file")
  await give(file, content)
  await slow
  // Saving reads it again, and a pipe gives everything only once.
  rmSync(file)
  writeFileSync(file, content)
  deepStrictEqual((await ask<Welcome>("player:welcome", { player: "Slow" })).pos, HOME)
  await stop(second)

  rmSync(file)
  waitsForUs(file)
  const third = await start()
  const never = enter("Slow", third).then(() => "he plays", () => "he is told")
  await sleep(1000)
  await stop(third)
  strictEqual(await never, "he is told")
  ok(statSync(file).isFIFO(), "the server has written the file of somebody who never came in")
  console.log("papercut: nobody waits for the file of somebody else, not even the end of the server")
} finally {
  for (const server of running) server.kill("SIGKILL")
  await players.process.stop()
  for (const recording of recordings) rmSync(resolve(engine.cwd, recording), { force: true })
  rmSync(folder, { recursive: true, force: true })
}
process.exit()

function waitsForUs(file: string): void {
  rmSync(file, { force: true })
  execFileSync("mkfifo", [file])
}

async function give(file: string, content: Buffer): Promise<void> {
  const pipe = await open(file, "w")
  await pipe.writeFile(content)
  await pipe.close()
}

/** Alice plays and Bob comes, while the disk keeps the file of Slow. */
async function others(run: Run): Promise<void> {
  const until = Date.now() + SLOW
  strictEqual((await ask<Status>("status", { port: run.port })).pong, true)
  await enter("Bob", run)
  await ask("leave", { player: "Bob" })
  for (let x = 1; Date.now() < until; x = (x % 5) + 1) {
    await act("Alice", { kind: "move", to: [0.5 + x / 5, 66, 0.5] })
    await sleep(100)
  }
  const { faults } = await ask<Received>("player:received", { player: "Alice" })
  deepStrictEqual(faults, [])
}

async function start(): Promise<Run> {
  const server = spawn(resolve(engine.cwd, engine.server[0]!), ["--port", "0", "--dimension", "flat", "--world", world], { cwd: engine.cwd, stdio: ["ignore", "ignore", "pipe"] })
  running.add(server)
  const log: string[] = []
  const port = await new Promise<number>((found, failed) => {
    createInterface({ input: server.stderr! }).on("line", (line) => {
      log.push(line)
      const recording = / recording to (.+)$/.exec(line)?.[1]
      if (recording) recordings.push(recording)
      const port = / 127\.0\.0\.1:(\d+)/.exec(line)?.[1]
      if (port) found(Number(port))
    })
    server.once("exit", (code) => failed(new Error(`the server ended with ${code} before it was ready\n${log.join("\n")}`)))
  })
  return { server, port }
}

async function stop({ server }: Run): Promise<void> {
  const exited = once(server, "exit") as Promise<[number | null, string | null]>
  server.kill("SIGINT")
  const [code, signal] = await Promise.race([exited, sleep(PATIENCE, [null, "it still runs"] as const, { ref: false })])
  strictEqual(code, 0, `Ctrl-C ended the server with ${code ?? signal}`)
  running.delete(server)
}
