// What the suite cannot ask, because its driver stops the clock: Papercut as people start it, until Ctrl-C.
import { deepStrictEqual, rejects, strictEqual } from "node:assert"
import { spawn } from "node:child_process"
import { once } from "node:events"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { createInterface } from "node:readline"
import { setTimeout as sleep } from "node:timers/promises"
import { findEngine, prepare } from "../src/engines.ts"
import type { Action, Place, Pos, Received, Status, Welcome } from "../src/protocol.ts"
import { TestPlayers } from "../src/session.ts"
import { newsBefore, respawnInstead, withFirstPacket } from "./first-packet.ts"

const PLAYERS = ["Alice", "Bob", "Carol", "Dave"]
const VIEW = 8
/** A circle of this radius with the corners that vanilla adds. */
const CHUNKS_IN_VIEW = 329
const FLOOR_Y = 65
const ABOVE = FLOOR_Y + 1
const PATIENCE = 20_000

interface Block {
  pos: Pos
  state: string
}

const engine = findEngine("papercut")
await prepare(engine)
// Its own one, because a saved world remembers where the players of the last run stood.
const folder = mkdtempSync(join(tmpdir(), "mpt-net-"))
const server = spawn(resolve(engine.cwd, engine.server[0]!), ["--port", "0", "--dimension", "flat", "--world", join(folder, "world")], { cwd: engine.cwd, stdio: ["ignore", "ignore", "pipe"] })
const exited = once(server, "exit") as Promise<[number | null, string | null]>
process.on("exit", () => server.kill("SIGKILL"))
const log: string[] = []
const players = new TestPlayers(engine)

const ask = <T>(method: string, params: object) => players.rpc.request<T>(method, params)
const act = (player: string, action: Action) => ask("act", { player, action })
const received = (player: string) => ask<Received>("player:received", { player })
const blocksOf = async (player: string) => (await ask<{ blocks: Block[] }>("debug:blocks", { player })).blocks

try {
  const port = await portOf()
  strictEqual((await ask<Status>("status", { port })).pong, true)
  await Promise.all(PLAYERS.map((player) => ask("join", { player, port, view: VIEW })))
  for (const player of PLAYERS) {
    deepStrictEqual((await ask<Welcome>("player:welcome", { player })).pos, [0.5, ABOVE, 0.5])
    await sees(player, [0, 0])
  }
  await clicksAreSeen()
  await walk("Alice", [100.5, ABOVE + 10, -40.5])
  await sees("Alice", [6, -3])
  await sees("Bob", [0, 0])

  await ask("join", { player: "Eve", port: await withFirstPacket(port, newsBefore) })
  await rejects(ask("join", { player: "Frank", port: await withFirstPacket(port, respawnInstead) }),
    /the server sent minecraft:respawn before the login packet/)

  server.kill("SIGINT")
  const [code, signal] = await Promise.race([exited, sleep(PATIENCE, [null, "it still runs"] as const, { ref: false })])
  strictEqual(code, 0, `Ctrl-C ended the server with ${code ?? signal}`)
  console.log(`papercut: ${PLAYERS.length} players with ${CHUNKS_IN_VIEW} chunks each, a walk, odd first packets and a clean end`)
} catch (error) {
  console.error(log.join("\n"))
  throw error
} finally {
  server.kill("SIGKILL")
  await players.process.stop()
  const recording = / recording to (.+)$/m.exec(log.join("\n"))?.[1]
  if (recording) rmSync(resolve(engine.cwd, recording))
  rmSync(folder, { recursive: true, force: true })
}

async function portOf(): Promise<number> {
  const lines = createInterface({ input: server.stderr })
  return new Promise((found, failed) => {
    lines.on("line", (line) => {
      log.push(line)
      const port = / 127\.0\.0\.1:(\d+)/.exec(line)?.[1]
      if (port) found(Number(port))
    })
    void exited.then(([code]) => failed(new Error(`the server ended with ${code} before it was ready`)))
  })
}

async function until(what: string, isDone: () => Promise<boolean>): Promise<void> {
  for (const deadline = Date.now() + PATIENCE; !(await isDone()); await sleep(20)) {
    if (Date.now() > deadline) throw new Error(`${what} did not happen in ${PATIENCE / 1000} s`)
  }
}

async function sees(player: string, center: [number, number]): Promise<void> {
  await until(`${player} getting the chunks around ${center}`, async () => {
    const { chunks, center: at } = await received(player)
    return chunks === CHUNKS_IN_VIEW && at.join() === center.join()
  })
  deepStrictEqual((await received(player)).faults, [])
  const floor = (await blocksOf(player)).filter(({ pos: [, y], state }) => y === FLOOR_Y && state === "stone")
  strictEqual(floor.length, CHUNKS_IN_VIEW * 256, `${player} sees no whole floor`)
}

async function clicksAreSeen(): Promise<void> {
  for (const [index, player] of PLAYERS.entries()) {
    await act(player, { kind: "hold", item: "oak_planks", count: 1 })
    await act(player, { kind: "use", pos: [index, FLOOR_Y, 2], face: "up" })
  }
  for (const player of PLAYERS) {
    await until(`${player} seeing every placed block`, async () =>
      (await blocksOf(player)).filter(({ pos: [, y], state }) => y === ABOVE && state === "oak_planks").length === PLAYERS.length)
  }
}

async function walk(player: string, goal: Place): Promise<void> {
  const from: Place = [0.5, ABOVE, 0.5]
  const steps = 30
  for (let step = 1; step <= steps; step++) {
    const to = from.map((start, axis) => start + ((goal[axis]! - start) * step) / steps) as Place
    await act(player, { kind: "move", to })
    await sleep(50)
  }
}
