import { Failure } from "../failure.ts"
import { broken, MOST_BYTES, printable } from "./limits.ts"

export type Tag = number | bigint | string | Bytes | Ints | Longs | Tag[] | Compound

/** Vanilla's own limit. */
const MOST_NESTED = 512
/** Twice what the largest box of a structure block needs. Each may become an object in memory, however short the file is. */
const MOST_VALUES = 1_500_000
const SHOWN_OF_PATH = 4

/** The numbers stay in the file, so that they take no memory of their own. */
class Numbers {
  readonly bytes: Buffer
  readonly length: number

  constructor(bytes: Buffer, size: number) {
    this.bytes = bytes
    this.length = bytes.length / size
  }
}

export class Bytes extends Numbers {
  constructor(bytes: Buffer) {
    super(bytes, 1)
  }
}

export class Ints extends Numbers {
  constructor(bytes: Buffer) {
    super(bytes, 4)
  }

  at(index: number): number {
    return this.bytes.readInt32BE(index * 4)
  }
}

export class Longs extends Numbers {
  constructor(bytes: Buffer) {
    super(bytes, 8)
  }

  /** Half of a long, as if the lowest 32 bits of the first long came first. */
  word(index: number): number {
    return this.bytes.readUInt32BE((index ^ 1) * 4)
  }
}

const EMPTY: readonly never[] = []

/** The named values of one compound. Asking for a value that is missing or of another type fails with its path. */
export class Compound {
  readonly #parent: Compound | undefined
  readonly #name: string
  /** Names and values in turn, which is much smaller than a map. */
  #flat: readonly (string | Tag)[] = EMPTY

  constructor(parent?: Compound, name = "") {
    this.#parent = parent
    this.#name = name
  }

  fill(flat: readonly (string | Tag)[]): void {
    this.#flat = flat
  }

  get(name: string): Tag | undefined {
    for (let index = this.#flat.length - 2; index >= 0; index -= 2) if (this.#flat[index] === name) return this.#flat[index + 1]
    return undefined
  }

  has(name: string): boolean {
    return this.get(name) !== undefined
  }

  *entries(): Generator<[string, Tag]> {
    for (let index = 0; index < this.#flat.length; index += 2) yield [this.#flat[index] as string, this.#flat[index + 1]!]
  }

  whole(name: string, from: number, to: number): number {
    const isWhole = (tag: Tag) => typeof tag === "number" && Number.isInteger(tag) && tag >= from && tag <= to
    return this.#take(name, `a whole number from ${from} to ${to}`, isWhole)
  }

  text(name: string): string {
    return this.#take(name, "text", (tag) => typeof tag === "string")
  }

  compound(name: string): Compound {
    return this.#take(name, "a compound", (tag) => tag instanceof Compound)
  }

  bytes(name: string): Bytes {
    return this.#take(name, "bytes", (tag) => tag instanceof Bytes)
  }

  longs(name: string): Longs {
    return this.#take(name, "longs", (tag) => tag instanceof Longs)
  }

  compounds(name: string): Compound[] {
    return this.#take(name, "a list of compounds", (tag) => Array.isArray(tag) && tag.every((item) => item instanceof Compound))
  }

  /** Three numbers, as a list or as an array. */
  position(name: string): [number, number, number] {
    const isPosition = (tag: Tag) =>
      (tag instanceof Ints && tag.length === 3) || (Array.isArray(tag) && tag.length === 3 && tag.every(Number.isInteger))
    const value = this.#take<Ints | number[]>(name, "three whole numbers", isPosition)
    return [value.at(0)!, value.at(1)!, value.at(2)!]
  }

  /** A list that may be left out when it is empty. */
  optionalCompounds(name: string): Compound[] {
    const value = this.get(name)
    // An empty list has no type that says what it would hold.
    return value === undefined || (Array.isArray(value) && value.length === 0) ? [] : this.compounds(name)
  }

  #take<T extends Tag>(name: string, wanted: string, fits: (tag: Tag) => boolean): T {
    const value = this.get(name)
    if (value === undefined) throw broken(`${this.#pathOf(name)} is missing`)
    if (!fits(value)) throw broken(`${this.#pathOf(name)} is not ${wanted}`)
    return value as T
  }

  #pathOf(name: string): string {
    const path = [name]
    for (let at: Compound | undefined = this; at && path.length < SHOWN_OF_PATH; at = at.#parent) if (at.#name) path.unshift(at.#name)
    return path.map(printable).join(" > ")
  }
}

/** Reads one unpacked file of Minecraft's binary format. The bytes may come from anybody. */
export function readNbt(bytes: Buffer): Compound {
  let at = 0
  let values = 0
  let depth = 0

  const take = (length: number): number => {
    if (at + length > bytes.length) throw broken("it ends too early")
    at += length
    return at - length
  }
  const numbers = (size: number): Buffer => {
    const count = bytes.readInt32BE(take(4))
    if (count < 0 || count * size > bytes.length - at) throw broken(`it names ${count} values and ends before them`)
    const start = take(count * size)
    return bytes.subarray(start, at)
  }
  const text = (): string => {
    const start = take(bytes.readUInt16BE(take(2)))
    return bytes.toString("utf8", start, at)
  }
  const nested = <T>(read: () => T): T => {
    if (++depth > MOST_NESTED) throw broken(`it is nested more than ${MOST_NESTED} levels deep`)
    const value = read()
    depth--
    return value
  }

  function payload(type: number, parent: Compound, name: string): Tag {
    if (++values > MOST_VALUES) throw new Failure("setup-failed", `the file is too large: it holds more than ${MOST_VALUES} values`)
    switch (type) {
      case 1:
        return bytes.readInt8(take(1))
      case 2:
        return bytes.readInt16BE(take(2))
      case 3:
        return bytes.readInt32BE(take(4))
      case 4:
        return bytes.readBigInt64BE(take(8))
      case 5:
        return bytes.readFloatBE(take(4))
      case 6:
        return bytes.readDoubleBE(take(8))
      case 7:
        return new Bytes(numbers(1))
      case 8:
        return text()
      case 9:
        return nested(() => list(parent, name))
      case 10:
        return nested(() => compound(new Compound(parent, name)))
      case 11:
        return new Ints(numbers(4))
      case 12:
        return new Longs(numbers(8))
      default:
        throw broken(`it has a value of the unknown type ${type}`)
    }
  }

  function list(parent: Compound, name: string): Tag[] {
    const type = bytes.readUInt8(take(1))
    const count = bytes.readInt32BE(take(4))
    if (count <= 0) return []
    if (type === 0) throw broken("it has a list of nothing")
    const items: Tag[] = []
    for (let index = 0; index < count; index++) items.push(payload(type, parent, name))
    // A copy has no room to grow, which counts when there are a million lists.
    return items.slice()
  }

  function compound(result: Compound): Compound {
    const flat: (string | Tag)[] = []
    for (let type = bytes.readUInt8(take(1)); type !== 0; type = bytes.readUInt8(take(1))) {
      const name = text()
      flat.push(name, payload(type, result, name))
    }
    if (flat.length) result.fill(flat.slice())
    return result
  }

  if (bytes.length === 0) throw broken("it is empty")
  if (bytes.length > MOST_BYTES) throw broken("it is too large")
  if (bytes[0] !== 10) throw new Failure("setup-failed", "this is not a schematic: it is not in Minecraft's binary format (NBT)")
  take(1)
  text()
  return compound(new Compound())
}
