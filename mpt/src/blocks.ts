import type { BlockState, Pos } from "./protocol.ts"
import { Failure } from "./failure.ts"

export const AIR = "air"

const POSITION = /^-?\d+ -?\d+ -?\d+$/
const PLACE = /^-?\d+(\.\d+)? -?\d+(\.\d+)? -?\d+(\.\d+)?$/
const STATE = /^(?:minecraft:)?([a-z0-9_.:/-]+)(?:\[([^\]]*)\])?$/

export function parsePos(text: string): Pos {
  if (!POSITION.test(text)) throw new Failure("error", `not a block position: "${text}", write "x y z"`)
  return text.split(" ").map(Number) as Pos
}

export function parsePlace(text: string): Pos {
  if (!PLACE.test(text)) throw new Failure("error", `not a place: "${text}", write "x y z"`)
  return text.split(" ").map(Number) as Pos
}

/** A point inside a block, from 0 to 1 on each axis. */
export function parsePoint(text: string): [number, number, number] {
  const point = parsePlace(text)
  if (point.some((value) => value < 0 || value > 1)) throw new Failure("error", `not a point in a block: "${text}", write "0.5 1 0.1"`)
  return point
}

export const formatPos = (pos: Pos): string => pos.join(" ")

export const add = (a: Pos, b: Pos): Pos => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
export const subtract = (a: Pos, b: Pos): Pos => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
export const comparePos = (a: Pos, b: Pos): number => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]

export function parseState(text: string): { name: string; properties: Map<string, string> } {
  const match = STATE.exec(text)
  const pairs = match?.[2] ? match[2].split(",").map((pair) => pair.trim().split("=")) : []
  if (!match || pairs.some((pair) => pair.length !== 2 || !pair[0] || !pair[1])) {
    throw new Failure("error", `not a block: "${text}", write "lever[face=floor]"`)
  }
  return { name: match[1]!, properties: new Map(pairs as [string, string][]) }
}

/** No `minecraft:` prefix and sorted properties. Properties that were left out stay out. */
export function normalizeState(text: string): string {
  const { name, properties } = parseState(text)
  return stateOf(name, Object.fromEntries(properties))
}

export function stateOf(name: string, properties: Record<string, string>): string {
  const sorted = Object.entries(properties).sort(([a], [b]) => (a < b ? -1 : 1))
  return sorted.length ? `${name}[${sorted.map(([key, value]) => `${key}=${value}`).join(",")}]` : name
}

/** Whether a full state has the wanted name and every property that the wanted one names. */
export function matches(wanted: string, actual: BlockState): boolean {
  const want = parseState(wanted)
  const have = parseState(actual)
  return want.name === have.name && [...want.properties].every(([key, value]) => have.properties.get(key) === value)
}

/** The format of data packs of the version that MPT runs. */
export const PACK_FORMAT = 129
