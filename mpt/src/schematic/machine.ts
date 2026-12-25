import type { Pos } from "../protocol.ts"
import { comparePos, formatPos } from "../blocks.ts"
import { broken, formatSize, printable } from "./limits.ts"
import { Compound, type Tag } from "./nbt.ts"

export interface Placed {
  pos: Pos
  state: string
}

/** What was saved for one block besides its state. */
export interface Stored {
  pos: Pos
  id: string
  /** The names of the values that say something, for example `Items`. */
  values: string[]
}

/** What a file holds, with positions from the lowest corner of the saved box. */
export interface Machine {
  format: string
  dataVersion: number | undefined
  size: Pos
  /** Without air. */
  blocks: Placed[]
  stored: Stored[]
  /** The ids of the entities. */
  entities: string[]
  /** Other things that a scene cannot have, ready to be read. */
  others: string[]
}

const AIR = new Set(["air", "cave_air", "void_air"])
const NAME = /^[a-z0-9_.-]+(:[a-z0-9_./-]+)?$/
const PROPERTY = /^[a-z0-9_]+$/
/** Many blocks may have the same state, so a long one would be read again and again. */
export const LONGEST_STATE = 400

/** The state as a scene writes it, or nothing for air. */
export function blockState(name: string, properties: Iterable<readonly [string, Tag]>): string | undefined {
  if (name.length > LONGEST_STATE || !NAME.test(name)) throw broken(`${printable(name)} is not the name of a block`)
  const plain = name.replace(/^minecraft:/, "")
  if (AIR.has(plain)) return undefined
  const pairs = [...properties].map(([key, value]) => {
    if (typeof value !== "string" || !PROPERTY.test(key) || !PROPERTY.test(value)) throw broken(`${plain} has a property that cannot be read`)
    return `${key}=${value}`
  })
  const state = pairs.length ? `${plain}[${pairs.sort().join(",")}]` : plain
  if (state.length > LONGEST_STATE) throw broken(`${printable(plain)} has too many properties`)
  return state
}

/** A palette entry as Minecraft itself writes it: `{ id, properties }`, and `{ Name, Properties }` before data version 5006. */
export function paletteEntry(entry: Compound): string | undefined {
  const [name, properties] = entry.has("Name") ? ["Name", "Properties"] : ["id", "properties"]
  return blockState(entry.text(name!), entry.has(properties!) ? entry.compound(properties!).entries() : [])
}

const PLACE = new Set(["id", "Id", "x", "y", "z", "Pos", "keepPacked"])

/** What a block entity stores, apart from values that are there but say nothing. */
export function stored(pos: Pos, id: string | undefined, ...parts: Compound[]): Stored {
  const values = parts.flatMap((part) => [...part.entries()].filter(([name, value]) => !PLACE.has(name) && says(value)).map(([name]) => name))
  return { pos, id: (id ?? "a block").replace(/^minecraft:/, ""), values }
}

function says(value: Tag): boolean {
  if (typeof value === "number") return value > 0
  if (typeof value === "bigint") return value > 0n
  if (value instanceof Compound) return [...value.entries()].some(([, inner]) => says(inner))
  if (Array.isArray(value)) return value.some(says)
  return value.length > 0
}

export const idOf = (compound: Compound): string | undefined => {
  const id = compound.get("Id") ?? compound.get("id")
  return typeof id === "string" ? id : undefined
}

/** One block for each position, from the lowest corner on. */
export function sorted(blocks: Placed[]): Placed[] {
  return blocks.toSorted((a, b) => comparePos(a.pos, b.pos))
}

export function requireInside(pos: Pos, size: Pos): void {
  if (pos.some((value, axis) => value < 0 || value >= size[axis]!)) throw broken(`a block at ${formatPos(pos)} is outside of its size ${formatSize(size)}`)
}
