import { test, type Context } from "mpt"
import { answers } from "./data/answers.ts"
import { build, contents, moves, put, world } from "./data/containers.ts"
import { before, clicked, dropped, opens } from "./data/windows.ts"

/** The whole data of a block after each of these numbers of ticks. */
async function after(context: Context, pos: string, waits: readonly number[]): Promise<string[]> {
  const seen: string[] = []
  for (const wait of waits) {
    await context.step(wait)
    seen.push(`${context.player.block(pos)} ${(await answers(context, [`data get block ${world(pos)}`]))[0]!.replace(/^.*?-> /, "")}`)
  }
  return seen
}

const GRID = ["2 2 0", "3 2 0", "4 2 0", "5 2 0"]

for (const [name, order] of [["as they lie", [0, 1, 2, 3]], ["the other way", [3, 2, 1, 0]]] as const) {
  test(`hoppers: four above a row of four (${name})`, async (context) => {
    const row = Object.fromEntries(order.map((x) => [`${2 + x} 1 0`, "hopper[facing=west]"]))
    await build(context, { "1 1 0": "chest", ...row, ...Object.fromEntries(order.map((x) => [GRID[x]!, "hopper[facing=down]"])) })
    for (const [x, item] of ["stone", "dirt", "stick", "sand"].entries()) await put(context, GRID[x]!, [item, 3])
    context.check("tick by tick", await moves(context, [...GRID, "2 1 0", "3 1 0", "4 1 0", "5 1 0", "1 1 0"], 50))
  })

  test(`hoppers: two into one (${name})`, async (context) => {
    const blocks = [["2 1 0", "hopper[facing=down]"], ["1 1 0", "hopper[facing=east]"], ["3 1 0", "hopper[facing=west]"], ["2 2 0", "chest"]] as const
    await build(context, Object.fromEntries(order.map((i) => blocks[i]!)))
    await put(context, "2 2 0", ["stone", 3])
    await put(context, "1 1 0", ["dirt", 3])
    await put(context, "3 1 0", ["stick", 3])
    context.check("tick by tick", await moves(context, ["2 2 0", "1 1 0", "3 1 0", "2 1 0"], 50))
  })

  test(`hoppers: around in a ring (${name})`, async (context) => {
    const ring = [["2 1 0", "hopper[facing=east]"], ["3 1 0", "hopper[facing=south]"], ["3 1 1", "hopper[facing=west]"], ["2 1 1", "hopper[facing=north]"]] as const
    await build(context, Object.fromEntries(order.map((i) => ring[i]!)))
    await put(context, "2 1 0", ["stone", 2])
    context.check("tick by tick", await moves(context, ring.map(([pos]) => pos), 60))
  })
}

test("hoppers: a dropper gives one something", async (context) => {
  const { player, check } = context
  await build(context, { "1 1 0": "dropper[facing=east]", "2 1 0": "hopper[facing=down]", "2 0 0": "chest" })
  await put(context, "1 1 0", ["stone", 3])
  await player.command("setblock 2 66 1 redstone_block")
  check("tick by tick", await moves(context, ["1 1 0", "2 1 0", "2 0 0"], 20))
  await put(context, "2 1 0", ["dirt", 2])
  await player.command("setblock 2 66 1 air")
  await player.command("setblock 2 66 1 redstone_block")
  check("while it is busy", await moves(context, ["1 1 0", "2 1 0", "2 0 0"], 24))
})

for (const [name, block, given] of [
  ["a jukebox", "jukebox", ["music_disc_cat"]], ["a bookshelf", "chiseled_bookshelf[facing=west]", ["book", 5]], ["a pot", "decorated_pot", ["stone", 3]],
  ["a shelf", "oak_shelf[facing=west]", ["stone", 3]], ["a brewing stand", "brewing_stand", ["glass_bottle", 3]], ["a barrel", "barrel", ["stone", 3]],
] as const) {
  test(`hoppers: into and out of a block (${name})`, async (context) => {
    await build(context, { "2 1 0": "hopper[facing=down]", "2 2 0": block, "2 3 0": "hopper[facing=down]" })
    await put(context, "2 3 0", given)
    context.check("tick by tick", await moves(context, ["2 3 0", "2 1 0"], 60))
    context.check("the block", await after(context, "2 2 0", [1]))
  })

  test(`hoppers: into a block from its side (${name})`, async (context) => {
    await build(context, { "2 1 0": block, "1 1 0": "hopper[facing=east]" })
    await put(context, "1 1 0", given, ["blaze_powder", 2], ["coal", 2])
    context.check("tick by tick", await moves(context, ["1 1 0"], 60))
    context.check("the block", await after(context, "2 1 0", [1]))
  })
}

test("hoppers: only a part of a thing fits", async (context) => {
  const { player, step, check } = context
  await build(context, { "2 0 0": "chest", "2 1 0": "hopper[facing=down]" })
  await player.command("item fill block 3 64 1 container.* with dirt 64")
  await player.command("item fill block 3 65 1 container.* with dirt 64")
  await put(context, "2 1 0", ["stone", 60])
  await player.command("summon item 3.5 65.8 1.5 {Item:{id:stone,count:20}}")
  check("tick by tick", await moves(context, ["2 1 0"], 12))
  check("left", dropped(player))
  await put(context, "2 1 0", ["stone", 50])
  await step(3)
  check("more room", { inside: await contents(context, ["2 1 0"]), left: dropped(player) })
  check("the hopper", await after(context, "2 1 0", [1, 1, 5, 5]))
  await player.command("kill @e[type=item]")
})

for (const [name, block, first, change] of [
  ["the result is full after the fire", "furnace", "{Items:[{Slot:0b,id:raw_iron,count:3},{Slot:1b,id:coal,count:2},{Slot:2b,id:iron_ingot,count:64}],cooking_time_spent:20,cooking_total_time:200}", ""],
  ["the input goes", "blast_furnace", "{Items:[{Slot:0b,id:raw_iron,count:3},{Slot:1b,id:coal,count:2}]}", "item replace block 3 65 1 container.0 with air"],
  ["another input comes", "blast_furnace", "{Items:[{Slot:0b,id:raw_iron,count:3},{Slot:1b,id:coal,count:2}]}", "item replace block 3 65 1 container.0 with raw_gold 2"],
  ["many lava buckets", "furnace", '{Items:[{Slot:0b,id:raw_iron,count:3},{Slot:1b,id:lava_bucket,count:2,components:{"minecraft:max_stack_size":16}}]}', ""],
  ["a hopper brings a stone as fuel", "furnace", "{Items:[{Slot:0b,id:raw_iron,count:3},{Slot:1b,id:stone,count:2}]}", ""],
  ["something that does not cook", "smoker", "{Items:[{Slot:0b,id:raw_iron,count:3},{Slot:1b,id:coal,count:2}]}", ""],
  ["begun, and a stone as fuel", "furnace", "{Items:[{Slot:0b,id:raw_iron,count:3},{Slot:1b,id:stone,count:2}],cooking_time_spent:90,cooking_total_time:200}", ""],
  ["begun, and something that does not cook", "smoker", "{Items:[{Slot:0b,id:raw_iron,count:3},{Slot:1b,id:coal,count:2}],cooking_time_spent:90,cooking_total_time:200}", ""],
  ["begun, and fuel alone", "furnace", "{Items:[{Slot:1b,id:coal,count:2}],cooking_time_spent:90,cooking_total_time:200}", ""],
  ["begun, and no room without fuel", "furnace", "{Items:[{Slot:0b,id:raw_iron,count:3},{Slot:2b,id:iron_ingot,count:64}],cooking_time_spent:90,cooking_total_time:200}", ""],
  ["begun, and lit with another speed", "smoker", "{Items:[{Slot:0b,id:beef,count:3},{Slot:1b,id:coal,count:2}],cooking_time_spent:90,cooking_total_time:300}", ""],
] as const) {
  test(`furnaces: ${name}`, async (context) => {
    const { player, check } = context
    await build(context, { "2 1 0": `${block}[facing=west]` })
    await player.command(`data merge block 3 65 1 ${first}`)
    check("at first", await after(context, "2 1 0", [1, 1, 1, 10]))
    if (change) await player.command(change)
    check("then", await after(context, "2 1 0", [1, 1, 1, 10]))
  })
}

for (const [name, blocks] of [["from below", { "2 1 0": "dropper[facing=up]", "2 2 0": "furnace[facing=west]" }], ["from its side", { "1 1 0": "dropper[facing=east]", "2 1 0": "furnace[facing=west]" }], ["from above", { "2 2 0": "dropper[facing=down]", "2 1 0": "furnace[facing=west]" }]] as const) {
  test(`furnaces: a dropper gives it things (${name})`, async (context) => {
    const { player, step, check } = context
    await build(context, blocks)
    const [dropper, furnace] = Object.keys(blocks) as [string, string]
    const seen: string[] = []
    for (const item of ["coal", "raw_iron", "bucket", "stone"]) {
      await put(context, dropper, [item, 1])
      await player.command("setblock 2 65 2 stone")
      const [x, y, z] = world(dropper).split(" ").map(Number) as [number, number, number]
      await player.command(`setblock ${x} ${y} ${z + 1} redstone_block`)
      await step(8)
      await player.command(`setblock ${x} ${y} ${z + 1} air`)
      seen.push(`${item}: ${(await contents(context, [dropper, furnace])).join(" | ")}`)
    }
    check("after each", { seen, dropped: dropped(player) })
    await player.command("kill @e[type=item]")
  })
}

test("furnaces: a hopper below takes the result and the bucket", async (context) => {
  const { player, check } = context
  await build(context, { "2 1 0": "hopper[facing=down]", "2 2 0": "furnace[facing=west]" })
  await player.command("setblock 2 65 1 redstone_block")
  await player.command("data merge block 3 66 1 {Items:[{Slot:0b,id:raw_iron,count:3},{Slot:1b,id:bucket,count:1},{Slot:2b,id:iron_ingot,count:3}]}")
  await player.command("setblock 2 65 1 air")
  check("tick by tick", await moves(context, ["2 2 0", "2 1 0"], 45))
})

test("composter: placed full", async (context) => {
  const { player, step, check } = context
  await build(context, { "2 1 0": "composter[level=7]", "4 1 0": "composter[level=8]" })
  await step(25)
  check("after 25 ticks", [player.block("2 1 0"), player.block("4 1 0")])
})

const POWERED = { "2 2 0": "redstone_block" }

test("dispenser: placed beside power", async (context) => {
  const { player, step, check } = context
  await build(context, { ...POWERED, "2 1 0": "dropper[facing=east]" })
  await put(context, "2 1 0", ["stone", 3])
  await step(10)
  check("nothing else changes", { block: player.block("2 1 0"), dropped: dropped(player) })
  await player.command("setblock 3 65 2 stone")
  await step(10)
  check("something beside it changes", { block: player.block("2 1 0"), dropped: dropped(player) })
  await player.command("kill @e[type=item]")
})

const DEEDS: Record<string, { item: string; facing?: string; blocks?: Record<string, string>; look?: string }> = {
  "a box in the air": { item: "red_shulker_box", blocks: { "3 0 0": "air" } },
  "a box upwards": { item: "red_shulker_box", facing: "up", look: "2 2 0" },
  "a box downwards": { item: "red_shulker_box", facing: "down", look: "2 0 0", blocks: { "2 0 0": "air", "2 -1 0": "stone" } },
  "fire for a campfire": { item: "flint_and_steel", blocks: { "3 1 0": "campfire[lit=false]" } },
  "fire for a candle": { item: "flint_and_steel", blocks: { "3 1 0": "candle[candles=2]" } },
  "fire in the air": { item: "flint_and_steel", blocks: { "3 0 0": "air" } },
  "fire on soul sand": { item: "flint_and_steel", blocks: { "3 0 0": "soul_sand" } },
  "wax for an oxidized stair": { item: "honeycomb", blocks: { "3 1 0": "oxidized_cut_copper_stairs[facing=east,half=top]" } },
  "wax for a stone": { item: "honeycomb", blocks: { "3 1 0": "stone" } },
  "a bottle for a waterlogged slab": { item: "glass_bottle", blocks: { "3 1 0": "stone_slab[waterlogged=true]" } },
  "a bottle for nothing": { item: "glass_bottle" },
  "an egg at a wall": { item: "cow_spawn_egg", blocks: { "3 1 0": "stone" } },
  "an egg on a slab": { item: "cow_spawn_egg", blocks: { "3 1 0": "stone_slab" } },
  "a helmet for nobody": { item: "iron_helmet" },
  "glowstone for a stone": { item: "glowstone", blocks: { "3 1 0": "stone" } },
}

for (const [name, { item, facing = "east", blocks = {}, look = "3 1 0" }] of Object.entries(DEEDS)) {
  test(`dispenser: ${name}`, async (context) => {
    const { player, step, check } = context
    await build(context, { "2 1 0": `dispenser[facing=${facing}]`, ...blocks })
    await put(context, "2 1 0", [item, 1])
    await player.command("setblock 2 65 1 redstone_block")
    await step(8)
    check("after it", {
      inside: await answers(context, ["data get block 3 65 1 Items"]),
      front: player.block(look),
      entities: player.entities().filter(({ type }) => type !== "player").map(({ type, equipment }) => `${type} ${equipment.item ?? ""}`.trim()),
      effects: player.saw("effect").map(({ effect, data }) => `${effect} ${data}`),
    })
    await player.command("kill @e[type=!player]")
  })
}

/** What a dispenser puts into the place in front, or takes out of it. */
const BUCKETS: [string, string][] = [
  ["lava_bucket", "air"], ["lava_bucket", "water"], ["lava_bucket", "short_grass"], ["lava_bucket", "stone_slab"], ["lava_bucket", "stone"],
  ["water_bucket", "stone_slab"], ["water_bucket", "stone_slab[waterlogged=true]"], ["water_bucket", "stone_slab[type=double]"], ["water_bucket", "torch"],
  ["water_bucket", "campfire"], ["water_bucket", "cauldron"], ["water_bucket", "lava"], ["water_bucket", "water[level=3]"], ["water_bucket", "stone"],
  ["bucket", "lava"], ["bucket", "water[level=3]"], ["bucket", "stone_slab[waterlogged=true]"], ["bucket", "kelp"], ["bucket", "bubble_column"],
  ["bucket", "water_cauldron[level=3]"], ["glass_bottle", "water[level=3]"], ["glass_bottle", "kelp"],
]

test("dispenser: buckets and bottles", async (context) => {
  const { player, step, check } = context
  await build(context, { "2 1 0": "dispenser[facing=east]" })
  const after: Record<string, unknown> = {}
  for (const [item, block] of BUCKETS) {
    await player.command(`setblock 4 65 1 ${block}`)
    await put(context, "2 1 0", [item, 1])
    const heard = player.saw("sound").length
    await player.command("setblock 2 65 1 redstone_block")
    await step(6)
    after[`${item} at ${block}`] = {
      inside: await contents(context, ["2 1 0"]), front: player.block("3 1 0"), fell: dropped(player),
      sounds: player.saw("sound").slice(heard).map(({ sound, volume, pitch }) => `${sound} ${volume} ${pitch}`),
    }
    await player.command("setblock 2 65 1 air")
    await player.command("fill 4 65 -4 9 65 6 air")
    for (const liquid of ["water", "lava"]) await player.command(`fill -2 65 -4 9 65 6 air replace ${liquid}`)
    await player.command("kill @e[type=item]")
    await step(6)
  }
  check("after each", after)
})

test("dispenser: how soon somebody can take what it throws", async (context) => {
  const { player, step, check } = context
  await build(context, { "2 1 0": "dropper[facing=west]" })
  await player.command("gamemode survival")
  await player.moveTo("1.5 1 0.5", { ground: true })
  await put(context, "2 1 0", ["stone", 1])
  await player.command("setblock 3 66 1 redstone_block")
  const held: string[] = []
  for (let tick = 0; tick < 20; tick++) {
    await step()
    held.push(player.inventory["hotbar.0"] ?? "")
  }
  check("tick by tick", held)
})

test("grindstone: books, stacks and too many things", async (context) => {
  const { player, check } = context
  await before(context, "grindstone[facing=west,face=floor]", {
    "hotbar.0": ["enchanted_book[stored_enchantments={sharpness:3,binding_curse:1}]"], "hotbar.1": ["enchanted_book[stored_enchantments={looting:1,vanishing_curse:1}]"],
    "hotbar.2": ["iron_sword[damage=5]"], "hotbar.3": ["stick[enchantments={sharpness:3}]", 2], "hotbar.4": ["stone", 3], "hotbar.5": ["iron_sword[damage=5,enchantments={binding_curse:1}]"],
  })
  await opens(context)
  check("after each", await clicked(context, player.window()!, [
    ["hotbar.0", 0, "quick_move"], ["hotbar.1", 0, "quick_move"], ["hotbar.2", 0, "quick_move"], [2, 0, "quick_move"], [0, 0, "quick_move"], [1, 0, "quick_move"],
    ["hotbar.3", 0, "quick_move"], [2], [0, 0, "quick_move"], ["hotbar.4"], [0], ["hotbar.4"], ["hotbar.5", 0, "quick_move"], [2, 0, "quick_move"],
  ]))
  check("effects", player.saw("effect").map(({ effect, data }) => `${effect} ${data}`))
})

test("smithing table: things in the wrong slot", async (context) => {
  const { player, check } = context
  await before(context, "smithing_table", {
    "hotbar.0": ["stone", 3], "hotbar.1": ["netherite_ingot", 2], "hotbar.2": ["diamond_sword"], "hotbar.3": ["netherite_upgrade_smithing_template", 2], "hotbar.4": ["diamond_axe"],
  })
  await opens(context)
  check("after each", await clicked(context, player.window()!, [
    ["hotbar.0"], [0], [1], [2], ["hotbar.0"], ["hotbar.0", 0, "quick_move"], ["hotbar.1"], [0], [2], ["hotbar.2", 0, "quick_move"], ["hotbar.3", 0, "quick_move"], ["hotbar.4", 0, "quick_move"],
    [3, 0, "quick_move"], ["hotbar.4", 0, "quick_move"], [3, 1, "swap"], [3, 6, "swap"],
  ]))
  check("effects", player.saw("effect").map(({ effect, data }) => `${effect} ${data}`))
})

test("stonecutter: things that nothing is cut from", async (context) => {
  const { player, step, check } = context
  await before(context, "stonecutter[facing=west]", { "hotbar.0": ["dirt", 3], "hotbar.1": ["stone", 2], "hotbar.2": ["andesite", 2] })
  await opens(context)
  const window = player.window()!
  check("dirt", { ...(await clicked(context, window, [["hotbar.0"], [0]])), values: window.values() })
  await window.press(0)
  await step()
  check("stone for dirt", { ...(await clicked(context, window, [["hotbar.1", 0, "swap"], [0], ["hotbar.0"], ["hotbar.1", 0, "quick_move"]])), values: window.values() })
  await window.press(2)
  await step()
  check("chosen", { items: window.items, values: window.values() })
  check("andesite for stone", { ...(await clicked(context, window, [["hotbar.2"], [0]])), values: window.values() })
})

test("grindstone: two that are the same", async (context) => {
  const { player, check } = context
  await before(context, "grindstone[facing=west,face=floor]", {
    "hotbar.0": ["enchanted_book[stored_enchantments={sharpness:3,binding_curse:1}]"], "hotbar.1": ["enchanted_book[stored_enchantments={sharpness:3,binding_curse:1}]"],
    "hotbar.2": ["enchanted_book[stored_enchantments={sharpness:3}]"], "hotbar.3": ["enchanted_book[stored_enchantments={sharpness:3}]"],
    "hotbar.4": ["stick[enchantments={sharpness:3}]"], "hotbar.5": ["stick[enchantments={sharpness:3}]"], "hotbar.6": ["stick[enchantments={sharpness:3}]"],
    "hotbar.7": ["enchanted_book[max_stack_size=16,stored_enchantments={sharpness:3}]", 2],
  })
  await opens(context)
  check("after each", await clicked(context, player.window()!, [
    ["hotbar.0", 0, "quick_move"], ["hotbar.1", 0, "quick_move"], [0, 0, "throw"], [1, 0, "throw"], ["hotbar.2", 0, "quick_move"], ["hotbar.3", 0, "quick_move"], [0, 0, "throw"], [1, 0, "throw"],
    ["hotbar.4", 0, "quick_move"], ["hotbar.5", 0, "quick_move"], ["hotbar.6", 0, "quick_move"], [2], [0, 1, "throw"], [1, 1, "throw"], ["hotbar.7"], [0, 1], [1],
  ]))
  await player.command("kill @e[type=item]")
})

test("stonecutter: its slot is taken", async (context) => {
  const { player, check } = context
  await before(context, "stonecutter[facing=west]", { "hotbar.0": ["stone", 60], "hotbar.1": ["stone", 9], "hotbar.2": ["andesite", 2], "inventory.0": ["dirt", 2] })
  await opens(context)
  check("after each", await clicked(context, player.window()!, [["hotbar.0", 0, "quick_move"], ["hotbar.1", 0, "quick_move"], ["hotbar.2", 0, "quick_move"], ["inventory.0", 0, "quick_move"]]))
})

const FIRE = "campfire[facing=west]"
const ABOVE = { face: "up", at: "0.5 0.4 0.5" } as const

test("campfire: four pieces pop out one by one", async (context) => {
  const { player, step, check } = context
  await before(context, FIRE, { "hotbar.0": ["beef", 5] })
  for (let i = 0; i < 5; i++) {
    await player.use("2 1 0", ABOVE)
    await step()
  }
  check("in the hand", player.inventory["hotbar.0"])
  await step(585)
  check("tick by tick", await moves(context, ["2 1 0"], 25))
  check("at last", await after(context, "2 1 0", [1]))
  await player.command("kill @e[type=item]")
})

test("campfire: without fire", async (context) => {
  const { player, check } = context
  await before(context, FIRE, { "hotbar.0": ["beef", 2] })
  await player.use("2 1 0", ABOVE)
  check("lit", await after(context, "2 1 0", [1, 1, 30]))
  await player.command("setblock 3 65 1 campfire[facing=west,lit=false]")
  check("not lit", await after(context, "2 1 0", [1, 1, 5, 5, 5, 5]))
  await player.command("setblock 3 65 1 campfire[facing=west,lit=true]")
  check("lit again", await after(context, "2 1 0", [1, 1]))
})

test("campfire: data that names no time", async (context) => {
  const { player, step, check } = context
  await before(context, "stone")
  await player.command('setblock 3 65 1 campfire{Items:[{Slot:0b,id:beef,count:1},{Slot:2b,id:stone,count:1}]}')
  await step(2)
  check("after it", { block: await after(context, "2 1 0", [1]), dropped: dropped(player) })
  await player.command("kill @e[type=item]")
})

test("stonecutter: another stone while one is chosen", async (context) => {
  const { player, step, check } = context
  await before(context, "stonecutter[facing=west]", { "hotbar.0": ["stone", 3], "hotbar.1": ["andesite", 2] })
  await opens(context)
  const window = player.window()!
  await window.click("hotbar.0", { input: "quick_move" })
  await window.press(1)
  await step()
  check("chosen", { items: window.items, values: window.values() })
  check("andesite for it", { ...(await clicked(context, window, [["hotbar.1"], [0]])), values: window.values() })
})

test("summon: items with their data", async (context) => {
  const { player, step, check } = context
  await build(context, {})
  check("answers", await answers(context, [
    "summon item 3.5 65 1.5 {Item:{id:stone,count:3}}", 'summon item 5.5 65 1.5 {Item:{id:"minecraft:stick",components:{"minecraft:custom_name":"Rod"}},PickupDelay:1000s}',
    "summon item 7.5 66 1.5 {Item:{id:dirt},Motion:[0.0d,0.3d,0.2d],Age:5990s}", "summon item 9.5 65 1.5 {Item:{id:stone,count:200}}",
  ]))
  check("at once", dropped(player))
  await step(12)
  check("later", dropped(player))
  await player.command("kill @e[type=item]")
})

test("hoppers: things on the ground", async (context) => {
  const { player, step, check } = context
  await build(context, {
    "2 1 0": "hopper[facing=down]", "5 1 0": "hopper[facing=down]", "5 2 0": "smooth_stone_slab[type=bottom]", "5 1 3": "hopper[facing=down]",
    ...Object.fromEntries(["5 2 3", "5 3 3", "4 2 3", "6 2 3", "5 2 2", "5 2 4"].map((pos) => [pos, "stone"])), "8 1 0": "hopper[facing=down]", "8 1 1": "hopper[facing=down]",
  })
  const drop = (pos: string, item: string, count: number) => player.command(`summon item ${pos} {Item:{id:${item},count:${count}},Motion:[0d,0d,0d],PickupDelay:1000s}`)
  await drop("3.5 66 1.5", "stone", 20)
  await drop("3.5 66 1.5", "dirt", 5)
  await drop("6.5 66.5 1.5", "stick", 5)
  await drop("6.5 66.1 4.5", "stick", 5)
  await drop("9.5 66.5 2", "sand", 9)
  check("tick by tick", await moves(context, ["2 1 0"], 20))
  await step(20)
  check("under a slab, in a stone", await contents(context, ["5 1 0", "5 1 3"]))
  check("between two", await contents(context, ["8 1 0", "8 1 1"]))
  check("still there", dropped(player))
  await player.command("kill @e[type=item]")
})

test("hoppers: things that reach over the edge", async (context) => {
  const tops = ["air", "stone", "glass", "smooth_stone_slab[type=bottom]", "oak_leaves"]
  const places = tops.map((_, i) => `${i * 3 - 7} 1 4`)
  await build(context, Object.fromEntries(places.flatMap((pos, i) => [[pos, "hopper[facing=down]"], [pos.replace(" 1 ", " 2 "), tops[i]!], [pos.replace(/4$/, "3"), "dirt_path"]])))
  for (const pos of places) await context.player.command(`summon item ${Number(pos.split(" ")[0]) + 1.5} 65.9375 4.95 {Item:{id:stick},Motion:[0d,0d,0d],PickupDelay:1000s}`)
  await context.step(10)
  const held = await contents(context, places)
  context.check("taken", Object.fromEntries(tops.map((top, i) => [top, held[i]!])))
  await context.player.command("kill @e[type=item]")
})
