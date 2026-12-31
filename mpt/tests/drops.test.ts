import { type BlockKind, type Context, test, withProperties } from "mpt"
import { itemFor, tableOf } from "./every-block/by-hand.ts"
import { at, type Blocks, fill, leftAt, plus, type Pos, type Side, SIDES } from "./every-block/cells.ts"
import { blocksOf, FAMILY_NAMES, type Sample, usualOf } from "./every-block/families.ts"
import { placesAround, solidFor, surroundingsOf } from "./every-block/support.ts"

const SLOWLY = { timeout: 120_000 }

/** With 14 the corners are 29 blocks from the player, who sees items up to 32 away. */
const ROW = 14
const GAP = 3
const FROM = -20
const TO = FROM + ROW * GAP - 1

/** The player stands in this column, on a stone, so the first two layers have no cell there. */
const PLAYER_CELL: Pos = [-1, 1, -1]

interface Cell {
  kind: BlockKind
  sample: Sample
  pos: Pos
}

function layOut(samples: readonly { kind: BlockKind; sample: Sample }[]): Cell[] {
  let next = 0
  const free = (): Pos => {
    for (;;) {
      const index = next++
      const layer = Math.floor(index / ROW ** 2)
      const pos: Pos = [FROM + 1 + (index % ROW) * GAP, 1 + layer * GAP, FROM + 1 + (Math.floor(index / ROW) % ROW) * GAP]
      if (layer > 1 || pos[0] !== PLAYER_CELL[0] || pos[2] !== PLAYER_CELL[2]) return pos
    }
  }
  return samples.map((one) => ({ ...one, pos: free() }))
}

function blocksIn(cells: readonly Cell[], solid: string): Blocks {
  const blocks: Blocks = { [at(PLAYER_CELL)]: "stone" }
  for (const { sample, pos } of cells) {
    blocks[at(pos)] = sample.state
    for (const [side, state] of Object.entries(surroundingsOf(sample, solid))) blocks[at(plus(pos, SIDES[side as Side]))] = state
  }
  return blocks
}

/** What fell out of each cell: `itself`, `stick 2` or `nothing`, or `stays` for a block that is still there. An item appears near the middle of its block, or of the other half. */
function dropsOf({ player }: Pick<Context, "player">, cells: readonly Cell[]): string[] {
  const probes = player.saw("entity")
  const places = new Map(probes.flatMap((probe) => (probe.change === "appear" && probe.type === "item" ? [[probe.entity, probe.pos] as const] : [])))
  const found = new Map<Cell, Map<string, number>>(cells.map((cell) => [cell, new Map()]))
  const byColumn = Map.groupBy(cells, ({ pos: [x, , z] }) => `${x} ${z}`)
  const nearest = (value: number) => FROM + 1 + Math.round((value - 0.5 - FROM - 1) / GAP) * GAP
  for (const probe of probes) {
    if (probe.change !== "equip" || probe.slot !== "item" || !probe.item) continue
    const place = places.get(probe.entity)
    if (!place) continue
    // Two stacks may become one later, which is not another drop.
    places.delete(probe.entity)
    const [x, y, z] = place
    const cell = byColumn.get(`${nearest(x)} ${nearest(z)}`)?.find(({ pos }) => Math.abs(pos[1] + 0.5 - y) < GAP / 2 + 0.2)
    if (!cell) throw new Error(`${probe.item} at ${x} ${y} ${z} belongs to no block`)
    const items = found.get(cell)!
    items.set(probe.item, (items.get(probe.item) ?? 0) + (probe.count ?? 1))
  }
  return cells.map((cell) => {
    if (player.block(at(cell.pos)) === cell.sample.state) return "stays"
    const items = [...found.get(cell)!].map(([item, count]) => `${item === itemFor(cell.kind) ? "itself" : item}${count > 1 ? ` ${count}` : ""}`)
    return items.sort().join(", ") || "nothing"
  })
}

/** Slot 0 stays empty, for the bare hand. */
const TOOLS = ["hand", "diamond_pickaxe[unbreakable={}]", "diamond_pickaxe[unbreakable={},enchantments={silk_touch:1}]"]
const TOOL_NAMES = ["by hand", "with a pickaxe", "with silk touch"]

const AT_ONCE = 100

/** Breaks each block from one place, and at once: a survival player with a long arm and a lot of speed. */
async function breakAll({ player, step }: Pick<Context, "player" | "step">, groups: readonly (readonly Cell[])[]): Promise<void> {
  for (const [slot, tool] of TOOLS.entries()) if (slot > 0 && slot < groups.length) await player.give(tool, 1, { slot: `hotbar.${slot}` })
  await player.command("gamerule block_drops true")
  await player.command("gamemode survival")
  await player.command(`attribute ${player.name} block_break_speed base set 1024`)
  await player.command(`attribute ${player.name} block_interaction_range base set 64`)
  // Without it a bare hand still needs several ticks for ores, deepslate and copper.
  await player.command("effect give @s haste infinite 255 true")
  await step()
  for (const [slot, cells] of groups.entries()) {
    await player.select(slot)
    for (let first = 0; first < cells.length; first += AT_ONCE) {
      for (const { pos } of cells.slice(first, first + AT_ONCE)) await player.break(at(pos))
      await step()
      await player.command("kill @e[type=item]")
    }
  }
  await player.command("effect clear @s haste")
  await player.command(`attribute ${player.name} block_break_speed base reset`)
  await player.command(`attribute ${player.name} block_interaction_range base reset`)
  await step()
}

/** They hear the others break, or look for players. */
const RESTLESS = /^(cave_|void_)?air$|sculk_(sensor|shrieker)$|^(vault|trial_spawner|dragon_egg)$/

const calmOf = (kinds: readonly BlockKind[]): BlockKind[] => kinds.filter(({ name }) => !RESTLESS.test(name))

/** What drops here is random, and one run shows only one of the results. Nothing tests these yet. */
const RANDOM =
  /^((attached_)?(melon|pumpkin)_stem|chorus_plant|dead_bush|(short|tall)_grass|(large_)?fern)\b|^(wheat|carrots|potatoes)\[age=7\]|^(beetroots|nether_wart)\[age=3\]|^sweet_berry_bush\[age=[23]\]/
const RANDOM_WITHOUT_SILK_TOUCH =
  /^(\w+_leaves|(deepslate_)?(copper|lapis|redstone)_ore|nether_gold_ore|gilded_blackstone|gravel|glowstone|sea_lantern|melon|creaking_heart|(red|brown)_mushroom_block|(twisting|weeping)_vines(_plant)?)\b/

const isRandom = ({ label }: Sample, hasSilkTouch = false): boolean => RANDOM.test(label) || (!hasSilkTouch && RANDOM_WITHOUT_SILK_TOUCH.test(label))

for (const family of FAMILY_NAMES) {
  test(`drops: broken in survival (${family})`, SLOWLY, async (context) => {
    const samples = calmOf(blocksOf(family)).map((kind) => ({ kind, sample: usualOf(kind) }))
    const entries = TOOL_NAMES.flatMap((tool) => samples.filter(({ sample }) => !isRandom(sample, tool === "with silk touch")).map((one) => ({ ...one, tool })))
    const cells = layOut(entries)
    await context.scene.place(blocksIn(cells, solidFor(samples.map(({ kind }) => kind))))
    await breakAll(context, TOOL_NAMES.map((name) => cells.filter((_, index) => entries[index]!.tool === name)))
    const drops = dropsOf(context, cells)
    for (const name of TOOL_NAMES) {
      const ofTool = entries.flatMap(({ sample, tool }, index) => (tool === name ? [[sample.label, drops[index]!] as const] : []))
      context.check(name, Object.fromEntries(ofTool))
    }
  })
}

/** Nothing drops by one of the 16 or 26 ages of a plant that grows upwards. */
const MOST_VALUES = 9

/** What a table asks about a block. */
const ASKED = ["type", "half", "part", "age", "layers", "candles", "pickles", "eggs", "flower_amount", "segment_amount", "berries", "level", "honey_level"]

const endsOf = (values: readonly string[]): readonly string[] => (values.length > MOST_VALUES ? [values[0]!, values.at(-1)!] : values)

const statesOf = (kind: BlockKind): Sample[] =>
  ASKED.filter((name) => kind.properties.has(name) && !/_stairs$|trapdoor$|_wall_|piston/.test(kind.name)).flatMap((name) =>
    endsOf(kind.properties.get(name)!).map((value) => ({ label: `${kind.name}[${name}=${value}]`, state: withProperties(usualOf(kind).state, { [name]: value }) })),
  )

for (const family of FAMILY_NAMES) {
  const samples = calmOf(blocksOf(family)).flatMap((kind) => statesOf(kind).filter((sample) => !isRandom(sample)).map((sample) => ({ kind, sample })))
  if (!samples.length) continue
  test(`drops: broken in other states (${family})`, SLOWLY, async (context) => {
    const cells = layOut(samples)
    await context.scene.place(blocksIn(cells, "stone"))
    await breakAll(context, [cells])
    context.check("by hand", tableOf(cells.map(({ sample }) => sample.label), dropsOf(context, cells)))
  })
}

const WATCHED = 6

for (const family of FAMILY_NAMES) {
  test(`drops: support removed on all sides (${family})`, SLOWLY, async (context) => {
    const { scene, player, step, check } = context
    const samples = calmOf(blocksOf(family)).map((kind) => ({ kind, sample: usualOf(kind) })).filter(({ sample }) => !isRandom(sample))
    const cells = layOut(samples)
    const solid = solidFor(samples.map(({ kind }) => kind))
    await scene.place(blocksIn(cells, solid))
    await player.command("gamerule block_drops true")
    const top = (cells.at(-1)?.pos[1] ?? 0) + 1
    for (const support of new Set(cells.flatMap(({ sample }) => Object.values(surroundingsOf(sample, solid))))) await fill(player, [FROM, 0, FROM], [TO, top, TO], "air", support)
    await step(WATCHED)
    check("left of the supports", leftAt(player, cells.flatMap(({ sample, pos }) => placesAround(pos, surroundingsOf(sample, solid)))))
    check("drops", tableOf(cells.map(({ sample }) => sample.label), dropsOf(context, cells)))
  })
}

for (const block of ["redstone_wire", "repeater", "comparator", "lever[face=floor]"]) {
  test(`drops: what stands on a block that somebody breaks (${block.replace(/\[.*/, "")})`, async ({ scene, player, step, check }) => {
    await scene.place({ "0 0 0": "stone", "2 0 0": "stone", "2 1 0": block })
    await player.command("gamerule block_drops true")
    await step(1)
    await player.break("2 0 0", "start")
    await step(1)
    check("the items", player.entities("item").map(({ equipment }) => equipment.item))
    check("the place", player.block("2 1 0"))
  })
}
