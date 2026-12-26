import { test, type Context, type Player, type Window } from "mpt"
import { answers } from "./data/answers.ts"
import { build, contents, moves, put, world, type Stack } from "./data/containers.ts"
import { AT, POS, WEST, before, clicked, dropped, fill, opens, seen } from "./data/windows.ts"

const COLUMN = { "2 3 0": "chest", "2 2 0": "hopper[facing=down]", "2 1 0": "chest" }
const FROM_TOP = ["2 3 0", "2 2 0", "2 1 0"]

test("hopper: from a chest into a chest", async (context) => {
  await build(context, COLUMN)
  await put(context, "2 3 0", ["stone", 4], ["dirt", 2])
  context.check("tick by tick", await moves(context, FROM_TOP, 70))
})

for (const [name, facing, places] of [["to the west", "west", ["5 1 0", "4 1 0", "3 1 0", "2 1 0"]], ["to the east", "east", ["2 1 0", "3 1 0", "4 1 0", "5 1 0"]]] as const) {
  test(`hopper: three in a row (${name})`, async (context) => {
    await build(context, { ...Object.fromEntries(places.slice(0, 3).map((pos) => [pos, `hopper[facing=${facing}]`])), [places[3]]: "chest" })
    await put(context, places[0], ["stone", 3])
    context.check("tick by tick", await moves(context, places, 60))
  })
}

test("hopper: what fits and what does not", async (context) => {
  await build(context, { ...COLUMN, "2 1 0": "barrel" })
  await context.player.command(`item fill block ${AT} container.* with stone 64`)
  await context.player.command(`item replace block ${AT} container.7 with stick 62`)
  await put(context, "2 3 0", ["stone", 5], ["stick", 4], ["iron_sword"])
  await put(context, "2 2 0", ["dirt"], ["stone", 63])
  context.check("above and in it", await moves(context, ["2 3 0", "2 2 0"], 90))
  context.check("below", (await contents(context, ["2 1 0"]))[0]!.split(", ")[7])
})

test("hopper: things that lie there", async (context) => {
  const { player, step, check } = context
  await build(context, {
    "2 1 0": "hopper[facing=down]", "5 1 0": "hopper[facing=down]", "5 2 0": "smooth_stone_slab[type=bottom]", "5 1 3": "hopper[facing=down]", "5 2 3": "stone",
    "5 1 5": "hopper[facing=down]", "5 2 5": "bee_nest",
  })
  const drop = (pos: string, item: string, count: number) => player.command(`summon item ${pos} {Item:{id:${item},count:${count}},Motion:[0d,0d,0d],PickupDelay:1000s}`)
  await drop("3.5 66 1.5", "stone", 20)
  await drop("3.5 66 1.5", "dirt", 5)
  await drop("6.5 66.5 1.5", "stick", 5)
  await drop("6.5 66.1 4.5", "stick", 5)
  await drop("6.5 66.1 6.5", "stick", 5)
  check("tick by tick", await moves(context, ["2 1 0"], 20))
  await step(20)
  check("under a slab, a stone, a nest", await contents(context, ["5 1 0", "5 1 3", "5 1 5"]))
  check("still there", dropped(player))
  await player.command("kill @e[type=item]")
})

test("comparator: a hopper tells both halves of a double chest", async (context) => {
  const { player, step, check } = context
  await build(context, {
    [POS]: "chest[facing=west,type=left]", "2 1 -1": "chest[facing=west,type=right]", "3 1 0": "comparator[facing=west]", "3 1 -1": "comparator[facing=west]",
  })
  await player.command(`item fill block ${AT} container.* with stone 64`)
  await player.command("setblock 3 66 1 hopper{Items:[{Slot:0b,id:dirt,count:1}]}")
  await step(10)
  const both = await answers(context, ["data get block 4 65 1 OutputSignal", "data get block 4 65 0 OutputSignal"])
  check("beside the first and the second", both.map((text) => /-?\d+/.exec(text.replace(/^.* -> /, ""))?.[0] ?? text))
})

test("hopper: stops with power", async (context) => {
  const { player, check } = context
  await build(context, COLUMN)
  await put(context, "2 3 0", ["stone", 20])
  check("before", await moves(context, FROM_TOP, 12))
  await player.command("setblock 4 66 1 redstone_block")
  check("with power", await moves(context, FROM_TOP, 12))
  check("the block", player.block("2 2 0"))
  await player.command("setblock 4 66 1 air")
  check("again", await moves(context, FROM_TOP, 12))
})

test("hopper: a minecart between two", async (context) => {
  const { player, step, check } = context
  await build(context, { "2 1 0": "hopper[facing=down]", "2 2 0": "rail", "2 3 0": "hopper[facing=down]", "3 1 0": "stone" })
  await player.command("summon chest_minecart 3.5 66.0625 1.5 {Items:[{Slot:3b,id:dirt,count:2}]}")
  await step()
  await put(context, "2 3 0", ["stone", 3])
  check("above and below", await moves(context, ["2 3 0", "2 1 0"], 60))
  await player.command("kill @e[type=chest_minecart]")
})

for (const [name, block, items, below] of [
  ["shulker box", "shulker_box", [["red_shulker_box"], ["stone", 2]], true], ["jukebox", "jukebox", [["music_disc_cat"], ["music_disc_11"], ["stone"]], false],
  ["brewing stand", "brewing_stand", [["potion[potion_contents={potion:water}]"], ["nether_wart", 2], ["blaze_powder", 2]], true], ["double chest", "chest[facing=west,type=left]", [["stone", 2]], false],
  ["lectern", "lectern", [["written_book"]], false], ["cauldron", "cauldron", [["stone"]], false],
] as const) {
  test(`hopper: into other blocks (${name})`, async (context) => {
    const { step, check } = context
    await build(context, { "2 2 0": block, "2 3 0": "hopper[facing=down]", ...(below && { "2 1 0": "hopper[facing=down]" }), ...(name === "double chest" && { "2 2 -1": "chest[facing=west,type=right]" }) })
    await put(context, "2 3 0", ...items)
    check("in the hopper above", await moves(context, ["2 3 0"], 40))
    await step(5)
    check("the block", await answers(context, [`data get block ${world("2 2 0")}`]))
    if (below) check("in the hopper below", await contents(context, ["2 1 0"]))
  })
}

test("hopper: a composter between two", async (context) => {
  const { player, step, check } = context
  await build(context, { "2 1 0": "hopper[facing=down]", "2 2 0": "composter", "2 3 0": "hopper[facing=down]" })
  await put(context, "2 3 0", ["stone"], ["pumpkin_pie", 9])
  const levels: string[] = []
  for (let time = 0; time < 12; time++) {
    await step(8)
    levels.push(player.block("2 2 0"))
  }
  check("every 8 ticks", levels)
  check("above and below", await contents(context, ["2 3 0", "2 1 0"]))
})

/** How much of each item lies around: whether two stacks have merged is chance. */
function fallen(player: Player): string[] {
  const all = new Map<string, number>()
  for (const stack of dropped(player)) {
    const [, item, count] = /^(.*) (\d+)$/.exec(stack)!
    all.set(item!, (all.get(item!) ?? 0) + Number(count))
  }
  return [...all].map(([item, count]) => `${item} ${count}`).sort()
}

const DROPPER = "dropper[facing=east]"
const POWER = "3 66 1"

/** Power from above for `ticks`, and long enough after it for anything to happen. */
async function pulse({ player, step }: Context, ticks = 2): Promise<void> {
  await player.command(`setblock ${POWER} redstone_block`)
  await step(ticks)
  await player.command(`setblock ${POWER} air`)
  await step(8)
}

test("dropper: into a chest, a full one, and out", async (context) => {
  const { player, step, check } = context
  await build(context, { [POS]: DROPPER, "3 1 0": "chest" })
  await fill(player, { "container.4": ["stone", 3] })
  await step()
  await pulse(context)
  check("into the chest", await contents(context, [POS, "3 1 0"]))
  await player.command("item fill block 4 65 1 container.* with dirt 64")
  await pulse(context)
  check("a full chest", await contents(context, [POS]))
  await player.command("setblock 4 65 1 air")
  await pulse(context)
  check("no chest", { inside: await contents(context, [POS]), dropped: fallen(player) })
  await pulse(context, 30)
  check("long power", { inside: await contents(context, [POS]), dropped: fallen(player) })
  await pulse(context)
  check("empty", await contents(context, [POS]))
  check("effects", player.saw("effect").map(({ tick, effect, data }) => `${tick} ${effect} ${data}`))
})

test("dropper: power beside the block above it", async (context) => {
  const { player, step, check } = context
  await build(context, { [POS]: DROPPER })
  await fill(player, { "container.4": ["stone", 3] })
  await step()
  await player.command("setblock 3 67 1 redstone_block")
  await step(8)
  check("nothing changes beside the dropper", fallen(player))
  await player.command("setblock 3 65 2 stone")
  await step(8)
  check("a block is placed beside it", fallen(player))
  await player.command("setblock 3 65 2 air")
  await step(8)
  check("and goes again", fallen(player))
  await player.command("kill @e[type=item]")
})

const DISPENSED: Record<string, { item: Stack; front?: Record<string, string>; again?: Record<string, string> }> = {
  "stone": { item: ["stone", 2] },
  "arrow": { item: ["arrow", 2] },
  "snowball": { item: ["snowball", 2] },
  "water": { item: ["water_bucket"], again: {} },
  "bucket": { item: ["bucket", 3], front: { "3 1 0": "water" } },
  "bucket for nothing": { item: ["bucket", 2] },
  "flint": { item: ["flint_and_steel"], again: { "3 1 0": "stone" } },
  "tnt": { item: ["tnt", 2] },
  "spawn egg": { item: ["cow_spawn_egg", 2] },
  "shulker box": { item: ["red_shulker_box[container=[{slot:0,item:{id:stone,count:2}}]]"] },
  "shulker box at a wall": { item: ["red_shulker_box"], front: { "3 1 0": "stone" } },
  "bone meal": { item: ["bone_meal", 3], front: { "3 0 0": "farmland", "3 1 0": "wheat" }, again: { "3 1 0": "stone" } },
  "glass bottle": { item: ["glass_bottle", 3], front: { "3 1 0": "water" } },
  "boat on stone": { item: ["oak_boat"] },
  "boat on water": { item: ["oak_boat"], front: { "3 1 0": "water" } },
  "minecart": { item: ["minecart"], front: { "3 1 0": "rail" } },
  "honeycomb": { item: ["honeycomb", 2], front: { "3 1 0": "copper_block" } },
  "water bottle": { item: ["potion[potion_contents={potion:water}]"], front: { "3 1 0": "dirt" } },
  "glowstone": { item: ["glowstone", 5], front: { "3 1 0": "respawn_anchor[charges=3]" }, again: {} },
  "armor stand": { item: ["armor_stand"] },
  "chest": { item: ["chest", 2] },
}

for (const [name, { item, front = {}, again }] of Object.entries(DISPENSED)) {
  test(`dispenser: ${name}`, async (context) => {
    const { player, step, check } = context
    await build(context, { [POS]: "dispenser[facing=east]", ...front })
    await fill(player, { "container.4": item })
    await step()
    const look = async () => ({
      inside: await answers(context, [`data get block ${AT} Items`]),
      front: player.block("3 1 0").replace(/^wheat\[age=[1-7]\]/, "wheat, grown"),
      entities: player.entities().filter(({ type }) => type !== "player" && type !== "snowball").map(({ type, equipment }) => `${type} ${equipment.item ?? ""}`.trim()).sort(),
    })
    await pulse(context)
    check("once", await look())
    if (again) {
      await player.command("kill @e[type=!player]")
      for (const [pos, block] of Object.entries(again)) await player.command(`setblock ${world(pos)} ${block}`)
      await step()
      await pulse(context)
      check("again", await look())
    }
    check("effects", player.saw("effect").filter(({ effect }) => /dispenser|smoke/.test(effect)).map(({ tick, effect, data }) => `${tick} ${effect} ${data}`))
    check("shot", player.saw("entity").filter((probe) => probe.change === "appear" && probe.type === "snowball").length)
    await player.command("kill @e[type=!player]")
  })
}

test("dispenser: a helmet for a player", async (context) => {
  const { player, step, check } = context
  await build(context, { [POS]: "dispenser[facing=east]" })
  await player.command("gamemode survival")
  for (const pos of ["-2.5 1 3.5", "3.5 1 3.5", "3.5 1 0.5"]) {
    await player.moveTo(pos, { ground: true })
    await step()
  }
  await fill(player, { "container.4": ["iron_helmet"] })
  await step()
  await pulse(context)
  check("the first", { player: player.inventory, inside: await contents(context, [POS]) })
  await fill(player, { "container.4": ["golden_helmet"] })
  await step()
  await pulse(context)
  check("the second", { player: player.inventory, inside: await contents(context, [POS]), dropped: fallen(player) })
})

const CRAFTER = "crafter[orientation=east_up]"

test("crafter: with power", async (context) => {
  const { player, step, check } = context
  await build(context, { [POS]: CRAFTER })
  await fill(player, { "container.4": ["oak_log"] })
  await step()
  await player.command(`setblock ${POWER} redstone_block`)
  const states: string[] = []
  for (let tick = 0; tick < 14; tick++) {
    await step()
    states.push(`${player.block(POS)} ${fallen(player)}`)
  }
  check("tick by tick", states)
  await player.command(`setblock ${POWER} air`)
  await step(2)
  await pulse(context)
  check("with nothing in it", { block: player.block(POS), dropped: fallen(player) })
  check("effects", player.saw("effect").map(({ tick, effect, data }) => `${tick} ${effect} ${data}`))
})

test("crafter: into a chest, with bottles", async (context) => {
  const { player, step, check } = context
  await build(context, { [POS]: CRAFTER, "3 1 0": "chest" })
  await fill(player, Object.fromEntries([0, 1, 3, 4].map((slot) => [`container.${slot}`, ["honey_bottle", 2] as const])))
  await step()
  await pulse(context)
  check("into the chest", await contents(context, [POS, "3 1 0"]))
  await player.command("item fill block 4 65 1 container.* with dirt 64")
  await step()
  await pulse(context)
  check("a full chest", { inside: await contents(context, [POS]), dropped: fallen(player) })
})

test("crafter: its window", async (context) => {
  const { player, step, check } = context
  await before(context, CRAFTER, { "hotbar.0": ["oak_planks", 20], "hotbar.1": ["dirt", 3] }, { "3 1 0": "comparator[facing=west]" })
  await opens(context)
  const window: Window = player.window()!
  const after: Record<string, unknown> = {}
  const look = async (name: string): Promise<void> => {
    await step(3)
    after[name] = JSON.stringify({ ...seen(player, window), values: window.values().join(" "), signal: await answers(context, ["data get block 4 65 1 OutputSignal"]) })
  }
  await window.shut(0)
  await window.shut(1)
  await look("two slots closed")
  await window.shut(1, false)
  await look("one opened again")
  Object.assign(after, await clicked(context, window, [["hotbar.1"], [0], [1]]))
  await window.shut(1)
  await look("closing one with something in it")
  Object.assign(after, await clicked(context, window, [[1], ["hotbar.1"], ["hotbar.0", 0, "quick_move"], [45], [45, 0, "quick_move"], [4, 0, "quick_move"]]))
  await player.command(`setblock ${POWER} redstone_block`)
  await look("with power")
  await player.command(`setblock ${POWER} air`)
  await player.command(`item replace block ${AT} container.0 with stick`)
  await look("a command fills the closed slot")
  check("after each", after)
})

test("crafter: a hopper fills it", async (context) => {
  const { player, check } = context
  await build(context, { [POS]: CRAFTER, "2 2 0": "hopper[facing=down]" })
  await player.command(`data merge block ${AT} {disabled_slots:[I;1,2,3,4,5,6]}`)
  await put(context, "2 2 0", ["oak_planks", 8])
  check("tick by tick", await moves(context, [POS], 80))
})

test("composter: a player fills and empties it", async (context) => {
  const { player, step, check } = context
  await before(context, "composter", { "weapon.mainhand": ["pumpkin_pie", 9] })
  const levels: string[] = []
  const use = async (name: string): Promise<void> => {
    await player.use(POS, WEST)
    await step()
    levels.push(`${name}: ${player.block(POS)}, ${player.inventory["hotbar.0"]}`)
  }
  for (let time = 1; time <= 8; time++) await use(`pie ${time}`)
  await step(20)
  levels.push(player.block(POS))
  await fill(player, { "weapon.mainhand": ["stone"] })
  await step()
  await use("a stone")
  check("after each", levels)
  check("dropped", fallen(player))
})
