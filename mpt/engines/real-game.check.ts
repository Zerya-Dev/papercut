// What neither the suite nor the checks in flat worlds see: a game as people play it, with a generated world, chunks that
// stream in, the clock of the server and the ways between the dimensions. A binary of Papercut as argument skips the build.
import { rejects, strictEqual } from "node:assert"
import { execFile } from "node:child_process"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { setTimeout as sleep } from "node:timers/promises"
import { promisify } from "node:util"
import { type Engine, findEngine, prepare, runBefore } from "../src/engines.ts"
import type { Action, Place, Pos, Received } from "../src/protocol.ts"
import { TestPlayers } from "../src/session.ts"
import { linkGame, PATIENCE, Server, until } from "./server.ts"

interface Where {
  pos: Place
  dimension: string
}

interface Column {
  states: string[]
  runs: number[]
}

const SEED = "42"
const VIEW = 5
/** High above any ground of the overworld. */
const Y = 200
const BROKEN: Pos = [7, Y - 1, 3]
const PLACED: Pos = [10, Y, 3]
const BESIDE_PORTAL: Place = [11.5, Y + 1, 11.5]
const IN_PORTAL: Place = [11.5, Y + 1, 8.5]
const MIDDLE: Place = [8.5, Y, 4.5]

const engine = findEngine("papercut")
await prepare(engine)
const measured = engine.measured as Engine
const given = process.argv[2]
if (!given) await runBefore(measured, measured.before)
const program = resolve(engine.cwd, given ?? measured.server[0]!)

const folder = mkdtempSync(join(tmpdir(), "real-game-"))
linkGame(folder, engine.cwd)
const players = new TestPlayers(engine)
const ask = <T>(method: string, params: object = {}) =>
  limited(`an answer to \`${method}\``, players.rpc.request<T>(method, { player: "Alice", ...params }))
const act = (action: Action) => ask("act", { action })
const command = (text: string) => act({ kind: "command", text })
const start = () => Server.start(program, ["--port", "0", "--world", "world", "--seed", SEED, "--view", `${VIEW}`, "--control"], folder)
const began = Date.now()
let server: Server | undefined

try {
  server = await start()
  await joinServer()
  await command("gamemode creative")
  await command("gamerule minecraft:fall_damage false")
  await teleport(MIDDLE)
  await act({ kind: "fly", on: true })
  await chunksArrive("in the overworld")
  await command(`fill 0 ${Y - 1} 0 15 ${Y - 1} 15 stone`)
  await shows(BROKEN, "stone")
  await act({ kind: "break", pos: BROKEN, phase: "start" })
  await shows(BROKEN, "air")
  await act({ kind: "hold", item: "oak_planks", count: 1 })
  await act({ kind: "use", pos: [PLACED[0], Y - 1, PLACED[2]], face: "up" })
  await shows(PLACED, "oak_planks")

  await command(`fill 10 ${Y} 8 13 ${Y + 4} 8 obsidian`)
  await command(`fill 11 ${Y + 1} 8 12 ${Y + 3} 8 air`)
  await shows([11, Y, 8], "obsidian")
  await teleport([11.5, Y + 1, 6.5])
  await act({ kind: "hold", item: "flint_and_steel", count: 1 })
  await act({ kind: "use", pos: [11, Y, 8], face: "up" })
  await shows([11, Y + 1, 8], "nether_portal", "the lighting of the portal")
  await command(`tp @s ${IN_PORTAL.join(" ")}`)
  await arrivesIn("minecraft:the_nether", "through the portal")
  await chunksArrive("in the Nether")
  // The server sends no tick markers, and the Nether is far more than the player may keep for `observe`.
  await rejects(ask("observe", { tick: 1 }), /too full for observe/,
    "the test player did not say that the Nether is too full for `observe`")

  await server.interrupt()
  server.discard()
  await ask("leave")
  server = await start()
  await joinServer()
  strictEqual((await where())?.dimension, "minecraft:the_nether", "the player did not join in the Nether again")
  await chunksArrive("in the Nether after the restart")

  const arrival = (await where())!.pos
  await command(`tp @s ${arrival[0]} ${arrival[1] + 30} ${arrival[2]}`)
  await until("leaving the portal in the Nether", async () => (await where())!.pos[1] > arrival[1] + 29)
  // Long enough for the server to see the player outside, without which the portal does not take them again.
  await sleep(1000)
  await command("gamemode survival")
  await command(`tp @s ${arrival.join(" ")}`)
  const entered = Date.now()
  await arrivesIn("minecraft:overworld", "back through the portal in survival mode")
  const waited = (Date.now() - entered) / 1000
  if (waited < 3.5) throw new Error(`the portal took a player in survival mode after only ${waited} s`)
  await command("gamemode creative")
  await act({ kind: "fly", on: true })
  await chunksArrive("in the overworld again")
  await shows(BROKEN, "air", "the broken block being kept")
  await shows(PLACED, "oak_planks", "the placed block being kept")

  await teleport(BESIDE_PORTAL)
  // The portal behind them has to let go first, or the next one does not take them.
  await sleep(1000)
  await command(`setblock 8 ${Y} 4 end_portal`)
  await shows([8, Y, 4], "end_portal")
  await teleport(MIDDLE)
  await arrivesIn("minecraft:the_end", "through the End portal")
  await chunksArrive("in the End")
  await shows([100, 48, 0], "obsidian", "the platform in the End")
  await until("standing on the platform", async () => (await where())!.pos.join() === "100.5,49,0.5")

  await server.interrupt()
  console.log(`real game: blocks, a portal both ways, a restart and the End in ${((Date.now() - began) / 1000).toFixed(1)} s`)
} catch (error) {
  console.error(server?.log.join("\n"))
  throw error
} finally {
  await players.process.stop()
  server?.discard()
  rmSync(folder, { recursive: true, force: true })
}

async function limited<T>(what: string, answer: Promise<T>): Promise<T> {
  const late = sleep(PATIENCE, undefined, { ref: false }).then(() => {
    throw new Error(`${what} did not come in ${PATIENCE / 1000} s`)
  })
  return Promise.race([answer, late])
}

async function joinServer(): Promise<void> {
  await ask("join", { port: server!.port, view: VIEW })
}

/** What `papercut players` says about the one player. */
async function where(): Promise<Where | undefined> {
  const { stdout } = await promisify(execFile)(program, ["players", "--json"], { cwd: folder, timeout: PATIENCE })
  return (JSON.parse(stdout) as Where[])[0]
}

/** A server ignores what a player does until they accepted where they were put, which takes them a moment. */
async function teleport(to: Place): Promise<void> {
  await command(`tp @s ${to.join(" ")}`)
  await until(`the teleport to ${to.join(" ")}`, async () => (await where())?.pos.join() === to.join())
  await sleep(200)
}

async function arrivesIn(dimension: string, how: string): Promise<void> {
  await until(`arriving in ${dimension} ${how}`, async () => (await where())?.dimension === dimension)
}

async function chunksArrive(where: string): Promise<void> {
  await until(`the arrival of the chunks around the player ${where}`,
    async () => (await ask<Received>("player:received")).chunks >= (2 * VIEW + 1) ** 2)
  strictEqual((await ask<Received>("player:received")).faults.join("\n"), "")
}

/** The block as the player has it, without its properties. */
async function blockAt([x, y, z]: Pos, lowest: number): Promise<string | undefined> {
  const { states, runs } = await ask<Column>("player:column", { chunk: [x >> 4, z >> 4] })
  if (!states.length) return undefined
  const height = runs.reduce((sum, run, index) => (index % 2 ? sum + run : sum), 0) / 256
  let left = ((x & 15) * 16 + (z & 15)) * height + y - lowest
  for (let at = 0; at < runs.length; at += 2) {
    left -= runs[at + 1]!
    if (left < 0) return states[runs[at]!]!.split("[")[0]
  }
  return undefined
}

async function shows(pos: Pos, state: string, what = `${state} at ${pos.join(" ")}`): Promise<void> {
  await until(`${what}, as the player sees it`, async () => {
    const lowest = (await where())?.dimension === "minecraft:overworld" ? -64 : 0
    return (await blockAt(pos, lowest)) === state
  })
}
