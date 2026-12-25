import { formatPos } from "../blocks.ts"
import { broken, type Budget } from "./limits.ts"
import { idOf, type Machine, paletteEntry, type Placed, requireInside, type Stored, stored } from "./machine.ts"
import { Compound } from "./nbt.ts"

/** Files of vanilla's structure block. */
export function readStructure(root: Compound, budget: Budget): Machine {
  const size = root.position("size")
  budget.box(size)
  const isRandom = !root.has("palette") && root.has("palettes")
  const palette = (isRandom ? firstPalette(root) : root.optionalCompounds("palette")).map(paletteEntry)
  const byPosition = new Map<string, Placed>()
  const contents: Stored[] = []
  for (const block of root.optionalCompounds("blocks")) {
    const pos = block.position("pos")
    requireInside(pos, size)
    const id = block.whole("state", 0, palette.length - 1)
    const state = palette[id]
    if (byPosition.has(formatPos(pos))) throw broken(`it has two blocks at ${formatPos(pos)}`)
    if (state) {
      budget.block()
      byPosition.set(formatPos(pos), { pos, state })
    }
    if (block.has("nbt")) {
      const entity = block.compound("nbt")
      contents.push(stored(pos, idOf(entity), entity))
    }
  }
  return {
    format: "Minecraft structure",
    dataVersion: root.has("DataVersion") ? root.whole("DataVersion", 0, 0x7fffffff) : undefined,
    size,
    blocks: [...byPosition.values()],
    stored: contents,
    entities: root.optionalCompounds("entities").map((entity) => (entity.has("nbt") ? idOf(entity.compound("nbt")) : undefined) ?? "unknown"),
    others: isRandom ? ["all its random variants but the first"] : [],
  }
}

function firstPalette(root: Compound): Compound[] {
  const palettes = root.get("palettes")
  const first = Array.isArray(palettes) ? palettes[0] : undefined
  if (!Array.isArray(first) || !first.every((entry) => entry instanceof Compound)) throw broken("its palettes cannot be read")
  return first
}
