import { gzipSync } from "node:zlib"
import type { Pos } from "../protocol.ts"
import { formatPos, parsePos, parseState, subtract } from "../blocks.ts"
import { type Nbt, nbtFile, type NbtValue } from "../outside/nbt.ts"

/** A machine by position. Positions that are missing are air. */
export type Blocks = Record<string, string>

export interface Extras {
  dataVersion?: number
  /** Data of blocks, by position. */
  stored?: Record<string, { id: string; values: Nbt }>
  /** Ids. */
  entities?: string[]
}

const CURRENT = 5141

const full = (name: string): string => (name.includes(":") ? name : `minecraft:${name}`)

function box(blocks: Blocks): { low: Pos; size: Pos } {
  const positions = Object.keys(blocks).map(parsePos)
  const along = (axis: number, choose: (...values: number[]) => number) => choose(...positions.map((pos) => pos[axis]!))
  const low = [0, 1, 2].map((axis) => along(axis, Math.min)) as Pos
  return { low, size: [0, 1, 2].map((axis) => along(axis, Math.max) - low[axis]! + 1) as Pos }
}

/** Every position of the box, x first, then z, then y, as numbers in a palette that starts with air. */
function numbered(blocks: Blocks, low: Pos, size: Pos): { palette: string[]; ids: number[] } {
  const palette = ["air"]
  const ids: number[] = []
  for (let y = 0; y < size[1]; y++) {
    for (let z = 0; z < size[2]; z++) {
      for (let x = 0; x < size[0]; x++) {
        const state = blocks[formatPos([x + low[0], y + low[1], z + low[2]])] ?? "air"
        if (!palette.includes(state)) palette.push(state)
        ids.push(palette.indexOf(state))
      }
    }
  }
  return { palette, ids }
}

function varint(value: number): number[] {
  return value < 0x80 ? [value] : [(value & 0x7f) | 0x80, ...varint(value >>> 7)]
}

function paletteEntry(state: string, isOld = true): Nbt {
  const { name, properties } = parseState(state)
  if (!isOld) return { id: full(name), ...(properties.size && { properties: Object.fromEntries(properties) }) }
  return { Name: full(name), ...(properties.size && { Properties: Object.fromEntries(properties) }) }
}

/** A .schem file. Its sizes are unsigned shorts, and the third version has one more level and other names. */
export function sponge(version: 2 | 3, blocks: Blocks, { dataVersion = CURRENT, stored = {}, entities = [] }: Extras = {}): Buffer {
  const { low, size } = box(blocks)
  const { palette, ids } = numbered(blocks, low, size)
  const data = {
    Palette: Object.fromEntries(palette.map((state, id) => [full(state), id])),
    [version === 3 ? "Data" : "BlockData"]: Uint8Array.from(ids.flatMap(varint)),
    BlockEntities: Object.entries(stored).map(([pos, { id, values }]): NbtValue => {
      const place = { Id: full(id), Pos: Int32Array.from(subtract(parsePos(pos), low)) }
      return version === 3 ? { ...place, Data: values } : { ...place, ...values }
    }),
  }
  const [Width, Height, Length] = size.map((short) => ({ short }))
  const root: Nbt = {
    Version: version,
    DataVersion: dataVersion,
    Width: Width!,
    Height: Height!,
    Length: Length!,
    Offset: Int32Array.from(low),
    Entities: entities.map((id) => ({ Id: full(id) })),
    ...(version === 3 ? { Blocks: data } : { ...data, PaletteMax: palette.length }),
  }
  return gzipSync(version === 3 ? nbtFile({ Schematic: root }) : nbtFile(root, "Schematic"))
}

/** A .litematic file with one region for each part. `from` is the corner where each region starts, for negative sizes. */
export function litematica(parts: Blocks[], { dataVersion = CURRENT, stored = {}, entities = [] }: Extras = {}, from: "low" | "high" = "low"): Buffer {
  const vector = ([x, y, z]: Pos): Nbt => ({ x, y, z })
  const regions = parts.map((blocks, index): [string, Nbt] => {
    const { low, size } = box(blocks)
    const { palette, ids } = numbered(blocks, low, size)
    const start = from === "low" ? low : (low.map((value, axis) => value + size[axis]! - 1) as Pos)
    return [
      `region ${index}`,
      {
        Position: vector(start),
        Size: vector(from === "low" ? size : (size.map((value) => -value) as Pos)),
        BlockStatePalette: palette.map((state) => paletteEntry(state)),
        BlockStates: packed(ids, Math.max(2, Math.ceil(Math.log2(palette.length)))),
        TileEntities: Object.entries(index === 0 ? stored : {}).map(([pos, { id, values }]) => ({ id: full(id), ...vector(subtract(parsePos(pos), low)), ...values })),
        Entities: index === 0 ? entities.map((id) => ({ id: full(id) })) : [],
        PendingBlockTicks: [],
        PendingFluidTicks: [],
      },
    ]
  })
  return gzipSync(nbtFile({ Version: 7, SubVersion: 1, MinecraftDataVersion: dataVersion, Metadata: { Name: "test" }, Regions: Object.fromEntries(regions) }))
}

function packed(ids: number[], bits: number): BigInt64Array {
  const longs = new BigUint64Array(Math.ceil((ids.length * bits) / 64))
  for (const [index, id] of ids.entries()) {
    for (let bit = 0; bit < bits; bit++) {
      const at = index * bits + bit
      if ((id >> bit) & 1) longs[Math.floor(at / 64)]! |= 1n << BigInt(at % 64)
    }
  }
  return new BigInt64Array(longs.buffer)
}

/** The file of a structure block, which lists only the positions it was given. */
export function structure(blocks: Blocks, { dataVersion = CURRENT, stored = {}, entities = [] }: Extras = {}, isOld = false): Buffer {
  const { low, size } = box(blocks)
  const palette = [...new Set(Object.values(blocks))]
  return gzipSync(
    nbtFile({
      DataVersion: dataVersion,
      size: [...size],
      palette: palette.map((state) => paletteEntry(state, isOld)),
      blocks: Object.entries(blocks).map(([pos, state]) => {
        const data = stored[pos]
        return { pos: [...subtract(parsePos(pos), low)], state: palette.indexOf(state), ...(data && { nbt: { id: full(data.id), ...data.values } }) }
      }),
      entities: entities.map((id) => ({ nbt: { id: full(id) } })),
    }),
  )
}
