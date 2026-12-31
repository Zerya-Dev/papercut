import { availableParallelism } from "node:os"
import { join, relative, resolve } from "node:path"
import { parseArgs } from "node:util"
import { projectOf } from "../files.ts"
import { findEngine } from "../engines.ts"
import { Failure } from "../failure.ts"
import { bench } from "./bench.ts"
import { chooseChunks } from "./choose.ts"
import { describeDifference, describeLines, describeMobs, differenceIn } from "./compare.ts"
import { Generator, isDecorated, isMobs, isText, type Layer, LAYERS, type PlacedFeature } from "./generator.ts"
import { live, show } from "./live.ts"
import { readResults, type Results, shorten, writeResults } from "./results.ts"
import { save } from "./save.ts"
import { type Chunk, type RecordedWorld, RESULTS, type World, WORLDS } from "./worlds.ts"

/** For each run. One takes a few seconds and up to some megabytes. */
export const MOST_SAVED = 20

const HELP = `mpt worldgen: compare the chunks that two servers make, layer by layer

  mpt worldgen [world...] [-e engine]
      Compare the generator of an engine (default: papercut) with the recorded results of vanilla. The first layer
      that is wrong is shown with the column where it starts, and later layers are wrong because of it.
  mpt worldgen live [-e engine] [-e engine]
      Compare two generators (default: vanilla and papercut) in random worlds, without recorded results.
      --time <seconds>      Default: 60.
      --count <n>           So many chunks instead.
      --random <n>          Draw the same worlds and chunks again. Default: random, and always printed.
      --bugs <n>            Stop after so many chunks that differ. Default: 1.
      These choose the world instead of drawing it:
      --dimension <name>, --preset <name>, --seed <n>, --pack <folder>... and --chunk <x,z>...
      --structures <sets>   Switch on these structure sets, for example villages,igloos, or "all" that the engine can
                            make. The chunks are drawn where such a structure is.
  mpt worldgen show --chunk <x,z>... [-e engine] [-e engine]
      Save both sides of these chunks and their neighbours for "mpt view", also when they are the same. "live" does
      this by itself for the first ${MOST_SAVED} chunks that differ. The world is chosen as for "live".
  mpt worldgen bench [-e engine]... [--rounds n]
      Time per chunk on one thread and chunks per second on all, warm and in turns, up to the terrain.
      The options of "live" for the world work here too. Default: the three dimensions of vanilla.
  mpt worldgen record [world...]
      Record the results again from vanilla, for the same chunks. With --choose, or for a new world, other chunks
      are chosen: from many random ones those that differ most from each other.

  For the layer "features" a chunk and the eight around it are decorated in a fixed order. The first feature that places
  something else is named. This layer is slow, so use "live --layer features" for many chunks.
  "mobs" and "structure-mobs" are not recorded. With "live --layer mobs" the chunks are drawn where mobs are tried.

  --layer <name>...         Only these layers: ${LAYERS.slice(0, 5).join(", ")},
                            ${LAYERS.slice(5, 11).join(", ")},
                            ${LAYERS.slice(11).join(", ")}.
  --threads <n>             For each generator. Default: half of what the machine has.

The exit code is 0 only if every chunk is the same in every layer that was asked for.

Worlds: ${WORLDS.map(({ name }) => name).join(", ")}`

const BATCH = 64

export interface Options {
  engines: string[]
  layers?: Layer[]
  threads: number
  time?: number
  count?: number
  random?: number
  bugs: number
  rounds: number
  world?: Partial<World>
  /** The structure sets that are on, or `all` that both sides can make. */
  structures?: string[] | "all"
  chunks: Chunk[]
  /** The folder for the chunks that `mpt view` shows. */
  saved: string
}

/** What is recorded, and in which folder. */
interface Recorded {
  worlds: readonly RecordedWorld[]
  folder: string
  saved?: string
}

export async function worldgen(args: string[], recorded: Recorded = { worlds: WORLDS, folder: RESULTS }): Promise<number> {
  const { values, positionals } = parseArgs({
    args: joinNegative(args),
    allowPositionals: true,
    options: {
      engine: { type: "string", short: "e", multiple: true },
      layer: { type: "string", multiple: true },
      threads: { type: "string" },
      time: { type: "string" },
      count: { type: "string" },
      random: { type: "string" },
      bugs: { type: "string", default: "1" },
      rounds: { type: "string", default: "5" },
      dimension: { type: "string" },
      preset: { type: "string" },
      seed: { type: "string" },
      pack: { type: "string", multiple: true },
      chunk: { type: "string", multiple: true },
      structures: { type: "string" },
      choose: { type: "boolean", default: false },
      help: { type: "boolean", short: "h" },
    },
  })
  if (values.help) {
    console.log(HELP)
    return 0
  }
  const number = (name: "threads" | "time" | "count" | "random" | "bugs" | "rounds") =>
    values[name] === undefined ? undefined : whole(values[name], `--${name}`)
  const fixed = {
    ...(values.dimension && { dimension: named(values.dimension) }),
    ...(values.preset && { preset: named(values.preset) }),
    ...(values.seed && { seed: seedOf(values.seed) }),
    ...(values.pack && { packs: values.pack.map((folder) => resolve(folder)) }),
  }
  const options: Options = {
    saved: recorded.saved ?? join(projectOf(process.cwd()), ".mpt/terrain"),
    engines: values.engine ?? [],
    ...(values.layer && { layers: values.layer.map(layerOf) }),
    threads: number("threads") ?? Math.max(1, availableParallelism() >> 1),
    time: number("time"),
    count: number("count"),
    random: number("random"),
    bugs: number("bugs")!,
    rounds: number("rounds")!,
    ...(Object.keys(fixed).length > 0 && { world: fixed }),
    chunks: (values.chunk ?? []).map(chunkOf),
    ...(values.structures && { structures: values.structures === "all" ? "all" as const : values.structures.split(",").map(named) }),
  }
  switch (positionals[0]) {
    case "live":
      return live(options)
    case "show":
      return show(options)
    case "bench":
      return bench(options)
    case "record":
      return record(select(recorded, positionals.slice(1)), options, values.choose)
    default:
      return test(select(recorded, positionals), options)
  }
}

/** Starts vanilla only when somebody wants to see what it does. */
class Reference {
  #generator: Promise<Generator> | undefined

  get(): Promise<Generator> {
    return (this.#generator ??= Generator.start(findEngine("vanilla")))
  }

  async close(): Promise<void> {
    await (await this.#generator?.catch(() => undefined))?.close()
  }
}

async function test({ worlds, folder }: Recorded, options: Options): Promise<number> {
  if (options.layers?.every(isMobs)) throw new Failure("error", `nothing is recorded for mobs, use: mpt worldgen live --layer ${options.layers.join(" --layer ")}`)
  if (options.engines.length > 1) throw new Failure("error", "compare one engine at a time with the recorded results, or use: mpt worldgen live")
  const tested = await Generator.start(findEngine(options.engines[0] ?? "papercut"))
  const reference = new Reference()
  let isGreen = true
  try {
    for (const world of worlds) {
      const results = readResults(folder, world)
      if (results && options.layers && !options.layers.some((layer) => results.layers.includes(layer))) continue
      if (!results) throw new Failure("error", `nothing is recorded for ${world.name}: mpt worldgen record ${world.name}`)
      if (!(await testWorld(world, results))) isGreen = false
    }
  } finally {
    await Promise.all([tested.close(), reference.close()])
  }
  return isGreen ? 0 : 1

  async function testWorld(world: RecordedWorld, results: Results): Promise<boolean> {
    const unknown = world.structures?.filter((set) => !tested.canMake(set)) ?? []
    if (unknown.length) {
      console.log(`${world.name}: not compared, ${tested.name} cannot make ${unknown.join(", ")}`)
      return false
    }
    const wanted = options.layers ?? results.layers
    const layers = wanted.filter((layer) => tested.layers.includes(layer) && results.layers.includes(layer))
    const missing = wanted.filter((layer) => !layers.includes(layer))
    const lacks = missing.length ? `, not compared: ${missing.join(", ")}` : ""
    if (layers.length === 0) {
      console.log(`${world.name}: nothing to compare${lacks}`)
      return false
    }
    const wrong: { chunk: Chunk; layer: Layer }[] = []
    const right = new Map(results.layers.map((layer, index) => [layer, index]))
    try {
      await tested.open(world)
      for (let start = 0; start < results.chunks.length; start += BATCH) {
        const chunks = results.chunks.slice(start, start + BATCH)
        for (const [index, hashes] of (await tested.hashes(chunks, layers, options.threads)).entries()) {
          const layer = layers.find((layer, at) => shorten(hashes[at]!) !== results.hashes[start + index]![right.get(layer)!])
          if (layer) wrong.push({ chunk: chunks[index]!, layer })
        }
      }
    } catch (error) {
      if (!(error instanceof Error) || error instanceof Failure) throw error
      console.log(`${world.name}: ${tested.name} cannot make it: ${error.message}`)
      return false
    }
    if (wrong.length === 0) {
      console.log(`${world.name}: ${results.chunks.length} chunks are the same up to ${layers.at(-1)}${lacks}`)
      return missing.length === 0
    }
    const perLayer = layers.flatMap((layer) => {
      const count = wrong.filter((difference) => difference.layer === layer).length
      return count ? [`${layer} in ${count}`] : []
    })
    const first = wrong.toSorted((a, b) => layers.indexOf(a.layer) - layers.indexOf(b.layer))[0]!
    console.log(`${world.name}: ${wrong.length} of ${results.chunks.length} chunks differ, first in the layer ${perLayer.join(", ")}${lacks}`)
    console.log(indent(await explain(world, first.chunk, first.layer, reference, tested, options.saved)))
    return false
  }
}

async function explain(world: World, chunk: Chunk, layer: Layer, reference: Reference, tested: Generator, saved: string): Promise<string> {
  const title = `chunk ${chunk.join(" ")}, ${layer}: `
  try {
    const right = await reference.get()
    await right.open(world)
    const text = await lookAtBoth(chunk, layer, right, tested)
    const command = again(world, chunk)
    const path = await save(saved, world, chunk, right, tested, command, { chunk, layer, text })
    return `${title}${text}\nagain: ${command}\nsee it: mpt view ${path}`
  } catch (error) {
    return `${title}cannot show it: ${error instanceof Error ? error.message : error}`
  }
}

const unlikeItself = (right: Generator, tested: Generator) =>
  `Either ${tested.name} makes another hash of them, or ${right.name} or ${tested.name} is not always the same with several threads. See "World generation" in docs/protocol.md`

export async function lookAtBoth(chunk: Chunk, layer: Layer, right: Generator, tested: Generator): Promise<string> {
  if (isText(layer)) {
    const [expected, actual] = await Promise.all([right.lines(chunk, layer), tested.lines(chunk, layer)])
    const describe = isMobs(layer) ? describeMobs : describeLines
    return describe(expected, actual, [right.name, tested.name]) ?? `both show the same lines. ${unlikeItself(right, tested)}`
  }
  if (layer === "features") return lookAtFeature(chunk, await firstWrongFeature(chunk, right, tested), right, tested)
  const difference = differenceIn(await right.look(chunk, layer), await tested.look(chunk, layer))
  if (difference === undefined) return `both show the same values. ${unlikeItself(right, tested)}`
  return typeof difference === "string" ? `${tested.name}: ${difference}` : describeDifference(layer, difference, [right.name, tested.name])
}

/** The first feature that places something else, and how many come before it. */
export interface WrongFeature {
  before: number
  expected: PlacedFeature | undefined
  actual: PlacedFeature | undefined
}

export async function firstWrongFeature(chunk: Chunk, right: Generator, tested: Generator): Promise<WrongFeature | undefined> {
  const [expected, actual] = await Promise.all([right.features(chunk), tested.features(chunk)])
  return firstWrong(expected, actual)
}

export function firstWrong(expected: PlacedFeature[], actual: PlacedFeature[]): WrongFeature | undefined {
  const show = (line?: PlacedFeature) => line && [line.chunk, line.step, line.index, line.feature, line.changed, line.blocks].join()
  const before = Array.from({ length: Math.max(expected.length, actual.length) }).findIndex((_, index) => show(expected[index]) !== show(actual[index]))
  return before < 0 ? undefined : { before, expected: expected[before], actual: actual[before] }
}

export async function lookAtFeature(chunk: Chunk, wrong: WrongFeature | undefined, right: Generator, tested: Generator): Promise<string> {
  if (!wrong) return `every feature changes the same blocks on both sides. ${unlikeItself(right, tested)}`
  const { before, expected, actual } = wrong
  if (!expected || !actual || nameOf(expected) !== nameOf(actual)) {
    const describe = (line?: PlacedFeature) => (line ? `${nameOf(line)} in chunk ${line.chunk.join(" ")}` : "nothing")
    return `after ${before} features ${right.name} places ${describe(expected)}, and ${tested.name} ${describe(actual)}`
  }
  const difference = differenceIn(await right.lookAfter(chunk, before + 1), await tested.lookAfter(chunk, before + 1))
  const where = typeof difference === "object" ? describeDifference("terrain", difference, [right.name, tested.name]) : "outside of the 3 x 3 chunks around it"
  return `${nameOf(expected)} (step ${expected.step}, index ${expected.index}) for chunk ${expected.chunk.join(" ")} changes ${expected.changed} blocks, and with ${tested.name} ${actual.changed}\n${where}`
}

export const nameOf = ({ feature }: PlacedFeature): string => feature.replace("minecraft:", "")

export function again({ dimension, preset, seed, packs, structures }: World, chunk?: Chunk): string {
  const folders = packs.map((pack) => ` --pack ${relative(process.cwd(), pack) || "."}`).join("")
  const sets = structures?.length ? ` --structures ${structures.map((name) => name.replace("minecraft:", "")).join()}` : ""
  return `mpt worldgen live --dimension ${dimension} --preset ${preset} --seed ${seed}${sets}${folders}${chunk ? ` --chunk ${chunk.join(",")}` : ""}`
}

/** The terrain says whether a structure or a feature is to blame. The density can depend on the order of two structures. */
function recordedLayers({ decorated, structures }: RecordedWorld): Layer[] {
  if (structures) return ["starts", "references", "terrain", "features", "block-entities", "updates"]
  return LAYERS.filter((layer) => !isMobs(layer) && (decorated ? isDecorated(layer) : !isText(layer) && !isDecorated(layer)))
}

async function record({ worlds, folder }: Recorded, { threads }: Options, choose: boolean): Promise<number> {
  for (const world of worlds) {
    const known = choose ? undefined : readResults(folder, world)
    const recorded = await withVanilla(world, async (generator) => {
      const chunks = known?.chunks ?? (await chooseChunks(generator, world, threads))
      const layers = recordedLayers(world).filter((layer) => generator.layers.includes(layer))
      const { engine, engineVersion } = generator.hello
      return { source: `${engine} ${engineVersion}`, layers, chunks, hashes: await inBatches(chunks, (batch) => generator.hashes(batch, layers, 1)) }
    })
    const { chunks, layers, hashes } = recorded
    // Other threads and the other way round: what a chunk is must not depend on them.
    const again = await withVanilla(world, async (generator) =>
      (await inBatches(chunks.toReversed(), (batch) => generator.hashes(batch, layers, threads))).toReversed())
    const unstable = chunks.filter((_, index) => String(hashes[index]) !== String(again[index]))
    if (unstable.length) throw new Failure("error", `${world.name}: vanilla is not the same every time in chunk ${unstable[0]!.join(" ")}, nothing is saved`)
    console.log(`${world.name}: ${chunks.length} chunks in ${relative(process.cwd(), writeResults(folder, world, recorded))}`)
  }
  return 0
}

/** One at a time, because each takes some gigabytes. */
async function withVanilla<T>(world: RecordedWorld, work: (generator: Generator) => Promise<T>): Promise<T> {
  const generator = await Generator.start(findEngine("vanilla"))
  try {
    await generator.open(world)
    return await work(generator)
  } finally {
    await generator.close()
  }
}

async function inBatches<T>(chunks: Chunk[], work: (batch: Chunk[]) => Promise<T[]>): Promise<T[]> {
  const results: T[] = []
  for (let start = 0; start < chunks.length; start += BATCH) results.push(...(await work(chunks.slice(start, start + BATCH))))
  return results
}

export const indent = (text: string): string => text.replace(/^(?=.)/gm, "  ")

function select({ worlds, folder }: Recorded, names: string[]): Recorded {
  const unknown = names.find((name) => !worlds.some((world) => world.name === name))
  if (unknown) throw new Failure("error", `there is no world "${unknown}", known: ${worlds.map(({ name }) => name).join(", ")}`)
  return { worlds: names.length ? worlds.filter(({ name }) => names.includes(name)) : worlds, folder }
}

function layerOf(name: string): Layer {
  const layer = LAYERS.find((layer) => layer === name)
  if (!layer) throw new Failure("error", `there is no layer "${name}", known: ${LAYERS.join(", ")}`)
  return layer
}

function chunkOf(text: string): Chunk {
  const [, x, z] = /^(-?\d+),(-?\d+)$/.exec(text) ?? []
  if (!x || !z) throw new Failure("error", `--chunk ${text}: write x,z`)
  return [Number(x), Number(z)]
}

function seedOf(text: string): string {
  if (!/^-?\d+$/.test(text) || BigInt.asIntN(64, BigInt(text)) !== BigInt(text)) throw new Failure("error", `--seed ${text}: not a whole number with 64 bits`)
  return BigInt(text).toString()
}

const named = (name: string): string => (name.includes(":") ? name : `minecraft:${name}`)

/** `--seed -5` is an option without a value for `parseArgs`. */
const joinNegative = (args: string[]): string[] =>
  args.reduce<string[]>((joined, arg) => {
    if (/^-\d/.test(arg) && /^--(seed|chunk)$/.test(joined.at(-1) ?? "")) joined.push(`${joined.pop()}=${arg}`)
    else joined.push(arg)
    return joined
  }, [])

function whole(text: string, option: string): number {
  const value = Number(text)
  if (!/^\d+$/.test(text) || !Number.isSafeInteger(value)) throw new Failure("error", `${option} ${text}: not a whole number`)
  return value
}
