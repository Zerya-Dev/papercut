import type { Generator } from "./generator.ts"
import { Random } from "./random.ts"
import { type Chunk, LAST_CHUNK, type RecordedWorld } from "./worlds.ts"

/** How many chunks are looked at for each one that is chosen. */
const CANDIDATES = 12
const BATCH = 256
/** About every fourth chunk of the overworld has a place in or around it where two biomes fit equally well. */
const SPARE = 3
const SPARE_DECORATED = 8
/** Looking for such places takes a second for each chunk. */
const TIES_BATCH = 64

/** Around a random place, for structures. */
const SEARCH_RADIUS = 24
const SEARCHES = 2000

const FIXED: Chunk[] = [
  [0, 0], [-1, -1], [-1, 0], [0, -1],
  [LAST_CHUNK, LAST_CHUNK], [-LAST_CHUNK, -LAST_CHUNK], [LAST_CHUNK, -LAST_CHUNK], [0, LAST_CHUNK], [-LAST_CHUNK, 0],
]

/** Chunks that differ from each other as much as possible: every biome and block that was seen, high and low ground, many caves. */
export async function chooseChunks(generator: Generator, world: RecordedWorld, threads: number): Promise<Chunk[]> {
  const { always = [] } = world
  if (always.length >= world.chunks) return always
  const isNew = (chunk: Chunk) => !always.some((known) => String(known) === String(chunk))
  return [...always, ...(await chooseOthers(generator, world, threads)).filter(isNew)].slice(0, world.chunks)
}

async function chooseOthers(generator: Generator, world: RecordedWorld, threads: number): Promise<Chunk[]> {
  const random = new Random([...world.name].reduce((sum, letter) => sum * 31 + letter.charCodeAt(0), 7))
  if (world.structures) return chooseStructures(generator, world, random, threads)
  const candidates = [...FIXED, ...Array.from({ length: world.chunks * CANDIDATES }, () => anywhere(random))]
  const traits: string[][] = []
  for (let start = 0; start < candidates.length; start += BATCH) {
    traits.push(...(await generator.traits(candidates.slice(start, start + BATCH), threads)))
  }
  const order = [...FIXED.keys(), ...mostDifferent(traits, FIXED.length, world.chunks * (world.decorated ? SPARE_DECORATED : SPARE))].map((index) => candidates[index]!)
  return takeClear(generator, order, world, threads)
}

/** Chunks with as many different structures, templates and rotations as possible. */
async function chooseStructures(generator: Generator, world: RecordedWorld, random: Random, threads: number): Promise<Chunk[]> {
  const traits = new Map<string, Set<string>>()
  for (let search = 0; search < SEARCHES && traits.size < world.chunks * CANDIDATES; search++) {
    for (const { chunk } of await generator.structures(anywhere(random), SEARCH_RADIUS)) {
      let structure = ""
      for (const line of await generator.lines(chunk, "starts")) {
        const [kind, name, x0, , z0, x1, , z1, template, , , , rotation] = line.split(" ")
        if (kind === "start") structure = name!
        if (kind !== "piece") continue
        for (const place of chunksIn(Number(x0), Number(z0), Number(x1), Number(z1))) {
          const known = traits.get(place.join()) ?? new Set()
          traits.set(place.join(), known.add(structure).add(`${structure} ${rotation}`).add(template === "-" ? name! : template!))
        }
      }
    }
  }
  const candidates = [...traits.keys()].map((key) => key.split(",").map(Number) as Chunk)
  const order = mostDifferent([...traits.values()].map((set) => [...set]), 0, world.chunks * SPARE_DECORATED).map((index) => candidates[index]!)
  return takeClear(generator, order, world, threads)
}

function chunksIn(x0: number, z0: number, x1: number, z1: number): Chunk[] {
  const chunks: Chunk[] = []
  for (let x = x0 >> 4; x <= x1 >> 4; x++) for (let z = z0 >> 4; z <= z1 >> 4; z++) chunks.push([x, z])
  return chunks
}

/** The first ones where the biomes are clear. */
async function takeClear(generator: Generator, order: Chunk[], world: RecordedWorld, threads: number): Promise<Chunk[]> {
  const chosen: Chunk[] = []
  for (let start = 0; start < order.length && chosen.length < world.chunks; start += TIES_BATCH) {
    const batch = order.slice(start, start + TIES_BATCH)
    const clear = await withoutTies(generator, batch, world.decorated ? [-2, 0, 2] : [0], threads)
    chosen.push(...batch.filter((_, index) => clear[index]))
  }
  return chosen.slice(0, world.chunks)
}

/** The generator looks at a chunk and the ones around it, so with these distances the squares lie side by side. */
async function withoutTies(generator: Generator, chunks: Chunk[], distances: number[], threads: number): Promise<boolean[]> {
  const places = distances.flatMap((x) => distances.map((z) => [x, z] as const))
  const ties = await generator.ties(chunks.flatMap(([x, z]) => places.map(([dx, dz]): Chunk => [x + dx, z + dz])), threads)
  return chunks.map((_, index) => ties.slice(index * places.length, (index + 1) * places.length).every((found) => found.length === 0))
}

/** Half of them near the middle, where people play, and some so far away that floats get coarse. */
export function anywhere(random: Random): Chunk {
  const reach = random.pick([{ weight: 5, value: 500 }, { weight: 3, value: 50_000 }, { weight: 2, value: LAST_CHUNK }])
  return [random.between(-reach, reach), random.between(-reach, reach)]
}

/** Takes the one whose traits are the least covered, again and again. */
export function mostDifferent(traits: string[][], fixed: number, count: number): number[] {
  const covered = new Map<string, number>()
  const cover = (index: number) => {
    for (const trait of traits[index]!) covered.set(trait, (covered.get(trait) ?? 0) + 1)
  }
  for (let index = 0; index < fixed; index++) cover(index)
  const left = new Set(traits.keys())
  for (let index = 0; index < fixed; index++) left.delete(index)
  const chosen: number[] = []
  while (chosen.length < count && left.size > 0) {
    let [best, most] = [-1, -1]
    for (const index of left) {
      const worth = traits[index]!.reduce((sum, trait) => sum + 1 / (1 + (covered.get(trait) ?? 0)) ** 2, 0)
      if (worth > most) [best, most] = [index, worth]
    }
    left.delete(best)
    cover(best)
    chosen.push(best)
  }
  return chosen
}
