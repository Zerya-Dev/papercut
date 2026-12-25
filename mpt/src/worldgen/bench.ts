import { availableParallelism } from "node:os"
import { findEngine } from "../engines.ts"
import { Failure } from "../failure.ts"
import { Generator } from "./generator.ts"
import { Random } from "./random.ts"
import type { Options } from "./worldgen.ts"
import type { Chunk, World } from "./worlds.ts"

const DIMENSIONS = ["overworld", "the_nether", "the_end"].map((name) => `minecraft:${name}`)
const SIDE = 16
/** Before that a JVM is still compiling. The time of a round no longer falls then. */
const WARM_ROUNDS = 4

interface Rounds {
  one: number[]
  all: number[]
}

export async function bench(options: Options): Promise<number> {
  const names = options.engines.length ? options.engines : ["vanilla", "papercut"]
  const threads = availableParallelism()
  const random = new Random(options.random ?? 1)
  const generators: Generator[] = []
  try {
    for (const name of names) generators.push(await Generator.start(findEngine(name)))
    const lacking = generators.find(({ layers }) => !layers.includes("heightmaps"))
    if (lacking) throw new Failure("unsupported", `${lacking.name} does not make whole chunks yet, only: ${lacking.layers.join(", ")}`)
    for (const dimension of options.world?.dimension ? [options.world.dimension] : DIMENSIONS) {
      const world: World = { preset: "minecraft:normal", seed: "42", packs: [], ...options.world, dimension }
      const measured = await measure(generators, world, options.rounds, threads, random)
      console.log(`${dimension}, ${world.preset}, seed ${world.seed}, ${options.rounds} rounds of ${SIDE ** 2} chunks`)
      const [base] = measured
      for (const [index, { one, all }] of measured.entries()) {
        const faster = index === 0 ? "" : `, ${(median(base!.one) / median(one)).toFixed(1)} times as fast on one thread and ${(median(all) / median(base!.all)).toFixed(1)} times on all`
        console.log(`  ${names[index]}: ${range(one, 2)} ms per chunk on 1 thread, ${range(all, 0)} chunks per second on ${threads}${faster}`)
      }
    }
    return 0
  } finally {
    await Promise.all(generators.map((generator) => generator.close()))
  }
}

/** In turns, so that everything else on the machine slows all of them down alike. All make the same chunks. */
async function measure(generators: Generator[], world: World, rounds: number, threads: number, random: Random): Promise<Rounds[]> {
  const measured = generators.map((): Rounds => ({ one: [], all: [] }))
  for (const generator of generators) await generator.open(world)
  for (let round = -WARM_ROUNDS; round < rounds; round++) {
    const [single, parallel] = [square(random), square(random)]
    for (const [index, generator] of generators.entries()) {
      const one = (await generator.milliseconds(single, 1)) / single.length
      const all = parallel.length / ((await generator.milliseconds(parallel, threads)) / 1000)
      if (round < 0) continue
      measured[index]!.one.push(one)
      measured[index]!.all.push(all)
    }
  }
  return measured
}

/** Chunks beside each other, as players need them. */
function square(random: Random): Chunk[] {
  const [x, z] = [random.between(-50_000, 50_000), random.between(-50_000, 50_000)]
  return Array.from({ length: SIDE ** 2 }, (_, index): Chunk => [x + (index % SIDE), z + Math.floor(index / SIDE)])
}

const median = (values: number[]): number => values.toSorted((a, b) => a - b)[values.length >> 1]!

const range = (values: number[], digits: number): string =>
  `${median(values).toFixed(digits)} (${Math.min(...values).toFixed(digits)} to ${Math.max(...values).toFixed(digits)})`
