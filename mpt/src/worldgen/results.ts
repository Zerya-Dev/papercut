import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { Failure } from "../failure.ts"
import { writeWhole } from "../files.ts"
import type { Layer } from "./generator.ts"
import { type Chunk, type RecordedWorld } from "./worlds.ts"

const HEADER = `# Recorded by "mpt worldgen record". Do not edit by hand.`
/** Enough to notice every difference, and half the size in git. */
const KEPT_DIGITS = 8

export interface Results {
  /** For example "vanilla 26.4.1". */
  source: string
  layers: Layer[]
  chunks: Chunk[]
  /** For each chunk, the start of the hash of each layer. */
  hashes: string[][]
}

export const shorten = (hash: string): string => hash.slice(0, KEPT_DIGITS)

const pathOf = (folder: string, { name }: RecordedWorld): string => join(folder, `${name}.expected`)

/** The seed and the dimension are in the file, so that a result cannot be taken for one of another world. */
const describe = ({ dimension, preset, seed, structures }: RecordedWorld): string => `world ${[dimension, preset, seed, ...(structures ?? [])].join(" ")}`

export function writeResults(folder: string, world: RecordedWorld, { source, layers, chunks, hashes }: Results): string {
  const rows = chunks.map((chunk, index) => `${chunk.join(" ")}  ${hashes[index]!.map(shorten).join(" ")}`)
  writeWhole(pathOf(folder, world), `${[HEADER, `from ${source}`, describe(world), `layers ${layers.join(" ")}`, ...rows].join("\n")}\n`)
  return pathOf(folder, world)
}

export function readResults(folder: string, world: RecordedWorld): Results | undefined {
  const path = pathOf(folder, world)
  if (!existsSync(path)) return undefined
  const [, source, described, layers, ...rows] = readFileSync(path, "utf8").trimEnd().split("\n")
  if (!source?.startsWith("from ") || described !== describe(world) || !layers?.startsWith("layers ")) {
    throw new Failure("error", `${path} is not about the world ${world.name} any more, record it again: mpt worldgen record ${world.name} --choose`)
  }
  const read = rows.map((row) => {
    const [, x, z, hashes] = /^(-?\d+) (-?\d+) {2}([0-9a-f ]+)$/.exec(row) ?? []
    if (!hashes) throw new Failure("error", `${path}: cannot read "${row}", record it again`)
    return { chunk: [Number(x), Number(z)] as Chunk, hashes: hashes.split(" ") }
  })
  return {
    source: source.slice("from ".length),
    layers: layers.split(" ").slice(1) as Layer[],
    chunks: read.map(({ chunk }) => chunk),
    hashes: read.map(({ hashes }) => hashes),
  }
}
