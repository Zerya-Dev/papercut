import { createHash } from "node:crypto"

const TYPES = ["end", "byte", "short", "int", "long", "float", "double", "bytes", "text", "list", "compound", "ints", "longs"] as const
type Id = (typeof TYPES)[number]
export type Type = keyof Values

interface Values {
  byte: number
  short: number
  int: number
  long: bigint
  float: number
  double: number
  bytes: Buffer
  text: string
  list: Tag[]
  compound: Map<string, Tag>
  ints: number[]
  longs: bigint[]
}

/** One value of Minecraft's binary format with its exact type, so that a file can be written back as it was. */
export type Tag = { [T in Type]: { type: T; value: Values[T] } }[Type]
export type Compound = Extract<Tag, { type: "compound" }>

export const byte = (value: number): Tag => ({ type: "byte", value })
export const int = (value: number): Tag => ({ type: "int", value })
export const text = (value: string): Tag => ({ type: "text", value })
export const short = (value: number): Tag => ({ type: "short", value })
export const float = (value: number): Tag => ({ type: "float", value })
export const double = (value: number): Tag => ({ type: "double", value })
export const longs = (value: bigint[]): Tag => ({ type: "longs", value })
export const list = (value: Tag[]): Tag => ({ type: "list", value })
export const compound = (fields: Record<string, Tag>): Compound => ({ type: "compound", value: new Map(Object.entries(fields)) })

/** The value at a path like "sections.4.block_states", or nothing. */
export function find(tag: Tag, path: string): Tag | undefined {
  let at: Tag | undefined = tag
  for (const part of path.split(".")) {
    if (at?.type === "compound") at = at.value.get(part)
    else if (at?.type === "list") at = at.value[Number(part)]
    else return undefined
  }
  return at
}

export function get<T extends Type>(tag: Tag, path: string, type: T): Values[T] {
  const found = find(tag, path)
  if (found?.type !== type) throw new Error(`${path} is ${found ? `a value of the type ${found.type}` : "missing"} and not ${type}`)
  return found.value as Values[T]
}

/** Changes, adds or, without a tag, removes one field. */
export function set(root: Tag, path: string, tag: Tag | undefined): void {
  const parts = path.split(".")
  const name = parts.pop()!
  const parent = parts.length ? find(root, parts.join(".")) : root
  if (parent?.type === "list" && tag) parent.value[Number(name)] = tag
  else if (parent?.type !== "compound") throw new Error(`${parts.join(".")} is no compound`)
  else if (tag) parent.value.set(name, tag)
  else parent.value.delete(name)
}

export function readTag(bytes: Buffer): Compound {
  let at = 0
  const take = (length: number): number => {
    if (length < 0 || at + length > bytes.length) throw new Error("the data ends too early")
    at += length
    return at - length
  }
  const string = (): string => {
    const start = take(bytes.readUInt16BE(take(2)))
    return bytes.toString("utf8", start, at)
  }
  const several = <T>(read: () => T): T[] => Array.from({ length: bytes.readInt32BE(take(4)) }, read)

  function payload(type: Id): Tag {
    switch (type) {
      case "byte": return { type, value: bytes.readInt8(take(1)) }
      case "short": return { type, value: bytes.readInt16BE(take(2)) }
      case "int": return { type, value: bytes.readInt32BE(take(4)) }
      case "long": return { type, value: bytes.readBigInt64BE(take(8)) }
      case "float": return { type, value: bytes.readFloatBE(take(4)) }
      case "double": return { type, value: bytes.readDoubleBE(take(8)) }
      case "text": return { type, value: string() }
      case "ints": return { type, value: several(() => bytes.readInt32BE(take(4))) }
      case "longs": return { type, value: several(() => bytes.readBigInt64BE(take(8))) }
      case "bytes": {
        const start = take(bytes.readInt32BE(take(4)))
        return { type, value: Buffer.from(bytes.subarray(start, at)) }
      }
      case "list": {
        const inner = typeOf(bytes.readUInt8(take(1)))
        return { type, value: several(() => payload(inner)) }
      }
      case "compound": {
        const value = new Map<string, Tag>()
        for (let next = typeOf(bytes.readUInt8(take(1))); next !== "end"; next = typeOf(bytes.readUInt8(take(1)))) value.set(string(), payload(next))
        return { type, value }
      }
      case "end": throw new Error("a list of nothing has values")
    }
  }

  const type = typeOf(bytes.readUInt8(take(1)))
  if (type !== "compound") throw new Error(`the root is ${type} and no compound`)
  string()
  return payload(type) as Compound
}

function typeOf(id: number): Id {
  const type = TYPES[id]
  if (!type) throw new Error(`there is no type ${id}`)
  return type
}

export function writeTag(root: Compound): Buffer {
  const parts: Buffer[] = []
  const number = (length: number, write: (buffer: Buffer) => void): void => {
    const buffer = Buffer.alloc(length)
    write(buffer)
    parts.push(buffer)
  }
  const id = (type: Id): void => void parts.push(Buffer.from([TYPES.indexOf(type)]))
  const count = (value: number): void => number(4, (buffer) => buffer.writeInt32BE(value))
  const string = (value: string): void => {
    const encoded = Buffer.from(value)
    number(2, (buffer) => buffer.writeUInt16BE(encoded.length))
    parts.push(encoded)
  }

  function payload(tag: Tag): void {
    switch (tag.type) {
      case "byte": return number(1, (buffer) => buffer.writeInt8(tag.value))
      case "short": return number(2, (buffer) => buffer.writeInt16BE(tag.value))
      case "int": return number(4, (buffer) => buffer.writeInt32BE(tag.value))
      case "long": return number(8, (buffer) => buffer.writeBigInt64BE(tag.value))
      case "float": return number(4, (buffer) => buffer.writeFloatBE(tag.value))
      case "double": return number(8, (buffer) => buffer.writeDoubleBE(tag.value))
      case "text": return string(tag.value)
      case "bytes": return count(tag.value.length), void parts.push(tag.value)
      case "ints": return count(tag.value.length), number(4 * tag.value.length, (buffer) => tag.value.forEach((value, index) => buffer.writeInt32BE(value, 4 * index)))
      case "longs": return count(tag.value.length), number(8 * tag.value.length, (buffer) => tag.value.forEach((value, index) => buffer.writeBigInt64BE(value, 8 * index)))
      case "list": return id(tag.value[0]?.type ?? "end"), count(tag.value.length), tag.value.forEach(payload)
      case "compound":
        for (const [name, field] of tag.value) {
          id(field.type)
          string(name)
          payload(field)
        }
        return id("end")
    }
  }

  id("compound")
  string("")
  payload(root)
  return Buffer.concat(parts)
}

const SUFFIX = { byte: "b", short: "s", int: "", long: "L", float: "f", double: "d" }
const SHOWN = 8

/** One line for each value that is no compound or list. What has no order in the game has none here either. */
export function linesOf(tag: Tag, path = ""): [string, string][] {
  const below = (name: string) => (path ? `${path}.${name}` : name)
  switch (tag.type) {
    case "compound": {
      const palette = paletteOf(tag)
      if (palette) return [[path, palette]]
      return tag.value.size ? [...tag.value].flatMap(([name, field]) => linesOf(field, below(name))) : [[path, "{}"]]
    }
    case "list": {
      if (!tag.value.length) return [[path, "[]"]]
      return tag.value.map(unwrapped).flatMap((item, index) => linesOf(item, below(nameOf(item) ?? String(index))))
    }
    case "text":
      return [[path, JSON.stringify(tag.value)]]
    case "bytes":
    case "ints":
    case "longs":
      return [[path, tag.value.length <= SHOWN ? `${tag.type} ${[...tag.value].join(" ")}` : `${tag.value.length} ${tag.type} ${hash(tag.value.join())}`]]
    default:
      return [[path, `${Object.is(tag.value, -0) ? "-0" : tag.value}${SUFFIX[tag.type]}`]]
  }
}

/** A list of different types is stored as compounds, and what is no compound has the empty name in one. */
function unwrapped(tag: Tag): Tag {
  return (tag.type === "compound" && tag.value.size === 1 && tag.value.get("")) || tag
}

/** Entities have an id, and at most one block entity stands at a place. */
function nameOf(tag: Tag): string | undefined {
  const uuid = find(tag, "UUID")
  if (uuid?.type === "ints") return uuid.value.join(" ")
  const place = ["x", "y", "z"].map((axis) => find(tag, axis))
  return find(tag, "id") && place.every((part) => part?.type === "int") ? place.map((part) => part!.value).join(" ") : undefined
}

/** The order of a palette is up to the server, so only what each place holds counts. */
function paletteOf(tag: Compound): string | undefined {
  const palette = tag.value.get("palette")
  if (palette?.type !== "list" || [...tag.value.keys()].some((name) => name !== "palette" && name !== "data")) return undefined
  const names = palette.value.map((entry) => linesOf(unwrapped(entry)).map((line) => line.join(" ")).sort().join(", ").trim())
  if (!tag.value.has("data")) return `only ${names[0]}`
  const places = placesOf(tag, 4)
  const used = [...new Set(places)].map((entry) => names[entry]).sort()
  if (used.length === 1) return `only ${used[0]}`
  return `${used.length} kinds (${used.slice(0, SHOWN).join("; ")}) ${hash(places.map((entry) => names[entry]).join())}`
}

const PLACES = 4096
/** `noise_biomes` of an unfinished chunk has one biome for 64 blocks. */
const CELLS = 64

/** For each place of a section, which entry of the palette it has. `least` is 4 bits for blocks, 0 for biomes. */
export function placesOf(section: Tag, least: number): number[] {
  const entries = get(section, "palette", "list").length
  const data = find(section, "data")
  if (data?.type !== "longs") return new Array<number>(PLACES).fill(0)
  const needed = Math.ceil(Math.log2(entries))
  const shapes = [PLACES, CELLS].flatMap((places) => [Math.max(least, needed), needed].map((bits) => ({ places, bits })))
  const shape = shapes.find(({ places, bits }) => bits > 0 && Math.ceil(places / Math.floor(64 / bits)) === data.value.length)
  if (!shape) throw new Error(`${data.value.length} longs do not fit ${entries} entries`)
  const { places, bits } = shape
  const halves = data.value.map((long) => [Number(long & 0xffff_ffffn), Number((long >> 32n) & 0xffff_ffffn)] as const)
  const each = Math.floor(64 / bits)
  const size = 2 ** bits
  return Array.from({ length: places }, (_, place) => {
    const [low, high] = halves[Math.floor(place / each)]!
    const from = (place % each) * bits
    return (from >= 32 ? high >>> (from - 32) : from + bits <= 32 ? low >>> from : (low >>> from) + (high * 2 ** (32 - from))) % size
  })
}

const hash = (text: string): string => createHash("sha256").update(text).digest("hex").slice(0, 16)
