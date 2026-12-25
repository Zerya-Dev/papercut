import { closeSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync, writeSync } from "node:fs"
import { dirname, join } from "node:path"
import { deflateSync, gunzipSync, gzipSync, inflateSync } from "node:zlib"
import { lz4Blocks, unpackLz4Blocks } from "./lz4.ts"

const SECTOR = 4096
const HEADER = 2 * SECTOR
const OUTSIDE = 128
const MOST_SECTORS = 255

export const PACKINGS = { gzip: 1, zlib: 2, none: 3, lz4: 4 } as const
export type Packing = keyof typeof PACKINGS

interface Stored {
  x: number
  z: number
  packing: number
  packed: Buffer
}

/** One file with up to 32 x 32 chunks. */
export class RegionFile {
  readonly #path: string

  constructor(folder: string, x: number, z: number) {
    this.#path = join(folder, `r.${x >> 5}.${z >> 5}.mca`)
  }

  static at(path: string): RegionFile {
    const [, x, z] = /r\.(-?\d+)\.(-?\d+)\.mca$/.exec(path)!
    return new RegionFile(dirname(path), Number(x) << 5, Number(z) << 5)
  }

  /** The places of all chunks in the file. */
  chunks(bytes = this.#bytes()): { x: number; z: number }[] {
    if (bytes.length < HEADER) return []
    const [, baseX, baseZ] = /r\.(-?\d+)\.(-?\d+)\.mca$/.exec(this.#path)!
    return Array.from({ length: 1024 }, (_, index) => index)
      .filter((index) => bytes.readUInt32BE(4 * index) !== 0)
      .map((index) => ({ x: Number(baseX) * 32 + (index % 32), z: Number(baseZ) * 32 + Math.floor(index / 32) }))
  }

  /** The content of all chunks, for which the file is read once. */
  contents(): { x: number; z: number; data: Buffer }[] {
    const bytes = this.#bytes()
    return this.chunks(bytes).map(({ x, z }) => ({ x, z, data: unpack(this.stored(x, z, bytes)!) }))
  }

  read(x: number, z: number): Buffer | undefined {
    const stored = this.stored(x, z)
    return stored && unpack(stored)
  }

  /** As it lies in the file, and with the data of a large chunk from the file beside it. */
  stored(x: number, z: number, bytes = this.#bytes()): Stored | undefined {
    const entry = bytes.length < HEADER ? 0 : bytes.readUInt32BE(4 * indexOf(x, z))
    if (entry === 0) return undefined
    const start = (entry >> 8) * SECTOR
    const length = bytes.readUInt32BE(start)
    const packing = bytes[start + 4]!
    if (packing >= OUTSIDE) return { x, z, packing: packing - OUTSIDE, packed: readFileSync(this.#large(x, z)) }
    if (start + 4 + length > bytes.length) throw new Error(`the chunk ${x} ${z} ends behind the end of ${this.#path}`)
    return { x, z, packing, packed: bytes.subarray(start + 5, start + 4 + length) }
  }

  isLarge = (x: number, z: number): boolean => existsSync(this.#large(x, z))

  /** Puts one chunk behind all others and changes nothing else. */
  write(x: number, z: number, data: Buffer, packing: Packing = "zlib"): void {
    this.writeStored({ x, z, packing: PACKINGS[packing], packed: pack(data, packing) })
  }

  writeStored({ x, z, packing, packed }: Stored): void {
    const bytes = this.#bytes()
    const isLarge = Math.ceil((packed.length + 5) / SECTOR) > MOST_SECTORS
    mkdirSync(dirname(this.#path), { recursive: true })
    if (isLarge) writeFileSync(this.#large(x, z), packed)
    else rmSync(this.#large(x, z), { force: true })
    const content = isLarge ? Buffer.alloc(0) : packed
    const start = Math.max(Math.ceil(bytes.length / SECTOR), HEADER / SECTOR)
    const sectors = Math.ceil((content.length + 5) / SECTOR)
    const record = Buffer.alloc(sectors * SECTOR)
    record.writeUInt32BE(content.length + 1)
    record[4] = isLarge ? packing + OUTSIDE : packing
    content.copy(record, 5)
    const whole = Buffer.concat([bytes, Buffer.alloc(start * SECTOR - bytes.length), record])
    whole.writeUInt32BE((start << 8) | sectors, 4 * indexOf(x, z))
    whole.writeUInt32BE(1, SECTOR + 4 * indexOf(x, z))
    writeFileSync(this.#path, whole)
  }

  /** Changes bytes of a record, which begins with its length and its packing, to break it. */
  damage(x: number, z: number, at: number, bytes: Buffer): void {
    const entry = this.#bytes().readUInt32BE(4 * indexOf(x, z))
    this.#overwrite((entry >> 8) * SECTOR + at, bytes)
  }

  /** Says that the chunk is somewhere else, for example behind the end of the file. */
  point(x: number, z: number, sector: number, sectors: number): void {
    const entry = Buffer.alloc(4)
    entry.writeUInt32BE(((sector << 8) | sectors) >>> 0)
    this.#overwrite(4 * indexOf(x, z), entry)
  }

  #overwrite(at: number, bytes: Buffer): void {
    const file = openSync(this.#path, "r+")
    writeSync(file, bytes, 0, bytes.length, at)
    closeSync(file)
  }

  #bytes = (): Buffer => (existsSync(this.#path) ? readFileSync(this.#path) : Buffer.alloc(0))

  #large = (x: number, z: number): string => join(dirname(this.#path), `c.${x}.${z}.mcc`)
}

const indexOf = (x: number, z: number): number => (x & 31) + 32 * (z & 31)

function pack(data: Buffer, packing: Packing): Buffer {
  switch (packing) {
    case "gzip": return gzipSync(data)
    case "zlib": return deflateSync(data)
    case "none": return data
    case "lz4": return lz4Blocks(data)
  }
}

function unpack({ x, z, packing, packed }: Stored): Buffer {
  switch (packing) {
    case PACKINGS.gzip: return gunzipSync(packed)
    case PACKINGS.zlib: return inflateSync(packed)
    case PACKINGS.none: return packed
    case PACKINGS.lz4: return unpackLz4Blocks(packed)
    default: throw new Error(`the chunk ${x} ${z} is packed in the unknown way ${packing}`)
  }
}
