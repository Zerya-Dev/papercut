import { type BlockKind, everyBlock, withProperties } from "mpt"

/** A block belongs to the first family that fits. A new block that fits nowhere is among the other blocks. */
const FAMILIES = {
  slabs: /_slab$/,
  stairs: /_stairs$/,
  walls: /_wall$/,
  fences: /_fence$/,
  "fence gates": /_fence_gate$/,
  "panes and bars": /_pane$|_bars$/,
  "doors and trapdoors": /door$/,
  "buttons and plates": /_button$|_pressure_plate$|^lever$/,
  redstone: /^redstone_(wire|torch|wall_torch|lamp|block)$|^(repeater|comparator|observer|note_block|moving_piston)$|piston(_head)?$/,
  rails: /rail$/,
  "torches and lanterns": /torch$|lantern$|^ladder$|_rod$/,
  chains: /_chain$/,
  crystals: /_bud$|_cluster$|_crystal$/,
  signs: /_sign$/,
  "banners and heads": /_banner$|_head$|_skull$/,
  beds: /_bed$/,
  "candles and cakes": /candle$|cake$/,
  carpets: /_carpet$|^snow$/,
  corals: /_coral(_block|_fan|_wall_fan)?$/,
  "flower pots": /^potted_|^flower_pot$/,
  leaves: /_leaves$/,
  "logs and pillars": ({ properties }: BlockKind) => properties.size === 1 && properties.has("axis"),
  "glazed terracotta": /_glazed_terracotta$/,
  "shulker boxes": /shulker_box$/,
  containers:
    /chest$|furnace$|_shelf$|bookshelf$|^(barrel|smoker|hopper|dispenser|dropper|crafter|lectern|jukebox|decorated_pot|brewing_stand|bee_nest|beehive)$/,
  "small plants":
    /_sapling$|_tulip$|_orchid$|eyeblossom$|dry_grass$|_fungus$|_roots$|_sprouts$|dripleaf(_stem)?$|_petals$|^(red|brown)_mushroom$|^(dandelion|golden_dandelion|poppy|allium|azure_bluet|oxeye_daisy|cornflower|lily_of_the_valley|wither_rose|torchflower|short_grass|fern|dead_bush|bush|firefly_bush|azalea|flowering_azalea|wildflowers|leaf_litter|red_shrub|cactus_flower|sweet_berry_bush|mangrove_propagule|lily_pad|frogspawn|shelf_mushroom|spore_blossom|sea_pickle|seagrass|nether_wart|cocoa)$/,
  "tall plants": /_crop$|vines?(_plant)?$|_stem$|^(sunflower|lilac|rose_bush|peony|large_fern|tall_grass|tall_seagrass|pitcher_plant|wheat|carrots|potatoes|beetroots|cactus|sugar_cane|bamboo|bamboo_sapling|kelp|kelp_plant|chorus_plant|chorus_flower|pale_hanging_moss|glow_lichen|resin_clump|sculk_vein|pointed_dripstone|icicle|sulfur_spike|scaffolding)$/,
  "copper that changes": /copper_bulb$|copper_golem_statue$|copper_grate$/,
  "falling blocks": /anvil$|_concrete_powder$|^(suspicious_)?(sand|gravel)$|^(red_sand|dragon_egg)$/,
  "fluids and fire": /^(water|lava|bubble_column|fire|soul_fire)$/,
  "special blocks":
    /^(beacon|conduit|spawner|trial_spawner|vault|creaking_heart|enchanting_table|cobweb|tnt|bell|(soul_)?campfire|daylight_detector|tripwire|tripwire_hook|potent_sulfur|structure_void|light|barrier|jigsaw)$|^end_(portal|gateway)|command_block$|^(structure|test)_|sculk_/,
  "plain blocks": ({ properties }: BlockKind) => properties.size === 0,
  "other blocks": /^/,
} as const

export type Family = keyof typeof FAMILIES

export const FAMILY_NAMES = Object.keys(FAMILIES) as Family[]

const fits = (family: Family, kind: BlockKind): boolean => {
  const rule = FAMILIES[family]
  return typeof rule === "function" ? rule(kind) : rule.test(kind.name)
}

export const blocksOf = (family: Family): BlockKind[] => everyBlock().filter((kind) => FAMILY_NAMES.find((name) => fits(name, kind)) === family)

/** One state to test, with a short name for the result. */
export interface Sample {
  /** The name of the block, and the properties that are not as usual. */
  label: string
  state: string
}

const MOST_STATES = 64

/** Water would flow out of the scene. It changes no shape and no support. */
const LEFT_OUT = "waterlogged"

const usual = ({ state, properties }: BlockKind): string => (properties.has(LEFT_OUT) ? withProperties(state, { [LEFT_OUT]: "false" }) : state)

export const usualOf = (kind: BlockKind): Sample => ({ label: kind.name, state: usual(kind) })

/** The lowest and the highest number stand for those between them. */
const choicesOf = (values: readonly string[]): readonly string[] => (/^\d+$/.test(values[0]!) ? [...new Set([values[0]!, values.at(-1)!])] : values)

/** A block in all states, or with too many of them in the ones that differ from the usual one in one property. */
export function variantsOf(kind: BlockKind): Sample[] {
  const choices = [...kind.properties].filter(([name]) => name !== LEFT_OUT).map(([name, values]) => choicesOf(values).map((value) => ({ [name]: value })))
  const count = choices.reduce((product, { length }) => product * length, 1)
  const changes = count > MOST_STATES ? choices.flat() : choices.reduce((all, some) => all.flatMap((one) => some.map((other) => ({ ...one, ...other }))), [{}])
  const states = new Set([usual(kind), ...changes.map((change) => withProperties(usual(kind), change))])
  return [...states].map((state) => ({ label: withoutUsual(state, usual(kind)), state }))
}

function withoutUsual(state: string, normal: string): string {
  const [name, ...listed] = state.split(/[[\],]/)
  const known = new Set(normal.split(/[[\],]/))
  const special = listed.filter((property) => !known.has(property))
  return special.length ? `${name}[${special.join(",")}]` : name!
}

/** One block for each set of properties. */
export const examplesIn = (kinds: BlockKind[]): BlockKind[] =>
  [...Map.groupBy(kinds, ({ properties }) => JSON.stringify([...properties])).values()].map(([first]) => first!)

export const examplesOf = (family: Family): BlockKind[] => examplesIn(blocksOf(family))

/** Every block of a family as usual, and the examples in their other states. */
export function samplesOf(family: Family): Sample[] {
  const samples = [...blocksOf(family).map(usualOf), ...examplesOf(family).flatMap(variantsOf)]
  return [...new Map(samples.map((sample) => [sample.state, sample])).values()]
}
