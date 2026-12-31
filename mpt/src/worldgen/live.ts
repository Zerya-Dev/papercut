import { RpcError } from "../rpc.ts"
import { findEngine } from "../engines.ts"
import { Failure } from "../failure.ts"
import { anywhere } from "./choose.ts"
import { type FoundStructure, Generator, isDecorated, isLayout, isMobs, type Layer } from "./generator.ts"
import { Random } from "./random.ts"
import { save } from "./save.ts"
import { again, firstWrongFeature, indent, lookAtBoth, lookAtFeature, MOST_SAVED, nameOf, type Options } from "./worldgen.ts"
import { type Chunk, KINDS, type World } from "./worlds.ts"

/** Chunks in one world. Opening a world takes about a second. */
const GROUPS = 24
const GROUP_SIZE = 3
/** Around a random place, for structures. This is much quicker than opening another world. */
const SEARCH_RADIUS = 24
const SEARCHES = 20
const STARTS = 12
/** About one chunk in ten tries to make mobs, so so many are looked at for each one that is compared. */
const MOB_CANDIDATES = 10
/** A world without any of the structures, or without mobs, is drawn again so many times. */
const MOST_MISSES = 30
const PROGRESS_INTERVAL = 5_000

export const live = (options: Options): Promise<number> => withBoth(options, compare)

export function show(options: Options): Promise<number> {
  if (options.chunks.length === 0) throw new Failure("error", "say which chunks to show: --chunk <x,z>")
  return withBoth(options, async (right, tested) => {
    const world = { dimension: "minecraft:overworld", preset: "minecraft:normal", packs: [], seed: "0", ...options.world, ...setsOf(right, tested, options) }
    for (const chunk of options.chunks) console.log(`see it: mpt view ${await save(options.saved, world, chunk, right, tested, again(world, chunk))}`)
    return 0
  })
}

async function withBoth(options: Options, work: (right: Generator, tested: Generator, options: Options, started: number) => Promise<number>): Promise<number> {
  const [first = "vanilla", second = "papercut", ...rest] = options.engines.length === 1 ? ["vanilla", ...options.engines] : options.engines
  if (rest.length || first === second) throw new Failure("error", "this compares two engines: -e vanilla -e papercut")
  const right = await Generator.start(findEngine(first))
  const started = Date.now()
  let tested: Generator | undefined
  try {
    tested = await Generator.start(findEngine(second))
    return await work(right, tested, options, started)
  } finally {
    await Promise.all([right.close(), tested?.close()])
  }
}

async function compare(right: Generator, tested: Generator, options: Options, started: number): Promise<number> {
  const sets = setsOf(right, tested, options)
  const wanted = (options.layers ?? right.layers).filter((layer) => sets.structures || !isLayout(layer))
  const layers = wanted.filter((layer) => right.layers.includes(layer) && tested.layers.includes(layer))
  const missing = wanted.filter((layer) => !layers.includes(layer))
  if (layers.length === 0) throw new Failure("unsupported", `${tested.name} makes none of these layers: ${missing.join(", ")}`)
  const seed = options.random ?? Math.floor(Math.random() * 1_000_000_000)
  const random = new Random(seed)
  if (sets.structures) console.log(`structures: ${sets.structures.join(", ")}`)
  console.log(`--random ${seed}, layers ${layers.join(", ")}${missing.length ? `, not compared: ${missing.join(", ")}` : ""}`)

  const seconds = () => (Date.now() - started) / 1000
  const time = options.time ?? (options.count === undefined ? 60 : Infinity)
  const isFixed = options.chunks.length > 0
  const onlyMobs = layers.every((layer) => layer === "mobs") && right.canFindSpawning
  const wrong = new Map<string, number>()
  let [chunks, worlds, tied, differing, reordered, misses, lastProgress] = [0, 0, 0, 0, 0, 0, started]
  const isOver = () => (isFixed && worlds > 0) || chunks >= (options.count ?? Infinity) || seconds() > time || differing >= options.bugs

  while (!isOver()) {
    const world = { ...drawWorld(random, options.world), ...sets }
    try {
      await Promise.all([right.open(world), tested.open(world)])
    } catch (error) {
      if (error instanceof RpcError) throw new Failure("error", `${error.message}\nagain: ${again(world)}`)
      throw error
    }
    const drawn = isFixed ? options.chunks
      : sets.structures ? drawNearStructures(random, await findStructures(random, right))
        : onlyMobs ? await drawWithMobs(random, right, options.threads)
        : drawChunks(random, layers.some(isDecorated) ? 1 : GROUP_SIZE)
    const batch = drawn.slice(0, (options.count ?? Infinity) - chunks)
    if (batch.length === 0) {
      if (++misses < MOST_MISSES) continue
      const missed = sets.structures ? `none of these structures is in ${MOST_MISSES} random worlds, choose a dimension that has them: ${sets.structures.join(", ")}`
        : `no chunk of ${MOST_MISSES} random worlds tries to make mobs, choose a dimension that has them`
      throw new Failure("error", missed)
    }
    misses = 0
    const [expected, actual] = await Promise.all([right.hashes(batch, layers, options.threads), tested.hashes(batch, layers, options.threads)])
    chunks += batch.length
    worlds++
    for (const [index, chunk] of batch.entries()) {
      const at = layers.findIndex((_, at) => expected[index]![at] !== actual[index]![at])
      if (at < 0) continue
      const found = isDecorated(layers[at]!) ? await causeAround(chunk, layers[at]!, right, tested, options.threads, !!sets.structures) : { chunk, layer: layers[at]! }
      if (!isDecorated(found.layer) && right.canFindTies && (await right.ties([found.chunk], 1))[0]!.length) {
        tied++
        if (!isFixed) continue
        console.log("two biomes fit equally well in or around this chunk, so vanilla itself is not always the same here")
      }
      const order = found.layer === "density" && (await dependsOnOrder(found.chunk, right, tested))
      if (order) {
        reordered++
        if (!isFixed) continue
        console.log("two structures shape the ground here, and vanilla adds them in an order that changes. The blocks are the same")
      }
      differing++
      const feature = found.layer === "features" ? await firstWrongFeature(chunk, right, tested) : undefined
      const kind = feature ? `feature ${nameOf((feature.expected ?? feature.actual)!)}` : found.layer
      wrong.set(kind, (wrong.get(kind) ?? 0) + 1)
      if (differing > options.bugs) continue
      const text = feature ? await lookAtFeature(chunk, feature, right, tested) : await lookAtBoth(found.chunk, found.layer, right, tested)
      console.log(`\nchunk ${found.chunk.join(" ")}, ${found.layer}: ${indent(text).trimStart()}\nagain: ${again(world, found.chunk)}`)
      if (differing > MOST_SAVED) continue
      const path = await save(options.saved, world, found.chunk, right, tested, again(world, found.chunk), { ...found, text })
      console.log(`see it: mpt view ${path}`)
    }
    if (Date.now() - lastProgress > PROGRESS_INTERVAL) {
      lastProgress = Date.now()
      console.error(`${chunks} chunks in ${worlds} worlds, ${(chunks / seconds()).toFixed(0)} per second`)
    }
  }
  const kinds = [...wrong].sort(([, a], [, b]) => b - a).map(([kind, count]) => `${kind} in ${count}`).join(", ")
  console.log(`\n${chunks} chunks in ${worlds} worlds, ${differing ? `${differing} differ, the first cause is ${kinds}` : "all the same"}${tied ? `, ${tied} left out because two biomes fit equally well` : ""}${reordered ? `, ${reordered} left out because only the order of two structures in the density differs` : ""}`)
  // Without --layer a server that has no mobs yet still passes.
  return differing || missing.some((layer) => options.layers || !isMobs(layer)) ? 1 : 0
}

/** Nothing without structures. */
function setsOf(right: Generator, tested: Generator, { structures }: Options): { structures?: string[] } {
  if (!structures) return {}
  if (!right.canFindStructures) throw new Failure("unsupported", `${right.name} cannot find structures, so take vanilla for the first engine`)
  const sets = structures === "all" ? (tested.hello.structureSets ?? []) : structures
  const missing = sets.filter((set) => !tested.canMake(set))
  if (missing.length) throw new Failure("unsupported", `${tested.name} cannot make ${missing.join(", ")}`)
  if (sets.length === 0 || sets.includes("*")) throw new Failure("unsupported", `${tested.name} does not say which structures it can make, so name them: --structures villages,igloos`)
  return { structures: sets.toSorted() }
}

async function findStructures(random: Random, right: Generator): Promise<FoundStructure[]> {
  const found: FoundStructure[] = []
  for (let search = 0; search < SEARCHES && found.length < STARTS; search++) found.push(...(await right.structures(anywhere(random), SEARCH_RADIUS)))
  return found
}

/** Each kind of structure as often as the others: the chunk of the start, and one more that a piece touches. */
function drawNearStructures(random: Random, found: FoundStructure[]): Chunk[] {
  const kinds = [...Map.groupBy(found, ({ structure }) => structure).values()]
  const chunks: Chunk[] = []
  for (let count = 0; count < STARTS && kinds.length > 0; count++) {
    const kind = kinds[random.between(0, kinds.length - 1)]!
    const [{ chunk, touches }] = kind.splice(random.between(0, kind.length - 1), 1) as [FoundStructure]
    if (kind.length === 0) kinds.splice(kinds.indexOf(kind), 1)
    chunks.push(chunk, touches[random.between(0, touches.length - 1)]!)
  }
  return [...new Map(chunks.map((chunk) => [chunk.join(), chunk])).values()]
}

/** Vanilla adds structures to the density in the order of a hash table, so the last bit of a number can change. */
async function dependsOnOrder(chunk: Chunk, right: Generator, tested: Generator): Promise<boolean> {
  if ((await right.lines(chunk, "references")).length < 2) return false
  const layers: Layer[] = ["substances", "terrain"]
  return String(await right.hashes([chunk], layers, 1)) === String(await tested.hashes([chunk], layers, 1))
}

function drawWorld(random: Random, fixed: Partial<World> = {}): World {
  const isKind = Object.keys(fixed).some((key) => key !== "seed")
  const kind = isKind ? { dimension: "minecraft:overworld", preset: "minecraft:normal", packs: [] } : random.pick(KINDS.map(({ world, weight }) => ({ value: world, weight })))
  return { ...kind, seed: random.worldSeed(), ...fixed }
}

/**
 * A chunk with features needs the terrain around it. When that is not the same, the features are not to blame, but one of
 * the chunks there.
 */
async function causeAround(chunk: Chunk, decorated: Layer, right: Generator, tested: Generator, threads: number, hasStructures: boolean): Promise<{ chunk: Chunk; layer: Layer }> {
  const [x, z] = chunk
  const around = Array.from({ length: 25 }, (_, index): Chunk => [x - 2 + Math.floor(index / 5), z - 2 + (index % 5)])
  const layers = right.layers.filter((layer) => !isDecorated(layer) && tested.layers.includes(layer) && (hasStructures || !isLayout(layer)))
  const [expected, actual] = await Promise.all([right.hashes(around, layers, threads), tested.hashes(around, layers, threads)])
  for (const [at, layer] of layers.entries()) {
    const index = around.findIndex((_, index) => expected[index]![at] !== actual[index]![at])
    if (index >= 0) return { chunk: around[index]!, layer }
  }
  return { chunk, layer: decorated }
}

async function drawWithMobs(random: Random, right: Generator, threads: number): Promise<Chunk[]> {
  const drawn = Array.from({ length: GROUPS * MOB_CANDIDATES }, () => anywhere(random))
  const tries = await right.spawning(drawn, threads)
  return drawn.filter((_, index) => tries[index]).slice(0, GROUPS)
}

/** Small squares, because what neighbours share is a source of mistakes. Features need the neighbours anyway. */
function drawChunks(random: Random, side: number): Chunk[] {
  return Array.from({ length: GROUPS }, () => {
    const [x, z] = anywhere(random)
    return Array.from({ length: side ** 2 }, (_, index): Chunk => [x + (index % side), z + Math.floor(index / side)])
  }).flat()
}
