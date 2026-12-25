import { spawn } from "node:child_process"
import { copyFileSync, mkdirSync, renameSync, writeFileSync } from "node:fs"
import { createServer } from "node:net"
import { availableParallelism } from "node:os"
import { basename, join } from "node:path"
import { createInterface } from "node:readline"
import type { DriverErrorCode, Hello, Place, Pos, Ready } from "../protocol.ts"
import { PROTOCOL_VERSION } from "../protocol.ts"
import { COMMANDS, MINECRAFT, nameOf, pluginFile, readDescription } from "./describe.ts"
import { Console, TimeoutError } from "./console.ts"
import { CommandDriver, type Driver, Refused } from "./driver.ts"
import { PacketIds } from "./packets.ts"
import { PluginChannel, PluginDriver } from "./plugin.ts"
import { Proxy } from "./proxy.ts"
import { freePort, prepareStart } from "./start.ts"

// Run as a program: starts an unmodified server and speaks the driver protocol for it.
const [file, workdir] = process.argv.slice(2) as [string, string]
const description = readDescription(file)
const name = nameOf(file)
const port = await freePort()
const RESTARTED = process.env.MPT_RESTARTED === "1"
let stopping = false
const start = prepareStart(description, name, workdir, port, { keepsWorld: RESTARTED })
const plugin = description.plugin && new PluginChannel()
const env = { ...process.env, ...(plugin && { MPT_PLUGIN: String(await plugin.listen()) }) }
if (description.plugin) {
  const library = pluginFile(file, description.plugin)
  mkdirSync(join(workdir, "plugins"), { recursive: true })
  copyFileSync(library, join(workdir, "plugins", basename(library)))
  // With one processor the server has one thread for the game, and handles players one after another and not at once.
  start.unshift("taskset", "--cpu-list", String(Math.floor(Math.random() * availableParallelism())))
}
const [program, ...args] = start
const server = spawn(program!, args, { cwd: workdir, stdio: ["pipe", "pipe", "pipe"], env })
server.once("error", (error) => stop(`cannot start ${program}: ${error.message}`))
server.once("exit", (code) => (stopping && code === 0 ? process.exit(0) : stop(`the server exited with ${code}`)))

const terminal = new Console(server, process.stderr, server.stderr)
await terminal.next(new RegExp(description.ready), 120_000, "sign that the server is ready").catch((error: Error) => stop(error.message))

const proxy = new Proxy(new PacketIds(join(MINECRAFT, "generated/reports/packets.json")), () => port, description.commandsRunBeside)
const commands = { ...COMMANDS, ...description.commands }
const driver: Driver = plugin
  ? new PluginDriver(plugin, terminal, proxy, commands)
  : new CommandDriver(terminal, proxy, commands, Boolean(process.env.MPT_CALIBRATE))
await driver.start(RESTARTED).catch((error: Error) => stop(`this server cannot be tested through commands: ${error.message}`))

const hello: Hello = {
  protocol: PROTOCOL_VERSION,
  engine: name,
  engineVersion: description.version,
  minecraft: description.minecraft,
  capabilities: [plugin ? "exact-step" : "command-step"],
  extensions: [],
}

const control = createServer((socket) => {
  socket.setNoDelay(true)
  socket.on("error", () => {})
  socket.once("close", () => stop())
  let last = Promise.resolve()
  createInterface({ input: socket }).on("line", (line) => {
    last = last.then(async () => socket.write(`${JSON.stringify(await answer(line))}\n`)).then(() => {})
  })
})
control.listen(0, "127.0.0.1", async () => {
  const ready: Ready = { game: await proxy.listen(), driver: (control.address() as { port: number }).port, datapacks: join(workdir, "world/datapacks") }
  const path = process.env.MPT_READY!
  writeFileSync(`${path}.partial`, JSON.stringify(ready))
  renameSync(`${path}.partial`, path)
})

async function answer(line: string): Promise<unknown> {
  const { id, method, params } = JSON.parse(line)
  try {
    return { id, result: await handle(method, params) }
  } catch (error) {
    const code: DriverErrorCode = error instanceof Refused ? error.code : error instanceof TimeoutError ? "timeout" : "internal"
    return { id, error: { code, message: error instanceof Error ? error.message : String(error) } }
  }
}

function handle(method: string, params: any): Promise<unknown> | Hello {
  switch (method) {
    case "hello":
      return hello
    case "reset":
      return driver.reset(params.seed as string)
    case "scene":
      return driver.scene(params.blocks as { pos: Pos; state: string }[])
    case "step":
      return driver.step(params.ticks as number, params.received as Record<string, number>)
    case "spawn":
      return driver.spawn(params.type as string, params.pos as Place, params.data as string | undefined)
    case "give":
      return driver.give(params.player as string, params.slot as string, params.item as string, params.count as number)
    case "connect":
      return driver.connect()
    case "stop":
      stopping = true
      return driver.stop().then(() => ({}))
    default:
      throw new Refused("unsupported", `unknown method ${method}`)
  }
}

function stop(reason?: string): never {
  if (reason) console.error(reason)
  server.kill("SIGKILL")
  process.exit(reason ? 1 : 0)
}
