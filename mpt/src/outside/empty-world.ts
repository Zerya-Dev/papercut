import type { Nbt } from "./nbt.ts"

/** A world folder in vanilla's format with nothing in it, for servers that have no setting for a flat world. */
export function emptyWorld(minecraft: string, dataVersion: number): Record<string, Nbt> {
  const overworld = "minecraft:overworld"
  const seed = { long: "0" }
  const settings = { biome: "minecraft:plains", features: false, lakes: false, layers: [] }
  return {
    "world/level.dat": {
      Data: {
        DataVersion: dataVersion,
        version: 19133,
        LevelName: "world",
        allowCommands: true,
        Version: { Id: dataVersion, Name: minecraft, Series: "main", Snapshot: false },
        WorldGenSettings: { seed },
        spawn: { dimension: overworld, pos: [0, 66, 0] },
      },
    },
    "world/data/minecraft/world_gen_settings.dat": {
      data: {
        DataVersion: dataVersion,
        bonus_chest: false,
        generate_structures: false,
        seed,
        dimensions: { [overworld]: { type: overworld, generator: { type: "minecraft:flat", settings } } },
      },
    },
  }
}
