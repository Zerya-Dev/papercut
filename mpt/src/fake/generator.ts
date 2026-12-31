// A generator with small worlds: flat ground, whose height depends on the seed and the chunk.
import { createInterface } from "node:readline"
import type { LayerValues, Value } from "../worldgen/generator.ts"
import type { Chunk } from "../worldgen/worlds.ts"

const has = (name: string) => process.argv.includes(name)
const option = (name: string) => (has(name) ? process.argv[process.argv.indexOf(name) + 1] : undefined)

if (has("--broken")) {
  console.error("no blocks here")
  for (let at = 0; at < 9; at++) console.error(`  #${at} 0x5600a804e0e4`)
  process.exit(3)
}

const without = option("--without")?.split(",") ?? []
const layers = (option("--layers")?.split(",") ?? ["noise-biomes", "terrain", "heightmaps"]).filter((layer) => !without.includes(layer))
/** From this layer on, its ground is one block too high wherever x is odd. */
const wrong = option("--wrong")
const [bottom, height] = [-8, 32]
let seed = 0n
let structures: string[] = []

function look([x, z]: Chunk, layer: string): LayerValues {
  const isWrong = wrong !== undefined && x % 2 !== 0 && layers.indexOf(layer) >= layers.indexOf(wrong)
  const ground = Number(BigInt.asUintN(3, seed + BigInt(x * 5 + z))) + (isWrong ? 1 : 0)
  const box = (size: LayerValues["size"], step: number, column: Value[]): LayerValues => ({
    from: [x * 16, layer === "heightmaps" ? 0 : bottom, z * 16], size, step, runs: Array.from({ length: size[0] * size[2] }, () => column).flat(),
  })
  if (layer === "noise-biomes") return box([4, height / 4, 4], 4, [isWrong ? "minecraft:desert" : "minecraft:plains", height / 4])
  if (layer === "heightmaps") return box([16, 4, 16], 1, [ground - 1, 4])
  return box([16, height, 16], 1, ["minecraft:stone", ground - bottom, "minecraft:air", height - ground + bottom])
}

/** A hut with two pieces in every fourth chunk of both axes. The second piece is over the border. */
const isStart = ([x, z]: Chunk) => structures.length > 0 && x % 4 === 0 && z % 4 === 0
const textsOf = {
  starts: ([x, z]: Chunk) => isStart([x, z]) ? [
    `start minecraft:hut ${x * 16} 0 ${z * 16} ${x * 16 + 20} 5 ${z * 16 + 8}`,
    `piece minecraft:hut ${x * 16} 0 ${z * 16} ${x * 16 + 8} 5 ${z * 16 + 8} minecraft:hut/room ${x * 16} 0 ${z * 16} none none`,
    `piece minecraft:hut ${x * 16 + 9} 0 ${z * 16} ${x * 16 + 20} 5 ${z * 16 + 8} minecraft:hut/${wrong === "starts" ? "roof" : "shed"} ${x * 16 + 9} 0 ${z * 16} none none`,
  ] : [],
  "block-entities": ([x, z]: Chunk) => [`${x * 16} 1 ${z * 16} minecraft:chest {LootTable:"minecraft:chests/${wrong === "block-entities" ? "ruin" : "hut"}",LootTableSeed:${x + z}L}`],
  updates: ([x, z]: Chunk) => [`${x * 16} 1 ${z * 16} ${wrong === "updates" ? "mark" : "fluid minecraft:water 0"}`],
  "structure-mobs": ([x, z]: Chunk) => [`chest_minecart ${x * 16}.5 1.0 ${z * 16}.5 0.0 LootTableSeed=${x + z}`],
  mobs: ([x, z]: Chunk) => {
    const lines = ["cow", "pig", "sheep"].map((kind, at) => `${kind} ${x * 16 + at}.0 1.0 ${z * 16}.0 90.0 0.1 right age=0 variant=temperate`)
    if (wrong === "mobs") lines[1] = lines[1]!.replace("90.0", "91.0").replace("temperate", "warm")
    return has("--fewer") ? lines.toSpliced(1, 1) : lines
  },
  references: ([x, z]: Chunk) => [x - 1, x].filter((start) => isStart([start, z])).map((start) => `minecraft:hut ${start} ${z}`),
}
const isText = (layer: string): layer is keyof typeof textsOf => layer in textsOf

const FEATURES = ["minecraft:grass", "minecraft:pumpkin"]

/** Each feature puts one block on the ground of each of the nine chunks. The wrong one takes another block. */
function placed([x, z]: Chunk) {
  return Array.from({ length: 9 }, (_, at): Chunk => [x - 1 + Math.floor(at / 3), z - 1 + (at % 3)]).flatMap((chunk) =>
    FEATURES.map((feature, index) => ({ chunk, step: 9, index, feature, changed: 1, blocks: hash(`${chunk} ${blockOf(feature)}`) })))
}

const blockOf = (feature: string) => (feature === option("--wrong-feature") ? "minecraft:tnt" : feature)

function decorated([x, z]: Chunk, count = 9 * FEATURES.length): LayerValues {
  const columns = Array.from({ length: 48 * 48 }, () => ["minecraft:stone", 8, "minecraft:air", height - 8] as Value[])
  for (const [at, { chunk, feature, index }] of placed([x, z]).entries()) {
    const column = ((chunk[0] - x + 1) * 16 + index) * 48 + (chunk[1] - z + 1) * 16
    if (at < count) columns[column] = ["minecraft:stone", 8, blockOf(feature), 1, "minecraft:air", height - 9]
  }
  return { from: [x * 16 - 16, bottom, z * 16 - 16], size: [48, height, 48], step: 1, runs: columns.flat() }
}

function valuesOf(chunk: Chunk, layer: string, count?: number): LayerValues | { lines: string[] } {
  if (isText(layer)) return { lines: textsOf[layer](chunk) }
  return layer === "features" ? decorated(chunk, count) : look(chunk, layer)
}

function answer(method: string, params: { seed: string; structures?: string[]; radius: number; chunks: Chunk[]; chunk: Chunk; layers: string[]; layer: string; count?: number }): unknown {
  switch (method) {
    case "hello":
      return {
        protocol: 1, engine: "fake", engineVersion: "1", minecraft: "26.4.1", layers, structureSets: option("--sets")?.split(","),
        extensions: has("--ties") ? ["vanilla:ties", "vanilla:traits", "vanilla:structures", "vanilla:spawning"] : [],
      }
    case "world":
      seed = BigInt(params.seed)
      structures = params.structures ?? []
      return { minY: bottom, height }
    case "hashes":
      return params.chunks.map((chunk) => params.layers.map((layer) => hash(Object.values(valuesOf(chunk, layer)).at(-1)!.join())))
    case "look":
      return valuesOf(params.chunk, params.layer, params.count)
    case "features":
      return placed(params.chunk)
    case "time":
      return { nanoseconds: params.chunks.length * Number(option("--speed") ?? 1000) }
    case "vanilla:structures": {
      const { chunk: [x, z], radius } = params
      const side = 2 * radius + 1
      return Array.from({ length: side ** 2 }, (_, at): Chunk => [x - radius + Math.floor(at / side), z - radius + (at % side)])
        .filter(isStart).map((chunk) => ({ structure: "minecraft:hut", chunk, touches: [chunk, [chunk[0] + 1, chunk[1]]] }))
    }
    case "vanilla:spawning":
      return params.chunks.map(([x]) => x % 3 === 0)
    case "vanilla:ties":
      return params.chunks.map(([x]) => (Math.abs(x) === Number(option("--ties")) ? [[x * 16, 0, 0]] : []))
    default:
      return params.chunks.map(([x, z]) => [`x ${x % 5}`, `z ${z % 7}`])
  }
}

/** Another one than the real, since the runner only compares them. */
const hash = (text: string) => [...text].reduce((sum, letter) => BigInt.asUintN(64, (sum ^ BigInt(letter.charCodeAt(0))) * 0x100000001b3n), 7n).toString(16).padStart(16, "0")

for await (const line of createInterface({ input: process.stdin })) {
  const { id, method, params } = JSON.parse(line)
  console.log(JSON.stringify({ id, result: answer(method, params) }))
}
