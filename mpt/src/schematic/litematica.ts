import type { Pos } from "../protocol.ts"
import { formatPos, subtract } from "../blocks.ts"
import { Failure } from "../failure.ts"
import { broken, type Budget, FARTHEST } from "./limits.ts"
import { idOf, type Machine, paletteEntry, type Placed, requireInside, type Stored, stored } from "./machine.ts"
import { Compound, type Longs } from "./nbt.ts"

const LEAST_BITS = 2
const OLDEST_VERSION = 5

/** Files of the mod Litematica. A region is a box that starts at any of its corners, so a size can be negative. */
export function readLitematica(root: Compound, budget: Budget): Machine {
  const version = root.whole("Version", 0, 0x7fffffff)
  if (version < OLDEST_VERSION) {
    throw new Failure("setup-failed", `this is a Litematica file of version ${version}, and only ${OLDEST_VERSION} and later are read. Load it with a current Litematica and save it again`)
  }
  const regions = [...root.compound("Regions").entries()].map(([, region]) => {
    if (!(region instanceof Compound)) throw broken("a region cannot be read")
    return readRegion(region, budget)
  })
  if (!regions.length) throw broken("it has no regions")
  const corner = regions.map(({ from }) => from).reduce((a, b) => a.map((value, axis) => Math.min(value, b[axis]!)) as Pos)
  const end = regions.map(({ to }) => to).reduce((a, b) => a.map((value, axis) => Math.max(value, b[axis]!)) as Pos)
  const byPosition = new Map<string, Placed>()
  let covered = 0
  for (const { pos, state } of regions.flatMap(({ blocks }) => blocks)) {
    const block = { pos: subtract(pos, corner), state }
    const key = formatPos(block.pos)
    if (byPosition.has(key) && byPosition.get(key)!.state !== state) covered++
    byPosition.set(key, block)
  }
  const waiting = regions.reduce((sum, { ticks }) => sum + ticks, 0)
  return {
    format: `Litematica file, version ${version}${regions.length > 1 ? `, ${regions.length} regions` : ""}`,
    dataVersion: root.whole("MinecraftDataVersion", 0, 0x7fffffff),
    size: subtract(end, corner).map((value) => value + 1) as Pos,
    blocks: [...byPosition.values()],
    stored: regions.flatMap((region) => region.stored.map((entity): Stored => ({ ...entity, pos: subtract(entity.pos, corner) }))),
    entities: regions.flatMap(({ entities }) => entities),
    others: [
      ...(waiting ? [`${waiting} scheduled ${waiting === 1 ? "tick" : "ticks"}`] : []),
      ...(covered ? [`${covered} ${covered === 1 ? "block" : "blocks"} where a later region has another one`] : []),
    ],
  }
}

interface Region {
  from: Pos
  to: Pos
  blocks: Placed[]
  stored: Stored[]
  entities: string[]
  ticks: number
}

const vector = (value: Compound): Pos => ["x", "y", "z"].map((axis) => value.whole(axis, -FARTHEST, FARTHEST)) as Pos

function readRegion(region: Compound, budget: Budget): Region {
  const start = vector(region.compound("Position"))
  const signed = vector(region.compound("Size"))
  const size = signed.map(Math.abs) as Pos
  const from = start.map((value, axis) => (signed[axis]! < 0 ? value + signed[axis]! + 1 : value)) as Pos
  const place = ([x, y, z]: Pos): Pos => [from[0] + x, from[1] + y, from[2] + z]
  const palette = region.compounds("BlockStatePalette").map(paletteEntry)
  const [width, , length] = size
  const blocks: Placed[] = []
  let index = 0
  for (const id of packed(region.longs("BlockStates"), budget.box(size), palette.length)) {
    const state = palette[id]
    if (state) {
      budget.block()
      blocks.push({ pos: place([index % width, Math.floor(index / (width * length)), Math.floor(index / width) % length]), state })
    }
    index++
  }
  return {
    from,
    to: place([size[0] - 1, size[1] - 1, size[2] - 1]),
    blocks,
    stored: region.optionalCompounds("TileEntities").map((entity) => {
      const pos = vector(entity)
      requireInside(pos, size)
      return stored(place(pos), idOf(entity), entity)
    }),
    entities: region.optionalCompounds("Entities").map((entity) => idOf(entity) ?? "unknown"),
    ticks: region.optionalCompounds("PendingBlockTicks").length + region.optionalCompounds("PendingFluidTicks").length,
  }
}

/** Numbers of the same number of bits in a row, the lowest bits first, also across the border of two longs. */
export function* packed(longs: Longs, count: number, palette: number): Generator<number> {
  const bits = Math.max(LEAST_BITS, Math.ceil(Math.log2(Math.max(1, palette))))
  if (longs.length !== Math.ceil((count * bits) / 64)) throw broken(`it has ${longs.length} longs of blocks instead of ${Math.ceil((count * bits) / 64)}`)
  const mask = 2 ** bits - 1
  for (let index = 0; index < count; index++) {
    const word = Math.floor((index * bits) / 32)
    const offset = (index * bits) % 32
    const low = longs.word(word) >>> offset
    const high = offset + bits > 32 ? longs.word(word + 1) << (32 - offset) : 0
    const id = (low | high) & mask
    if (id >= palette) throw broken(`block ${id} is not in its palette`)
    yield id
  }
}
