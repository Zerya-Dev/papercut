// Plays `mpt codegen` with a test player that joins through the same door as a person would. See `just codegen-check`:
// a scene (lamp, no-start or wide), then options of codegen.
import { spawn } from "node:child_process"
import { connect } from "node:net"
import { createInterface } from "node:readline"
import { setTimeout as sleep } from "node:timers/promises"
import { fileURLToPath } from "node:url"
import type { Acted, Action, Face, Observed, Pos } from "../protocol.ts"
import { findEngine } from "../engines.ts"
import { TestPlayers } from "../session.ts"

const CLI = fileURLToPath(new URL("../cli.ts", import.meta.url))
const NAME = "Visitor"

const [scene = "lamp", ...args] = process.argv.slice(2)
const engine = findEngine(args[args.indexOf("-e") + 1 || -1] ?? "vanilla")

const recorder = spawn(process.execPath, [CLI, "codegen", scene, "--port", "0", ...args], { stdio: ["ignore", "pipe", "inherit"] })
const ended = new Promise<number>((resolve) => recorder.once("exit", (code) => resolve(code ?? 1)))
const { promise: address, resolve: found } = Promise.withResolvers<number>()
createInterface({ input: recorder.stdout }).on("line", (line) => {
  console.log(`  ${line}`)
  const port = /^join with .*:(\d+)$/.exec(line)?.[1]
  if (port) found(Number(port))
})

const visitor = new TestPlayers(engine)
const ask = <T = Acted>(method: string, params: object): Promise<T> => visitor.rpc.request<T>(method, { player: NAME, ...params })
const act = async (action: Action, pause = 150) => {
  await ask("act", { action })
  await sleep(pause)
}
const say = async (text: string) => {
  await ask("debug:chat", { text })
  await sleep(200)
}
const go = (to: Pos, yaw: number, pitch: number) => act({ kind: "move", to, yaw, pitch })
const click = (pos: Pos, face: Face = "up", at?: Pos) => act({ kind: "use", pos, face, ...(at && { at }) })
const place = async (item: string, on: Pos, face: Face = "up", at?: Pos) => {
  await act({ kind: "hold", item, count: 1 })
  await click(on, face, at)
}

async function lamp(): Promise<void> {
  await go([3.5, 66, 0.5], -90, 50)
  await place("lever", [3, 64, 3])
  await place("stone", [4, 64, 3])
  await say("!undo")
  await place("repeater", [4, 64, 3])
  await click([4, 65, 3])
  await place("redstone_lamp", [5, 64, 3])
  if (scene === "lamp") await say("!start")
  await go([3.7, 66.2, 1.1], 10, 40)
  await sleep(700)
  await click([3, 65, 3], "up", [0.52, 0.31, 0.47])
  await sleep(1500)
  await click([3, 65, 3], "up", [0.52, 0.31, 0.47])
  await sleep(1000)
  await act({ kind: "hold", item: "air", count: 1 })
  await click([3, 64, 3], "north")
}

/** What needs the place and the look of the person: a far click, a piston, half a block, a pressure plate. */
async function wide(): Promise<void> {
  await go([4.5, 67, 4.5], 95, 10)
  await go([8.5, 67, 8.5], 95, 10)
  await place("stone_pressure_plate", [8, 64, 10])
  await place("redstone_lamp", [9, 64, 10])
  await say("!start")
  await place("sticky_piston", [6, 64, 9])
  await place("stone", [7, 64, 9])
  await place("redstone_block", [6, 64, 10])
  await sleep(500)
  await place("stone_slab", [7, 65, 9], "north", [0.5, 0.83, 0])
  await act({ kind: "break", pos: [6, 65, 10] })
  await sleep(500)
  await go([8.5, 65, 9.2], 0, 30)
  await go([8.5, 65, 10.4], 0, 30)
  await sleep(600)
  await go([8.5, 65, 12.3], 0, 30)
  await sleep(1500)
  for (const at of [6.5, 0.5, -5.5, -9.5]) await go([at, 66, at], 0, 60)
  await act({ kind: "break", pos: [-9, 64, -8] })
}

const port = await Promise.race([address, ended.then(() => undefined)])
if (port === undefined) process.exit(1)
console.log(`  the list of servers shows: ${await status(port)}`)
await ask("join", { port })
await (scene === "wide" ? wide : lamp)()
await say("hello")
await say("!done")

const { events } = await ask<Observed>("observe", { tick: 1_000_000 })
for (const event of events) if (event.kind !== "block") console.log(`  ${NAME} sees: ${event.kind === "message" ? event.text : event.reason}`)
await visitor.process.stop()
process.exit(await ended)

/** What the game asks before anybody joins, to show a server in its list. */
async function status(port: number): Promise<string> {
  const host = Buffer.from("127.0.0.1")
  const socket = connect(port, "127.0.0.1")
  const handshake = Buffer.from([0, 0, host.length, ...host, port >> 8, port & 255, 1])
  socket.write(Buffer.from([handshake.length, ...handshake, 1, 0]))
  let answer = Buffer.alloc(0)
  for await (const chunk of socket) {
    answer = Buffer.concat([answer, chunk as Buffer])
    const { version, players } = readJson(answer) ?? {}
    if (version) return `Minecraft ${version.name}, ${players!.online} of ${players!.max} players`
  }
  return "nothing"
}

function readJson(answer: Buffer): { version: { name: string }; players: { online: number; max: number } } | undefined {
  try {
    return JSON.parse(answer.subarray(answer.indexOf('{"')).toString())
  } catch {
    return undefined
  }
}
