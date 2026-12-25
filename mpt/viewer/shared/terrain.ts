import type { SavedTerrain } from "../../src/worldgen/saved.ts"

/** What the list of chunks shows. `id` is the name of the file. */
export interface TerrainEntry extends Pick<SavedTerrain, "world" | "chunk" | "sides" | "made" | "minecraft"> {
  id: string
  /** The first layer that differs, and the feature if it is that one. */
  layer?: string
  feature?: string
  /** So many values of that layer differ. */
  different: number
}

export function parseTerrain(text: string): SavedTerrain | undefined {
  try {
    const saved = JSON.parse(text) as Partial<SavedTerrain> | null
    return saved?.kind === "terrain" && saved.format === 1 && Array.isArray(saved.layers) ? (saved as SavedTerrain) : undefined
  } catch {
    return undefined
  }
}

export function entryOf(id: string, { world, chunk, sides, made, minecraft, cause, layers, placing }: SavedTerrain): TerrainEntry {
  const first = layers.find(({ changes }) => changes.length > 0)
  const layer = cause?.layer ?? first?.layer
  const wrong = placing?.wrong && (placing.expected[placing.wrong.before] ?? placing.actual[placing.wrong.before])
  const counted = layers.find((each) => each.layer === layer) ?? first
  return {
    id, world, chunk, sides, made, minecraft,
    ...(layer && { layer }),
    ...(layer === "features" && wrong && { feature: wrong.feature }),
    different: counted?.changes.reduce((sum, value, index) => sum + (index % 3 === 1 ? value : 0), 0) ?? 0,
  }
}
