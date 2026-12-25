import { type BlockKind, withProperties } from "mpt"
import { plus, type Pos, type Side, SIDE_NAMES, SIDES } from "./cells.ts"
import { type Sample, usualOf } from "./families.ts"

/** What lies on each side of a block, so that nothing about it changes by itself. */
export type Surroundings = Partial<Record<Side, string>>

const OPPOSITE: Record<Side, Side> = { down: "up", up: "down", north: "south", south: "north", west: "east", east: "west" }

const ONLY_BELOW: [RegExp, string][] = [
  [/_crop$|^(wheat|carrots|potatoes|beetroots)$|^(attached_)?(melon|pumpkin)_stem$/, "farmland[moisture=7]"],
  [/^cactus$/, "sand"],
  [/^chorus_/, "end_stone"],
]

const BELOW: [RegExp, string][] = [
  [/^(nether_wart|soul_fire)$/, "soul_sand"],
  [/^lily_pad$/, "ice"],
  [/^small_dripleaf$/, "clay"],
  [
    /_sapling$|_tulip$|_orchid$|eyeblossom$|dry_grass$|_fungus$|_roots$|_sprouts$|^big_dripleaf|_petals$|^(dandelion|golden_dandelion|poppy|allium|azure_bluet|oxeye_daisy|cornflower|lily_of_the_valley|wither_rose|torchflower|short_grass|fern|dead_bush|bush|firefly_bush|azalea|flowering_azalea|wildflowers|red_shrub|sweet_berry_bush|mangrove_propagule|sunflower|lilac|rose_bush|peony|large_fern|tall_grass|pitcher_plant|bamboo)$/,
    "dirt",
  ],
]

const propertyOf = (state: string, name: string): string | undefined => new RegExp(`[[,]${name}=([^,\\]]*)`).exec(state)?.[1]

export const nameOf = (state: string): string => state.replace(/\[.*/, "")

/** The other half of what takes two cells. */
function partnerOf(state: string): Surroundings {
  const facing = propertyOf(state, "facing") as Side | undefined
  switch (propertyOf(state, "half")) {
    case "lower":
      return { up: withProperties(state, { half: "upper" }) }
    case "upper":
      return { down: withProperties(state, { half: "lower" }) }
  }
  switch (propertyOf(state, "part")) {
    case "foot":
      return { [facing!]: withProperties(state, { part: "head" }) }
    case "head":
      return { [OPPOSITE[facing!]]: withProperties(state, { part: "foot" }) }
  }
  const name = nameOf(state)
  if (name === "piston_head") {
    const piston = propertyOf(state, "type") === "sticky" ? "sticky_piston" : "piston"
    return { [OPPOSITE[facing!]]: `${piston}[extended=true,facing=${facing}]` }
  }
  if (propertyOf(state, "extended") === "true") {
    return { [facing!]: `piston_head[facing=${facing},short=false,type=${name === "piston" ? "normal" : "sticky"}]` }
  }
  return name === "big_dripleaf_stem" ? { up: `big_dripleaf[facing=${facing}]` } : {}
}

/** Where the surroundings of a block at `pos` are. */
export const placesAround = (pos: Pos, around: Surroundings): Pos[] => (Object.keys(around) as Side[]).map((side) => plus(pos, SIDES[side]))

/** `solid` is the block for all sides where nothing special is needed. */
export function surroundingsOf({ state }: Sample, solid: string): Surroundings {
  const name = nameOf(state)
  const only = ONLY_BELOW.find(([pattern]) => pattern.test(name))
  if (only) return { down: only[1], ...partnerOf(state) }
  const all = Object.fromEntries(SIDE_NAMES.map((side) => [side, name === "cocoa" ? "jungle_log" : solid]))
  const below = BELOW.find(([pattern]) => pattern.test(name))
  const above = propertyOf(state, "hanging") === "true" && name === "mangrove_propagule" ? { up: "mangrove_leaves[persistent=true]" } : {}
  return { ...all, ...(below && { down: below[1] }), ...above, ...partnerOf(state) }
}

/** A block for the surroundings that no command takes for one of the samples. */
export const solidFor = (kinds: BlockKind[]): string => (kinds.some(({ name }) => name === "stone") ? "oak_log[axis=x]" : "stone")

/** What an item has to be placed on or against to hold. */
export const groundFor = (kind: BlockKind): string => (kind.name === "cocoa" ? "jungle_log" : (surroundingsOf(usualOf(kind), "stone").down ?? "stone"))
