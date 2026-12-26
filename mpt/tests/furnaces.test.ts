import { test, type Context } from "mpt"
import { answers } from "./data/answers.ts"
import { AT, POS, before, clicked, dropped, fill, opens, seen, type Items } from "./data/windows.ts"

const FURNACE = "furnace[facing=west]"
const INPUT = "container.0"
const FUEL = "container.1"

const data = (context: Context, at = AT) => answers(context, [`data get block ${at}`])
const experience = async (context: Context) => (await answers(context, ["experience query @s points"]))[0]!

/** The numbers of the window and the block at some ticks after now. */
async function burns(context: Context, ticks: readonly number[]): Promise<Record<string, string>> {
  const { player, step } = context
  const window = player.window()!
  const seenAt: Record<string, string> = {}
  let now = 0
  for (const tick of ticks) {
    await step(tick - now)
    now = tick
    seenAt[tick] = `${window.values().join(" ")} ${JSON.stringify(window.items)} ${player.block(POS)}`
  }
  return seenAt
}

test("furnace: three raw gold and a coal", async (context) => {
  const { player, step, check } = context
  await before(context, FURNACE)
  await player.command("experience set @s 0 points")
  await opens(context)
  await fill(player, { [INPUT]: ["raw_gold", 3], [FUEL]: ["coal"] })
  check("burning", await burns(context, [1, 2, 3, 100, 199, 200, 201, 202, 400, 401, 402]))
  const window = player.window()!
  await window.click(2, { button: 1 })
  await step()
  check("one of two taken", { items: window.items, player: player.inventory, experience: await experience(context) })
  await window.click(2, { input: "quick_move" })
  await step()
  check("the other", { items: window.items, player: player.inventory, experience: await experience(context) })
})

test("furnace: the fuel ends too early", async (context) => {
  await before(context, FURNACE)
  await opens(context)
  await fill(context.player, { [INPUT]: ["raw_iron", 3], [FUEL]: ["oak_sapling"] })
  context.check("burning", await burns(context, [1, 99, 100, 101, 102, 110, 149, 150, 151, 155]))
  await fill(context.player, { [FUEL]: ["coal"] })
  context.check("more fuel", await burns(context, [1, 2, 3]))
})

test("furnace: other things while it burns", async (context) => {
  const { player, step, check } = context
  await before(context, FURNACE)
  await opens(context)
  const window = player.window()!
  await fill(player, { [INPUT]: ["raw_iron", 3], [FUEL]: ["coal"] })
  await step(50)
  await window.click(0)
  check("the iron taken out", await burns(context, [1, 2, 10]))
  await window.click(0)
  check("put in again", await burns(context, [1, 2]))
  await step(20)
  await fill(player, { [INPUT]: ["raw_iron", 5] })
  check("more iron", await burns(context, [1, 2]))
  await fill(player, { [INPUT]: ["raw_gold", 5] })
  check("gold instead", await burns(context, [1, 2]))
  await fill(player, { [FUEL]: ["lava_bucket"] })
  check("lava behind the coal", await burns(context, [1, 2]))
  await fill(player, { [INPUT]: ["dirt", 5] })
  check("dirt", await burns(context, [1, 2]))
})

for (const [kind, food, wrong] of [["blast_furnace", "raw_iron", "beef"], ["smoker", "beef", "raw_iron"]] as const) {
  test(`furnace: a faster one (${kind})`, async (context) => {
    await before(context, `${kind}[facing=west]`)
    await opens(context)
    await fill(context.player, { [INPUT]: [food, 2], [FUEL]: ["coal"] })
    context.check("burning", await burns(context, [1, 2, 99, 100, 101, 102]))
    await fill(context.player, { [INPUT]: [wrong, 2] })
    context.check("the wrong thing", await burns(context, [1, 2]))
  })
}

test("furnace: clicks and shift", async (context) => {
  const { player, step, check } = context
  await before(context, FURNACE, {
    "hotbar.0": ["raw_iron", 9], "hotbar.1": ["coal", 9], "hotbar.2": ["dirt", 9], "hotbar.3": ["oak_log", 9], "hotbar.4": ["bucket", 3], "hotbar.5": ["lava_bucket"], "inventory.0": ["dirt", 60],
  })
  await opens(context)
  const window = player.window()!
  check("with shift", await clicked(context, window, [
    ["hotbar.0", 0, "quick_move"], ["hotbar.1", 0, "quick_move"], ["hotbar.2", 0, "quick_move"], ["hotbar.3", 0, "quick_move"], ["inventory.0", 0, "quick_move"],
    [0, 0, "quick_move"], ["hotbar.3", 0, "quick_move"], [1, 0, "quick_move"], ["hotbar.4", 0, "quick_move"],
  ]))
  await fill(player, { "hotbar.4": ["bucket", 3], "hotbar.5": ["lava_bucket"], "hotbar.6": ["dirt", 9] })
  await step()
  check("with the pointer", await clicked(context, window, [["hotbar.4"], [1], [1], ["hotbar.4"], ["hotbar.5"], [1], ["hotbar.5"], ["hotbar.6"], [1], [2], [0], [0]]))
})

test("furnace: lava and a wet sponge", async (context) => {
  const { player, check } = context
  await before(context, FURNACE)
  await opens(context)
  await fill(player, { [INPUT]: ["wet_sponge", 2], [FUEL]: ["lava_bucket"] })
  check("the first", await burns(context, [1, 2, 200, 201, 202]))
  await fill(player, { [FUEL]: ["bucket", 2] })
  check("the second", await burns(context, [198, 199, 200, 201]))
})

for (const [name, result] of [["dirt", ["dirt", 1]], ["63 iron", ["iron_ingot", 63]], ["64 iron", ["iron_ingot", 64]], ["named iron", ["iron_ingot[custom_name=A]", 1]]] as const) {
  test(`furnace: something in the result slot (${name})`, async (context) => {
    await before(context, FURNACE)
    await opens(context)
    await fill(context.player, { "container.2": result, [INPUT]: ["raw_iron", 3], [FUEL]: ["coal"] })
    context.check("burning", await burns(context, [1, 2, 200, 201, 202, 203, 210]))
  })
}

/** What burns how long is in the data of the items; here is one of each time. */
const FUELS = [
  "white_carpet", "white_wool", "wooden_axe", "oak_hanging_sign", "oak_log", "oak_boat", "white_wool_slab", "oak_slab", "dead_bush", "bamboo", "oak_button", "blaze_rod", "coal", "bow",
  "dried_kelp_block", "mangrove_roots", "coal_block", "lava_bucket", "stick", "crafting_table", "bucket", "stone", "crimson_planks",
]

for (const kind of ["furnace", "smoker"]) {
  test(`furnace: how long things burn (${kind})`, async (context) => {
    const { player, step, check } = context
    await before(context, "stone")
    const times: Record<string, string> = {}
    for (const fuel of FUELS) {
      await player.command(`setblock ${AT} air`)
      await player.command(`setblock ${AT} ${kind}{Items:[{Slot:0b,id:beef,count:1},{Slot:1b,id:${fuel},count:2}]}`)
      await step()
      times[fuel] = (await answers(context, [`data get block ${AT} lit_total_time`, `data get block ${AT} Items[{Slot:1b}].count`])).map((answer) => answer.replace(/.* -> /, "")).join(", ")
    }
    check("the time and how many are left of two", times)
  })
}

test("furnace: hoppers bring and take", async (context) => {
  const { player, step, check, scene } = context
  await scene.floor("stone", { size: 17 })
  await scene.place({ "2 1 0": "chest[facing=west]", "2 2 0": "hopper[facing=down]", "2 3 0": FURNACE, "2 4 0": "hopper[facing=down]", "3 3 0": "hopper[facing=west]" })
  for (const [at, slot, item, count] of [["3 68 1", 0, "raw_iron", 2], ["3 68 1", 1, "dirt", 3], ["4 67 1", 0, "dirt", 1], ["4 67 1", 1, "lava_bucket", 1], ["4 67 1", 2, "coal", 2]] as const) {
    await player.command(`item replace block ${at} container.${slot} with ${item} ${count}`)
  }
  const places = { above: "3 68 1", beside: "4 67 1", furnace: "3 67 1", below: "3 66 1", chest: "3 65 1" }
  const after: Record<string, string[]> = {}
  let ticks = 0
  for (const wait of [20, 30, 160, 20, 200, 20]) {
    await step(wait)
    after[`after ${(ticks += wait)} ticks`] = await answers(context, Object.values(places).map((at) => `data get block ${at} Items`))
  }
  check("where things are", after)
})

test("furnace: broken with experience in it", async (context) => {
  const { player, step, check } = context
  await before(context, FURNACE, { [INPUT]: ["raw_gold", 2], "container.2": ["gold_ingot", 7] })
  await player.command(`data merge block ${AT} {RecipesUsed:{"minecraft:gold_ingot_from_smelting_raw_gold":10}}`)
  await player.command("gamerule block_drops true")
  await step()
  await player.command(`setblock ${AT} air destroy`)
  await step()
  check("the things", dropped(player))
  check("the experience", (await answers(context, ["execute as @e[type=experience_orb] run data get entity @s Value"])).sort())
  await player.command("gamerule block_drops false")
})

const WATER = "potion[potion_contents={potion:water}]"

test("brewing: two bottles with wart", async (context) => {
  const { player, step, check } = context
  await before(context, "brewing_stand")
  await opens(context)
  const window = player.window()!
  await fill(player, { "container.4": ["blaze_powder", 2] })
  check("the fuel", await burns(context, [1, 2]))
  await fill(player, { "container.0": [WATER], "container.2": [WATER], "container.3": ["nether_wart", 2] })
  check("begins", await burns(context, [1, 2, 50]))
  await window.click(3)
  check("the wart taken out", await burns(context, [1, 2]))
  await window.click(3)
  check("and put in again", await burns(context, [1, 2, 399, 400, 401, 402, 403]))
  await fill(player, { "container.3": ["redstone"] })
  check("the next", await burns(context, [1, 2, 400, 401, 402]))
  await window.click(0, { input: "quick_move" })
  await step()
  check("taken", seen(player, window))
  check("the block", await data(context))
})

test("brewing: clicks and shift", async (context) => {
  const { player, check } = context
  const items: Items = { "hotbar.0": [WATER], "hotbar.1": ["glass_bottle", 5], "hotbar.2": ["blaze_powder", 5], "hotbar.3": ["nether_wart", 5], "hotbar.4": ["dirt", 5], "hotbar.5": ["blaze_powder", 64] }
  await before(context, "brewing_stand", items)
  await opens(context)
  check("after each", await clicked(context, player.window()!, [
    ["hotbar.0", 0, "quick_move"], ["hotbar.1", 0, "quick_move"], ["hotbar.2", 0, "quick_move"], ["hotbar.5", 0, "quick_move"], ["hotbar.3", 0, "quick_move"], ["hotbar.4", 0, "quick_move"],
    [4, 0, "quick_move"], [0], ["hotbar.4"], ["hotbar.4"], [1], [3],
  ]))
})
