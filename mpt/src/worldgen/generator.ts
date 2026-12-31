import type { Hello } from "../protocol.ts"
import { type Engine, runBefore } from "../engines.ts"
import { Failure } from "../failure.ts"
import { Supervised } from "../process.ts"
import { Rpc } from "../rpc.ts"
import type { Chunk, World } from "./worlds.ts"

/** In the order in which a chunk is made. */
export const LAYERS = [
  "starts", "references", "noise-biomes", "biomes", "density", "substances", "carving-mask", "terrain", "fluid-updates", "heightmaps", "structure-mobs",
  "features", "light", "block-entities", "updates", "mobs",
] as const
export type Layer = (typeof LAYERS)[number]

/** These are only there in a world with structures. */
export const isLayout = (layer: Layer): layer is "starts" | "references" => layer === "starts" || layer === "references"
/** These are lines of text, the others are boxes of values. */
export type TextLayer = "starts" | "references" | "block-entities" | "updates" | MobLayer
/** One line for each entity, of the features stage and of the stage for mobs. */
export type MobLayer = "mobs" | "structure-mobs"
export const isMobs = (layer: Layer): layer is MobLayer => layer === "mobs" || layer === "structure-mobs"
export const isText = (layer: Layer): layer is TextLayer => isLayout(layer) || (isDecorated(layer) && !isAround(layer))
/** One box for a chunk and the eight around it. */
export const isAround = (layer: Layer): boolean => layer === "features" || layer === "light"
/** These need the chunks around a chunk, too. */
export const isDecorated = (layer: Layer): boolean => isAround(layer) || layer === "block-entities" || layer === "updates" || isMobs(layer)

/** A place in a stack trace. Blood shows only addresses, and the ones of Java hide the error above them. */
const ADDRESS = /^\s*#\d+ 0x|\sat \S+\(.*\)$/

export type Value = string | number

/** The answer to `look`. The runs are a value and how often it follows, in turns. */
export interface LayerValues {
  from: [x: number, y: number, z: number]
  size: [x: number, y: number, z: number]
  step: number
  runs: Value[]
}

/** One line of the answer to `features`, for a placed feature or a structure in one of the 3 x 3 chunks. */
export interface PlacedFeature {
  chunk: Chunk
  step: number
  index: number
  /** Its name, also for a structure. */
  feature: string
  /** So many blocks, and the hash of their places and states. */
  changed: number
  blocks: string
}

/** A start, with the chunks that its pieces touch. */
export interface FoundStructure {
  structure: string
  chunk: Chunk
  touches: Chunk[]
}

type GeneratorHello = Omit<Hello, "capabilities"> & { layers: string[]; structureSets?: string[] }

const STRUCTURES = "vanilla:structures"

const TIES = "vanilla:ties"
const TRAITS = "vanilla:traits"
const LIGHT = "vanilla:light"
const SPAWNING = "vanilla:spawning"

/** A program that makes chunks without a server, see "World generation" in docs/protocol.md. */
export class Generator {
  readonly name: string
  readonly hello: GeneratorHello
  readonly #process: Supervised
  readonly #rpc: Rpc
  #world: World | undefined

  private constructor(name: string, process: Supervised, rpc: Rpc, hello: GeneratorHello) {
    this.name = name
    this.#process = process
    this.#rpc = rpc
    this.hello = hello
  }

  static async start(engine: Engine): Promise<Generator> {
    if (!engine.generator) throw new Failure("unsupported", `${engine.name} has no generator, so it cannot make chunks without a server`)
    await runBefore(engine, engine.generator.before)
    const process = new Supervised({ command: engine.generator.command, cwd: engine.cwd })
    const rpc = new Rpc(`the generator of ${engine.name}`, process.stdout, process.stdin)
    void process.exited.then(async (code) => {
      await process.stop()
      await process.closed
      rpc.fail(new Failure("error", `the generator of ${engine.name} ended (${code ?? "stopped"}): ${process.log.filter((line) => !ADDRESS.test(line)).slice(-5).join("\n")}`))
    })
    try {
      return new Generator(engine.name, process, rpc, await rpc.request<GeneratorHello>("hello", { protocol: 1 }))
    } catch (error) {
      await process.stop()
      throw error
    }
  }

  get layers(): Layer[] {
    return LAYERS.filter((layer) => this.hello.layers.includes(layer))
  }

  /** Choosing the same world again costs nothing. */
  async open({ dimension, preset, seed, packs, structures }: World): Promise<void> {
    const world = { dimension, preset, seed, packs, ...(structures?.length && { structures }) }
    if (JSON.stringify(world) === JSON.stringify(this.#world)) return
    this.#world = undefined
    await this.#rpc.request("world", world)
    this.#world = world
  }

  async hashes(chunks: Chunk[], layers: Layer[], threads: number): Promise<string[][]> {
    const hashes = await this.#rpc.request<string[][]>("hashes", { chunks, layers, threads })
    if (hashes.length !== chunks.length || hashes.some((list) => list.length !== layers.length)) {
      throw new Failure("error", `${this.name} answered with hashes for other chunks or layers than asked`)
    }
    return hashes
  }

  look(chunk: Chunk, layer: Layer): Promise<LayerValues> {
    return this.#rpc.request("look", { chunk, layer })
  }

  async lines(chunk: Chunk, layer: TextLayer): Promise<string[]> {
    return (await this.#rpc.request<{ lines: string[] }>("look", { chunk, layer })).lines
  }

  /** The blocks in and around a chunk after only so many placed features. */
  lookAfter(chunk: Chunk, count: number): Promise<LayerValues> {
    return this.#rpc.request("look", { chunk, layer: "features", count })
  }

  /** In the order in which they are placed. */
  async features(chunk: Chunk): Promise<PlacedFeature[]> {
    const lines = await this.#rpc.request<(PlacedFeature & { structure?: string })[]>("features", { chunk })
    return lines.map(({ structure, ...line }) => ({ ...line, feature: structure ?? line.feature }))
  }

  /** The sets that this one can make. It cannot know those of packs before it has opened a world with them. */
  canMake(set: string): boolean {
    return !set.startsWith("minecraft:") || ["*", set].some((name) => this.hello.structureSets?.includes(name))
  }

  get canFindStructures(): boolean {
    return this.hello.extensions.includes(STRUCTURES)
  }

  /** The starts in a square of chunks. */
  structures(chunk: Chunk, radius: number): Promise<FoundStructure[]> {
    return this.#rpc.request(STRUCTURES, { chunk, radius })
  }

  async milliseconds(chunks: Chunk[], threads: number): Promise<number> {
    return (await this.#rpc.request<{ nanoseconds: number }>("time", { chunks, threads })).nanoseconds / 1e6
  }

  get canFindSpawning(): boolean {
    return this.hello.extensions.includes(SPAWNING)
  }

  /** For each chunk, whether the stage for mobs tries at least one group there. */
  spawning(chunks: Chunk[], threads: number): Promise<boolean[]> {
    return this.#rpc.request(SPAWNING, { chunks, threads })
  }

  get canFindTies(): boolean {
    return this.hello.extensions.includes(TIES)
  }

  /** For each chunk, the places in it and around it where two biomes fit equally well. */
  ties(chunks: Chunk[], threads: number): Promise<[x: number, y: number, z: number][][]> {
    return this.#rpc.request(TIES, { chunks, threads })
  }

  /** What is special about each chunk. */
  traits(chunks: Chunk[], threads: number): Promise<string[][]> {
    return this.#rpc.request(TRAITS, { chunks, threads })
  }

  /** The light in 3 x 3 chunks around 0 0 with only these blocks, given as `fill x y z x y z block`. */
  async light(fills: string[]): Promise<LayerValues> {
    const [found] = await this.#rpc.request<[LayerValues]>(LIGHT, { lines: [...fills, "check"], whole: true })
    return found
  }

  async close(): Promise<void> {
    await this.#process.stop()
  }
}
