import type { Pos } from "../protocol.ts"
import { Failure } from "../failure.ts"
import { broken, type Budget, printable } from "./limits.ts"
import { blockState, idOf, LONGEST_STATE, type Machine, type Placed, requireInside, stored } from "./machine.ts"
import { Bytes, Compound } from "./nbt.ts"

/** Sponge schematics, https://github.com/SpongePowered/Schematic-Specification */
export function readSponge(root: Compound, budget: Budget): Machine {
  const version = root.whole("Version", 0, 0x7fffffff)
  if (version !== 2 && version !== 3) {
    throw new Failure("setup-failed", `this is a Sponge schematic of version ${version}, and only 2 and 3 are read. Load it with a current WorldEdit and save it again`)
  }
  const size = ["Width", "Height", "Length"].map((name) => root.whole(name, -0x8000, 0xffff) & 0xffff) as Pos
  const count = budget.box(size)
  const isNew = version === 3
  const container = isNew ? root.compound("Blocks") : root
  const palette = readPalette(container.compound("Palette"))
  const blocks: Placed[] = []
  const [width, , length] = size
  let index = 0
  for (const id of varints(container.bytes(isNew ? "Data" : "BlockData"), count)) {
    if (!palette.has(id)) throw broken(`block ${id} is not in its palette`)
    const state = palette.get(id)
    if (state) {
      budget.block()
      blocks.push({ pos: [index % width, Math.floor(index / (width * length)), Math.floor(index / width) % length], state })
    }
    index++
  }
  const biomes = isNew ? root.has("Biomes") : root.has("BiomeData")
  return {
    format: `Sponge schematic, version ${version}`,
    dataVersion: root.whole("DataVersion", 0, 0x7fffffff),
    size,
    blocks,
    stored: container.optionalCompounds("BlockEntities").map((entity) => {
      const pos = entity.position("Pos")
      requireInside(pos, size)
      return isNew && entity.has("Data") ? stored(pos, idOf(entity), entity.compound("Data")) : stored(pos, idOf(entity), entity)
    }),
    entities: root.optionalCompounds("Entities").map((entity) => idOf(entity) ?? "unknown"),
    others: biomes ? ["its biomes"] : [],
  }
}

function readPalette(entries: Compound): Map<number, string | undefined> {
  const palette = new Map<number, string | undefined>()
  for (const [text, id] of entries.entries()) {
    if (text.length > LONGEST_STATE) throw broken(`${printable(text)} is not a block`)
    const [, name, list] = /^([^[\]]+)(?:\[([^[\]]*)\])?$/.exec(text) ?? []
    if (!name || !Number.isInteger(id)) throw broken("its palette cannot be read")
    const pairs = list ? list.split(",").map((pair) => pair.split("=")) : []
    if (pairs.some((pair) => pair.length !== 2)) throw broken(`${printable(name)} has a property that cannot be read`)
    palette.set(id as number, blockState(name, pairs as [string, string][]))
  }
  return palette
}

const LONGEST_VARINT = 5

/** Exactly `count` numbers of 7 bits per byte, the lowest bits first. */
export function* varints({ bytes }: Bytes, count: number): Generator<number> {
  let at = 0
  for (let index = 0; index < count; index++) {
    let value = 0
    for (let part = 0; ; part++) {
      if (part === LONGEST_VARINT) throw broken("a block number is longer than 5 bytes")
      const byte = bytes[at++]
      if (byte === undefined) throw broken(`it has ${index} blocks instead of ${count}`)
      value += (byte & 0x7f) * 2 ** (7 * part)
      if (byte < 0x80) break
    }
    yield value
  }
  if (at !== bytes.length) throw broken(`it has more than the ${count} blocks of its size`)
}
