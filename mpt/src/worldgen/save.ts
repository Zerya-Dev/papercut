import { mkdirSync, writeFileSync } from "node:fs"
import { join, relative } from "node:path"
import { Failure } from "../failure.ts"
import { type Generator, isAround, type Layer, type LayerValues, type Value } from "./generator.ts"
import type { Changes, SavedLayer, SavedPlacing, SavedTerrain } from "./saved.ts"
import { firstWrong } from "./worldgen.ts"
import type { Chunk, World } from "./worlds.ts"

/** What a person can see. The others only have numbers. */
const SHOWN: Layer[] = ["noise-biomes", "substances", "carving-mask", "terrain", "features"]
const SUBSTANCES = ["air", "solid", "water", "lava"]
const SIDE = 3

type Box = Pick<SavedLayer, "from" | "size" | "step"> & { values: Uint32Array }

/** Writes both sides of a chunk and its neighbours for the viewer, and returns the path. */
export async function save(folder: string, world: World, chunk: Chunk, right: Generator, tested: Generator, again: string, cause?: SavedTerrain["cause"]): Promise<string> {
  await Promise.all([right.open(world), tested.open(world)])
  const names = new Names()
  const layers: SavedLayer[] = []
  let decorated: Box | undefined
  for (const layer of SHOWN) {
    if (!right.layers.includes(layer) || !tested.layers.includes(layer)) continue
    const [expected, actual] = await Promise.all([right, tested].map((side) => boxOf(side, chunk, layer, names))) as [Box, Box]
    if (String([actual.from, actual.size, actual.step]) !== String([expected.from, expected.size, expected.step])) {
      throw new Failure("error", `${tested.name} has another box for ${layer} than ${right.name}, so the two cannot be shown together`)
    }
    if (layer === "features") decorated = expected
    const { from, size, step } = expected
    layers.push({ layer, from, size, step, runs: runsOf(expected.values), changes: changesOf(expected.values, actual.values) })
  }
  const placing = decorated && (await placingOf(chunk, right, tested, decorated, names))
  const saved: SavedTerrain = {
    kind: "terrain",
    format: 1,
    made: Date.now(),
    minecraft: right.hello.minecraft,
    world,
    chunk,
    sides: [{ name: right.name, version: right.hello.engineVersion }, { name: tested.name, version: tested.hello.engineVersion }],
    ...(cause && { cause }),
    again,
    names: names.list,
    layers,
    ...(placing && { placing }),
  }
  mkdirSync(folder, { recursive: true })
  const path = join(folder, `${[world.dimension, world.preset].map((name) => name.replace("minecraft:", "").replace(/\W+/g, "-")).join("_")}_${world.seed}_${chunk.join("_")}.json`)
  writeFileSync(path, JSON.stringify(saved))
  return relative(process.cwd(), path)
}

async function placingOf(chunk: Chunk, right: Generator, tested: Generator, finished: Box, names: Names): Promise<SavedPlacing> {
  const [expected, actual] = await Promise.all([right.features(chunk), tested.features(chunk)])
  const wrong = firstWrong(expected, actual)
  if (!wrong) return { expected, actual }
  const { before } = wrong
  const after = async (side: Generator, count: number) => join3x3([await side.lookAfter(chunk, count)], "features", names)
  const start = await after(right, before)
  const [rightNext, testedNext] = await Promise.all([after(right, before + 1), after(tested, before + 1)])
  return {
    expected,
    actual,
    wrong: {
      before,
      start: changesOf(finished.values, start.values),
      expected: changesOf(start.values, rightNext.values),
      actual: changesOf(start.values, testedNext.values),
    },
  }
}

async function boxOf(side: Generator, [x, z]: Chunk, layer: Layer, names: Names): Promise<Box> {
  if (isAround(layer)) return join3x3([await side.look([x, z], layer)], layer, names)
  const parts: LayerValues[] = []
  for (let index = 0; index < SIDE * SIDE; index++) parts.push(await side.look([x - 1 + Math.floor(index / SIDE), z - 1 + (index % SIDE)], layer))
  return join3x3(parts, layer, names)
}

/** One box that already has everything stays as it is. */
function join3x3(parts: LayerValues[], layer: Layer, names: Names): Box {
  const [{ from, size: [width, height, depth], step }] = parts as [LayerValues]
  const side = Math.sqrt(parts.length)
  const values = new Uint32Array(side * width * height * side * depth)
  for (const [index, { runs }] of parts.entries()) {
    let at = 0
    for (let run = 0; run < runs.length; run += 2) {
      const value = names.of(nameOf(layer, runs[run]!))
      for (let left = runs[run + 1] as number; left > 0;) {
        const column = Math.floor(at / height)
        const x = Math.floor(index / side) * width + Math.floor(column / depth)
        const z = (index % side) * depth + (column % depth)
        const length = Math.min(left, height - (at % height))
        const start = (x * side * depth + z) * height + (at % height)
        values.fill(value, start, start + length)
        at += length
        left -= length
      }
    }
  }
  return { from, size: [side * width, height, side * depth], step, values }
}

function nameOf(layer: Layer, value: Value): string {
  if (layer === "substances") return SUBSTANCES[(value as number) & 3]!
  if (layer === "carving-mask") return value ? "carved" : "air"
  return String(value).replace("minecraft:", "")
}

class Names {
  readonly list: string[] = []
  readonly #numbers = new Map<string, number>()

  of(name: string): number {
    let number = this.#numbers.get(name)
    if (number === undefined) {
      number = this.list.push(name) - 1
      this.#numbers.set(name, number)
    }
    return number
  }
}

function runsOf(values: Uint32Array): number[] {
  const runs: number[] = []
  for (const value of values) {
    if (runs.at(-2) === value) runs[runs.length - 1]!++
    else runs.push(value, 1)
  }
  return runs
}

function changesOf(before: Uint32Array, after: Uint32Array): Changes {
  const changes: Changes = []
  let end = -1
  for (let index = 0; index < after.length; index++) {
    const value = after[index]!
    if (value === before[index]) continue
    if (index === end && changes.at(-1) === value) changes[changes.length - 2]!++
    else changes.push(index, 1, value)
    end = index + 1
  }
  return changes
}
