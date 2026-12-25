// A player flies through the generated world of a real server and gets the chunks that vanilla makes: the way of a chunk from
// the generator over the threads, the world and the network to a client. With `--record` it asks vanilla again.

import { spawn } from "node:child_process"
import { once } from "node:events"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { setTimeout as sleep } from "node:timers/promises"
import { type Engine, findEngine, runBefore } from "../src/engines.ts"
import { TestPlayers } from "../src/session.ts"
import { Generator } from "../src/worldgen/generator.ts"
import { readResults } from "../src/worldgen/results.ts"
import { type Chunk, RESULTS, WORLDS } from "../src/worldgen/worlds.ts"

interface Place {
  dimension: string
  chunk: Chunk
  hash: string
  light: string
}

interface Column {
  states: string[]
  runs: number[]
  light: number[]
}

const FILE = resolve(import.meta.dirname, "generated-world.txt")
const DIMENSIONS = ["overworld", "the_nether", "the_end"]
const LOWEST: Record<string, number> = { overworld: -64, the_nether: 0, the_end: 0 }
const SEED = "42"
const VIEW = 6
/** Blocks begin to tick so near to a player, and one chunk farther. The chunk that is compared must be as it was made. */
const SIMULATION = 2
const BESIDE = 5
const PATIENCE = 60_000
const MOST = 12
const AROUND: Chunk[] = [-1, 0, 1].flatMap((x) => [-1, 0, 1].map((z): Chunk => [x, z]))
const MIDDLE = 4
/** Chunks that are looked at in a dimension for a new recording. */
const CANDIDATES = 50

const engine = findEngine("papercut")

function readPlaces(): Place[] {
  const lines = readFileSync(FILE, "utf8").split("\n").filter((line) => line && !line.startsWith("#"))
  return lines.map((line) => {
    const [dimension, x, z, hash, light] = line.split(" ") as [string, string, string, string, string]
    return { dimension, chunk: [Number(x), Number(z)], hash, light }
  })
}

/** The chunks as a player gets them from a server of its own. */
async function visit(dimension: string, chunks: Chunk[]): Promise<Column[]> {
  const folder = mkdtempSync(join(tmpdir(), "generated-world-"))
  mkdirSync(join(folder, ".papercut"))
  for (const name of [".mc", "packs", ".papercut/minecraft"]) symlinkSync(resolve(engine.cwd, name), join(folder, name))
  const { server: [program] } = engine.measured as Engine
  const options = ["--port", "0", "--dimension", dimension, "--seed", SEED, "--view", `${VIEW}`, "--simulation", `${SIMULATION}`]
  const server = spawn(resolve(engine.cwd, program!), options, { cwd: folder, stdio: ["ignore", "ignore", "pipe"] })
  const players = new TestPlayers(engine)
  const ask = <T>(method: string, params: object) => players.rpc.request<T>(method, { player: "Alice", ...params })
  try {
    let log = ""
    server.stderr.setEncoding("utf8").on("data", (text: string) => (log += text))
    await until("the start of the server", async () => / 127\.0\.0\.1:\d+/.test(log) || server.exitCode !== null)
    const port = / 127\.0\.0\.1:(\d+)/.exec(log)?.[1]
    if (!port) throw new Error(`the server did not start: ${log}`)
    await ask("join", { port: Number(port), view: VIEW })
    const seen: Column[] = []
    for (const [x, z] of chunks) {
      await ask("act", { action: { kind: "command", text: `tp ${(x > 0 ? x - BESIDE : x + BESIDE) * 16 + 8} 300 ${z * 16 + 8}` } })
      let column: Column = { states: [], runs: [], light: [] }
      await until(`the chunk ${x} ${z}`, async () => (column = await ask<Column>("player:column", { chunk: [x, z] })).states.length > 0)
      seen.push(column)
    }
    return seen
  } finally {
    const ended = once(server, "exit")
    if (server.exitCode === null && server.kill("SIGINT")) {
      const [code] = await ended
      if (code !== 0) {
        console.error(`the server did not end by itself after Ctrl-C (${code ?? "killed"})`)
        process.exitCode = 1
      }
    }
    await players.process.stop()
    rmSync(folder, { recursive: true })
  }
}

/**
 * Which of two chunks beside each other gets its ores and trees first is up to the server, and their blocks depend on it. So
 * this keeps only chunks that are the same in the order of the server and in the one of the protocol. The chunks beside them
 * may still differ, so vanilla works out the light for the blocks that the player got.
 */
async function record(): Promise<void> {
  const [vanilla, papercut] = [await Generator.start(findEngine("vanilla")), await Generator.start(engine)]
  try {
    await runBefore(engine, engine.measured!.before)
    const lines = [readFileSync(FILE, "utf8").split("\n", 1)[0]!]
    for (const dimension of DIMENSIONS) {
      const world = { dimension: `minecraft:${dimension}`, preset: "minecraft:normal", seed: SEED, packs: [], structures: papercut.hello.structureSets! }
      await Promise.all([vanilla.open(world), papercut.open(world)])
      const chunks = candidates(world.dimension)
      const seen = await visit(dimension, chunks)
      const kept: { chunk: Chunk; hash: string }[] = []
      for (const [index, chunk] of chunks.entries()) {
        const [right, ours] = await Promise.all([vanilla.look(chunk, "features"), papercut.look(chunk, "features")])
        const [expected, own] = [middleOf(right as Box), middleOf(ours as Box)]
        if (expected !== own) throw new Error(`the generator is wrong in ${dimension} at ${chunk.join(" ")}`)
        if (hashOf(seen[index]!) === expected) kept.push({ chunk, hash: expected })
      }
      console.log(`${dimension}: ${kept.length} of ${chunks.length} chunks do not depend on the order`)
      const places = kept.slice(0, MOST)
      const columns = await visit(dimension, places.flatMap(({ chunk: [x, z] }) => AROUND.map(([dx, dz]): Chunk => [x + dx, z + dz])))
      for (const [index, { chunk, hash }] of places.entries()) {
        const around = columns.slice(index * AROUND.length, (index + 1) * AROUND.length)
        const middle = around[MIDDLE]!
        const light = lightOfMiddle((await vanilla.light(around.flatMap((column, at) => fills(column, AROUND[at]!, LOWEST[dimension]!)))) as Box)
        if (hashOf(middle) !== hash) throw new Error(`the server made other blocks the second time in ${dimension} at ${chunk.join(" ")}`)
        if (hashOfLight(middle) !== light) throw new Error(`the light is wrong in ${dimension} at ${chunk.join(" ")}`)
        lines.push([dimension, ...chunk, hash, light].join(" "))
      }
    }
    writeFileSync(FILE, `${lines.join("\n")}\n`)
  } finally {
    await Promise.all([vanilla.close(), papercut.close()])
  }
}

/** The blocks of a chunk as lines for vanilla's light, one for each run in a column. */
function fills({ states, runs }: Column, [chunkX, chunkZ]: Chunk, lowest: number): string[] {
  const height = sum(runs.filter((_, index) => index % 2)) / 256
  const lines: string[] = []
  let at = 0
  for (let i = 0; i < runs.length; i += 2) {
    const state = states[runs[i]!]!
    for (const end = at + runs[i + 1]!; at < end; ) {
      const [column, y] = [Math.floor(at / height), at % height]
      const count = Math.min(end - at, height - y)
      const [x, z] = [chunkX * 16 + Math.floor(column / 16), chunkZ * 16 + (column % 16)]
      if (state !== "air") lines.push(`fill ${x} ${lowest + y} ${z} ${x} ${lowest + y + count - 1} ${z} ${state}`)
      at += count
    }
  }
  return lines
}

const sum = (values: number[]): number => values.reduce((total, value) => total + value, 0)

/** From all recorded worlds of this seed the ones that were chosen for their features or structures. */
function candidates(dimension: string): Chunk[] {
  const known = WORLDS.filter((world) => world.decorated && world.dimension === dimension && world.preset === "minecraft:normal" && world.seed === SEED)
    .map((world) => readResults(RESULTS, world)?.chunks ?? [])
  const mixed = Array.from({ length: CANDIDATES }, (_, index) => known.flatMap((chunks) => chunks.slice(index, index + 1))).flat()
  return [...new Map(mixed.map((chunk) => [chunk.join(), chunk])).values()].slice(0, CANDIDATES)
}

interface Box {
  size: [x: number, y: number, z: number]
  runs: (string | number)[]
}

/** The hash of the chunk in the middle of 3 x 3. */
const middleOf = (box: Box): string => hashMiddle(box, (name) => bytesOf(String(name)))
const lightOfMiddle = (box: Box): string => hashMiddle(box, (level) => Buffer.of(Number(level)))

function hashMiddle({ size: [, height], runs }: Box, toBytes: (value: string | number) => Buffer): string {
  const hash = new Hash()
  let at = 0
  for (let i = 0; i < runs.length; i += 2) {
    const bytes = toBytes(runs[i]!)
    for (const end = at + Number(runs[i + 1]); at < end; at++) {
      const column = Math.floor(at / height)
      if (column >= 768 && column < 1536 && column % 48 >= 16 && column % 48 < 32) hash.add(bytes)
    }
  }
  return hash.text()
}

function hashOf({ states, runs }: Column): string {
  const hash = new Hash()
  const names = states.map((state) => bytesOf(`minecraft:${state}`))
  for (let i = 0; i < runs.length; i += 2) for (let count = runs[i + 1]!; count > 0; count--) hash.add(names[runs[i]!]!)
  return hash.text()
}

function hashOfLight({ light }: Column): string {
  const hash = new Hash()
  for (let i = 0; i < light.length; i += 2) for (let count = light[i + 1]!; count > 0; count--) hash.add(Buffer.of(light[i]!))
  return hash.text()
}

const bytesOf = (name: string): Buffer => Buffer.from(name)

/** FNV-1a with 32 bits, enough to notice every difference. */
class Hash {
  #value = 0x811c9dc5

  add(bytes: Buffer): void {
    for (const byte of bytes) this.#value = Math.imul(this.#value ^ byte, 0x01000193)
  }

  text(): string {
    return (this.#value >>> 0).toString(16).padStart(8, "0")
  }
}

async function until(what: string, isDone: () => Promise<boolean>): Promise<void> {
  for (const deadline = Date.now() + PATIENCE; !(await isDone()); await sleep(20)) {
    if (Date.now() > deadline) throw new Error(`${what} did not happen in ${PATIENCE / 1000} s`)
  }
}

if (process.argv.includes("--record")) {
  await record()
} else {
  await runBefore(engine, engine.measured!.before)
  const places = readPlaces()
  let wrong = 0
  for (const dimension of DIMENSIONS) {
    const here = places.filter((place) => place.dimension === dimension)
    const seen = await visit(dimension, here.map(({ chunk }) => chunk))
    for (const [index, { chunk: [x, z], hash, light }] of here.entries()) {
      const hasBlocks = hashOf(seen[index]!) === hash
      if (hasBlocks && hashOfLight(seen[index]!) === light) continue
      wrong++
      console.error(`${dimension}: ${hasBlocks ? "the light of " : ""}the chunk ${x} ${z} is not the one of vanilla. Look at it with: mpt worldgen show --dimension minecraft:${dimension} --seed ${SEED} --chunk ${x},${z}`)
    }
    console.log(`${dimension}: ${here.length} chunks came to a player`)
  }
  if (wrong) process.exitCode = 1
}
