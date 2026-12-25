import type { AssetStatus } from "../../shared/api.ts"
import type { TerrainEntry } from "../../shared/terrain.ts"
import type { OpenedTerrain, Stage } from "./model.ts"

/** In the order in which a chunk is made. */
export const LAYERS = [
  { id: "noise-biomes", name: "Biomes", about: "Which biome each 4 x 4 x 4 blocks belong to, painted on the terrain" },
  { id: "substances", name: "Terrain", about: "What the noise says: rock, water, lava or air" },
  { id: "carving-mask", name: "Caves", about: "What caves and canyons carve out" },
  { id: "terrain", name: "Surface", about: "The terrain with its surface blocks, after the caves" },
  { id: "features", name: "Features", about: "Trees, plants, ores and everything else that is placed" },
] as const
export type LayerId = (typeof LAYERS)[number]["id"]

export const VIEWS = ["both", "right", "tested", "differences"] as const
export type TerrainView = (typeof VIEWS)[number]

export const AREAS = ["place", "chunk", "all"] as const
export type Area = (typeof AREAS)[number]

export interface TerrainState {
  entries: TerrainEntry[] | undefined
  connected: boolean
  id: string | undefined
  opened: OpenedTerrain | undefined
  problem: string | undefined

  layer: LayerId
  stage: Stage
  view: TerrainView
  area: Area
  /** The place in the list of the layer. */
  place: number
  /** Blocks from here up are left out. */
  cut: number | undefined
  /** Without the rock at the edges, so that a person sees into caves from outside. */
  hollow: boolean

  assets: AssetStatus | undefined
  textures: boolean
  consentClosed: boolean
}
