import { join } from "node:path"
import { PACKAGE } from "../paths.ts"

/** What `world` asks a generator for, see "World generation" in docs/protocol.md. */
export interface World {
  dimension: string
  preset: string
  /** A signed 64-bit integer in decimal. */
  seed: string
  /** Folders with data packs on top of vanilla's, the last one goes first. */
  packs: string[]
  /** The structure sets that are on. */
  structures?: string[]
}

export type Chunk = [x: number, z: number]

export interface RecordedWorld extends World {
  /** Also the name of the file with the results. */
  name: string
  chunks: number
  /** The layer `features`, and with structures the ones that say where it goes wrong. It takes much longer than the others and needs more chunks around it without ties. */
  decorated?: true
  /** Chunks where a generator was wrong once, before the ones that are chosen. */
  always?: Chunk[]
}

export const RESULTS = join(PACKAGE, "worldgen")

const world = (name: string, dimension: string, seed: string, chunks: number, preset = "normal"): RecordedWorld => ({
  name, dimension: `minecraft:${dimension}`, preset: `minecraft:${preset}`, seed, packs: [], chunks,
})

const withStructures = (name: string, dimension: string, seed: string, chunks: number, sets: string): RecordedWorld => ({
  ...world(`structures-${name}`, dimension, seed, chunks), decorated: true, structures: sets.split(",").map((set) => `minecraft:${set}`),
})

export const WORLDS: readonly RecordedWorld[] = [
  world("overworld", "overworld", "42", 300),
  world("overworld-negative-seed", "overworld", "-4172144997902289642", 150),
  world("overworld-seed-0", "overworld", "0", 100),
  world("nether", "the_nether", "42", 150),
  world("nether-negative-seed", "the_nether", "-4172144997902289642", 100),
  world("end", "the_end", "42", 150),
  world("end-negative-seed", "the_end", "-4172144997902289642", 100),
  world("amplified", "overworld", "42", 100, "amplified"),
  world("large-biomes", "overworld", "42", 100, "large_biomes"),
  ...(
    [
      ["overworld", "42", 60, "normal"],
      ["overworld", "-4172144997902289642", 40, "normal"],
      ["the_nether", "42", 40, "normal"],
      ["the_end", "42", 40, "normal"],
      ["overworld", "42", 20, "amplified"],
    ] as const
  ).map(([dimension, seed, chunks, preset]): RecordedWorld => ({
    ...world(`features-${preset === "normal" ? dimension.replace("the_", "") : preset}${seed.startsWith("-") ? "-negative-seed" : ""}`, dimension, seed, chunks, preset),
    decorated: true,
  })),
  ...(
    [
      ["jigsaw", "overworld", 60, "abandoned_camp,ancient_cities,pillager_outposts,trail_ruins,trial_chambers,villages"],
      ["ancient-cities", "overworld", 8, "ancient_cities"],
      ["outposts", "overworld", 8, "pillager_outposts"],
      ["trail-ruins", "overworld", 8, "trail_ruins"],
      ["small", "overworld", 40, "igloos,ocean_ruins,ruined_portals,shipwrecks"],
      ["nether", "the_nether", 30, "nether_fossils,ruined_portals"],
      ["mineshafts", "overworld", 20, "mineshafts"],
      ["sand", "overworld", 16, "buried_treasures,desert_pyramids"],
      ["jungle-temples", "overworld", 8, "jungle_temples"],
      ["swamp-huts", "overworld", 6, "swamp_huts"],
      ["strongholds", "overworld", 24, "strongholds"],
      ["monuments", "overworld", 12, "ocean_monuments"],
      ["fortresses", "the_nether", 30, "nether_complexes"],
      ["end", "the_end", 20, "end_cities"],
    ] as const
  ).map(([name, dimension, chunks, sets]) => withStructures(name, dimension, "42", chunks, sets)),
  // With every structure, as players get them.
  withStructures("all-in-overworld", "overworld", "42", 3, "abandoned_camp,ancient_cities,buried_treasures,desert_pyramids,igloos,jungle_temples,mineshafts,ocean_monuments,ocean_ruins,pillager_outposts,ruined_portals,shipwrecks,strongholds,swamp_huts,trail_ruins,trial_chambers,villages,woodland_mansions"),
  withStructures("all-in-nether", "the_nether", "42", 5, "nether_complexes,nether_fossils,ruined_portals"),
  withStructures("all-in-end", "the_end", "42", 4, "end_cities"),
  // Vanilla draws the random numbers for the mobs of a mansion and for the carpets beside it from the same source.
  { ...withStructures("mansions", "overworld", "42", 15, "woodland_mansions"), always: [[943641, -1681736]] },
  { ...withStructures("mansion-in-pale-garden", "overworld", "7169166928278201005", 3, "woodland_mansions"), always: [[-18533, -41662], [-18533, -41664], [-18531, -41662]] },
]

/** What a live comparison may draw, with how often. */
export const KINDS: readonly { world: Omit<World, "seed">; weight: number }[] = [
  ...[["overworld", "normal", 6], ["the_nether", "normal", 3], ["the_end", "normal", 2], ["overworld", "amplified", 1], ["overworld", "large_biomes", 1]].map(
    ([dimension, preset, weight]) => ({ world: { dimension: `minecraft:${dimension}`, preset: `minecraft:${preset}`, packs: [] }, weight: weight as number }),
  ),
]

/** The world ends at block 29999984. */
export const LAST_CHUNK = 1_874_998
