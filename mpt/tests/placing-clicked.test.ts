import { type BlockKind, test } from "mpt"
import { clickCells, itemFor, tableOf } from "./every-block/by-hand.ts"
import { at, type Blocks, plus, type Pos, type Side, SIDES } from "./every-block/cells.ts"
import { blocksOf, type Family, FAMILY_NAMES, usualOf } from "./every-block/families.ts"
import { placeable, PLACED_FAMILIES, SLOWLY } from "./every-block/placing.ts"
import { surroundingsOf } from "./every-block/support.ts"

const ON_TOP = { face: "up", at: "0.4 1 0.4" } as const
const AT_NORTH = { face: "north", at: "0.4 0.25 0" } as const

/** Blocks with a screen, or to which something happens in time. They are apart, so that a server without that can show the rest. */
const DOES_MORE =
  /^(crafting_table|cartography_table|smithing_table|grindstone|loom|stonecutter|composter|respawn_anchor|dried_ghast|sniffer_egg|(wet_)?sponge|magma_block|(brittle_|frosted_)?ice|(deepslate_)?redstone_ore|nether_portal|(tall_)?seagrass|kelp(_plant)?|lily_pad|big_dripleaf(_stem)?|scaffolding|pointed_dripstone|icicle|sulfur_spike|cactus)$|_pressure_plate$/

/** A dragon egg jumps to a random place, void air never reaches a client, and the others look for players or listen. */
const RESTLESS = /^(dragon_egg|void_air)$|sculk_(sensor|shrieker)$|^(vault|trial_spawner)$/

function groupsOf(families: readonly Family[], canBeUsed: (kinds: BlockKind[]) => BlockKind[]): [name: string, kinds: BlockKind[]][] {
  const all = families.flatMap((family) => canBeUsed(blocksOf(family)).filter(({ name }) => !RESTLESS.test(name)).map((kind) => ({ family, kind })))
  const groups = Map.groupBy(all, ({ family, kind }) => (DOES_MORE.test(kind.name) ? `${family} that do more` : family))
  return [...groups].map(([name, members]) => [name, members.map(({ kind }) => kind)])
}

for (const [group, kinds] of groupsOf(PLACED_FAMILIES, placeable)) {
  test(`block: clicked with the same block (${group})`, SLOWLY, async (context) => {
    const entries = kinds.flatMap((kind) => [
      { kind, name: "top", where: ON_TOP, open: "up" as const },
      { kind, name: "side", where: AT_NORTH, open: "north" as const },
    ])
    const texts = await clickCells(context, entries, {
      blocks: ({ kind, open }, pos) => surrounded(kind, pos, open),
      room: 4,
      hasControl: true,
      hold: ({ kind }) => itemFor(kind)!,
      click: ({ where }, pos) => [pos, where],
      self: ({ kind }) => kind.name,
    })
    context.check("becomes", tableOf(entries.map(({ kind, name }) => `${kind.name}:${name}`), texts))
  })
}

for (const [group, kinds] of groupsOf(FAMILY_NAMES, (all) => all)) {
  test(`block: clicked with a stone (${group})`, SLOWLY, async (context) => {
    const texts = await clickCells(context, kinds, {
      blocks: (kind, pos) => surrounded(kind, pos, "north"),
      room: 4,
      hasControl: true,
      hold: () => "stone",
      click: (_, pos) => [pos, AT_NORTH],
      self: ({ name }) => name,
    })
    context.check("becomes", tableOf(kinds.map(({ name }) => name), texts))
  })
}

function surrounded(kind: BlockKind, pos: Pos, open: Side): Blocks {
  const sample = usualOf(kind)
  const around = Object.entries(surroundingsOf(sample, "stone")).filter(([side, state]) => side !== open || state !== "stone")
  return { [at(pos)]: sample.state, ...Object.fromEntries(around.map(([side, state]) => [at(plus(pos, SIDES[side as Side])), state])) }
}
