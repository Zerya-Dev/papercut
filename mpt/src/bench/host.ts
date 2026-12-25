import { existsSync, mkdtempSync, readFileSync } from "node:fs"
import { once } from "node:events"
import { connect, type Socket } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { setTimeout as sleep } from "node:timers/promises"
import type { Hello, Pos, Ready } from "../protocol.ts"
import { PROTOCOL_VERSION } from "../protocol.ts"
import type { Engine } from "../engines.ts"
import { Failure } from "../failure.ts"
import { Console } from "../outside/console.ts"
import { COMMANDS, readDescription } from "../outside/describe.ts"
import { emptySpace, GAME_RULES, resetPlayer } from "../outside/driver.ts"
import { freePort, prepareStart } from "../outside/start.ts"
import { Supervised } from "../process.ts"
import { Rpc } from "../rpc.ts"

const START_TIMEOUT = Number(process.env.MPT_START_TIMEOUT ?? 120_000)

/** A server whose own clock decides when a tick comes. Players connect to it directly. */
export interface Host {
  readonly version: string
  readonly port: number
  readonly pid: number
  readonly startMs: number
  readonly log: string[]
  /** `observe` waits until a player has seen the empty world. */
  empty(players: readonly string[], observe: (player: string) => Promise<unknown>): Promise<void>
  place(blocks: { pos: Pos; state: string }[]): Promise<void>
  close(): Promise<void>
}

export const startHost = (engine: Engine): Promise<Host> => (engine.description ? startUnchanged(engine, engine.description) : startDriven(engine))

async function startDriven(engine: Engine): Promise<Host> {
  const workdir = mkdtempSync(join(tmpdir(), "mpt-bench-"))
  const file = join(workdir, "ready.json")
  const started = performance.now()
  const server = new Supervised({
    command: engine.server.map((part) => part.replace("{workdir}", workdir)),
    cwd: engine.cwd,
    env: { MPT_READY: file },
    remove: workdir,
  })
  server.logOutput()
  let socket: Socket | undefined
  try {
    let gone = false
    void server.exited.then(() => (gone = true))
    while (!existsSync(file)) {
      if (gone) throw new Failure("error", `the server ended before it was ready: ${server.log.at(-1) ?? ""}`)
      if (performance.now() - started > START_TIMEOUT) throw new Failure("error", "the server was not ready in time")
      await sleep(2)
    }
    const startMs = performance.now() - started
    const ports = JSON.parse(readFileSync(file, "utf8")) as Ready
    socket = connect(ports.driver, "127.0.0.1")
    socket.setNoDelay(true)
    await once(socket, "connect")
    const driver = new Rpc("the driver", socket, socket)
    socket.once("close", () => driver.fail(new Failure("error", `the server is gone: ${server.log.at(-1) ?? ""}`)))
    const hello = await driver.request<Hello>("hello", { protocol: PROTOCOL_VERSION })
    if (!hello.capabilities.includes("run")) {
      throw new Failure("unsupported", `${engine.name} runs only in single steps, so it cannot be measured (capability "run" in mpt/docs/protocol.md)`)
    }
    await driver.request("run", {})
    return {
      version: hello.engineVersion,
      port: ports.game,
      pid: server.pid,
      startMs,
      log: server.log,
      async empty(players, observe) {
        await driver.request("reset", { seed: "0" })
        await Promise.all(players.map(observe))
        await driver.request("run", {})
      },
      place: async (blocks) => void (await driver.request("scene", { blocks })),
      close: async () => {
        socket!.destroy()
        await server.stop()
      },
    }
  } catch (error) {
    socket?.destroy()
    await server.stop()
    throw error
  }
}

async function startUnchanged(engine: Engine, file: string): Promise<Host> {
  const description = readDescription(file)
  const commands = { ...COMMANDS, ...description.commands }
  const workdir = mkdtempSync(join(tmpdir(), "mpt-bench-"))
  const port = await freePort()
  const command = prepareStart(description, engine.name, workdir, port, { start: description.benchStart })
  const started = performance.now()
  const server = new Supervised({ command, cwd: workdir, remove: workdir })
  const terminal = new Console(server, { write: () => true })
  const answered = () => terminal.ask(commands.gameTime, /time is (\d+)/i, 60_000)
  void server.exited.then((code) => terminal.fail(new Failure("error", `the server exited with ${code}`)))
  try {
    await terminal.next(new RegExp(description.ready), START_TIMEOUT, "sign that the server is ready")
    const startMs = performance.now() - started
    for (const [rule, value] of Object.entries({ ...GAME_RULES, random_tick_speed: 3 })) terminal.run(`gamerule ${rule} ${value}`)
    terminal.run("setworldspawn 0 66 0")
    terminal.run("time set noon")
    terminal.run("difficulty easy")
    await answered()
    return {
      version: description.version,
      port,
      pid: server.pid,
      startMs,
      log: terminal.lines,
      async empty(players) {
        for (const line of [...emptySpace(commands), ...players.flatMap(resetPlayer)]) terminal.run(line)
        await answered()
      },
      async place(blocks) {
        terminal.forget()
        for (const { pos, state } of blocks) terminal.run(commands.place.replace("{pos}", pos.join(" ")).replace("{state}", state))
        await answered()
        const refused = terminal.lines.find((line) => line.includes("<--[HERE]"))
        if (refused) throw new Failure("setup-failed", `scene refused: ${refused}`)
      },
      close: () => server.stop(),
    }
  } catch (error) {
    await server.stop()
    throw error
  }
}
