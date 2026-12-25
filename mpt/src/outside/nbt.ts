/** Enough of Minecraft's binary format to write settings and schematics. A number is an int, a boolean a byte. */
export type Nbt = { [name: string]: NbtValue }
export type NbtValue = string | number | boolean | { long: string } | { short: number } | { double: number } | Uint8Array | Int32Array | BigInt64Array | NbtValue[] | Nbt

const [END, BYTE, SHORT, INT, LONG, DOUBLE, BYTES, STRING, LIST, COMPOUND, INTS, LONGS] = [0, 1, 2, 3, 4, 6, 7, 8, 9, 10, 11, 12]

export const nbtFile = (root: Nbt, name = ""): Buffer => Buffer.concat([Buffer.from([COMPOUND]), string(name), payload(root)])

function typeOf(value: NbtValue): number {
  if (typeof value === "string") return STRING
  if (typeof value === "number") return INT
  if (typeof value === "boolean") return BYTE
  if (Array.isArray(value)) return LIST
  if (value instanceof Uint8Array) return BYTES
  if (value instanceof Int32Array) return INTS
  if (value instanceof BigInt64Array) return LONGS
  if (isShort(value)) return SHORT
  if (isDouble(value)) return DOUBLE
  return isLong(value) ? LONG : COMPOUND
}

const isShort = (value: object): value is { short: number } => Object.keys(value).join() === "short"
const isDouble = (value: object): value is { double: number } => Object.keys(value).join() === "double"
const isLong = (value: object): value is { long: string } => Object.keys(value).join() === "long"

function payload(value: NbtValue): Buffer {
  if (typeof value === "string") return string(value)
  if (typeof value === "number") return int(value)
  if (typeof value === "boolean") return Buffer.from([value ? 1 : 0])
  if (Array.isArray(value)) return Buffer.concat([Buffer.from([value.length ? typeOf(value[0]!) : END]), int(value.length), ...value.map(payload)])
  if (value instanceof Uint8Array) return Buffer.concat([int(value.length), value])
  if (value instanceof Int32Array) return Buffer.concat([int(value.length), ...Array.from(value, int)])
  if (value instanceof BigInt64Array) return Buffer.concat([int(value.length), ...Array.from(value, long)])
  if (isShort(value)) return int(value.short).subarray(2)
  if (isDouble(value)) return double(value.double)
  if (isLong(value)) return long(BigInt(value.long))
  const entries = Object.entries(value).map(([name, entry]) => Buffer.concat([Buffer.from([typeOf(entry)]), string(name), payload(entry)]))
  return Buffer.concat([...entries, Buffer.from([END])])
}

function long(value: bigint): Buffer {
  const bytes = Buffer.alloc(8)
  bytes.writeBigInt64BE(value)
  return bytes
}

function double(value: number): Buffer {
  const bytes = Buffer.alloc(8)
  bytes.writeDoubleBE(value)
  return bytes
}

function int(value: number): Buffer {
  const bytes = Buffer.alloc(4)
  bytes.writeInt32BE(value)
  return bytes
}

function string(value: string): Buffer {
  const bytes = Buffer.from(value)
  const length = Buffer.alloc(2)
  length.writeUInt16BE(bytes.length)
  return Buffer.concat([length, bytes])
}
