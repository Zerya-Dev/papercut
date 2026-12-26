import { test, type Context } from "mpt"
import { answers } from "./data/answers.ts"
import { build, contents, moves } from "./data/containers.ts"
import { dropped } from "./data/windows.ts"

const AWAY = "-6.5 1 -6.5"

for (const [name, pos] of [["to the west", "-0.05 66.0 3.5"], ["to the north", "3.5 66.0 -0.05"], ["at the corner", "-0.05 66.0 -0.05"]] as const) {
  test(`hopper: a thing that reaches over the edge of a chunk (${name})`, async (context) => {
    const { player, check } = context
    const at = { "to the west": "-1 1 2", "to the north": "2 1 -1", "at the corner": "-1 1 -1" }[name]
    const [x, y, z] = at.split(" ").map(Number) as [number, number, number]
    const beside = [[x - 1, z], [x, z - 1], [x - 1, z - 1]].map(([east, south]) => [`${east} ${y} ${south}`, "stone"])
    await build(context, { ...Object.fromEntries(beside), [at]: "hopper" })
    await player.moveTo(AWAY)
    await context.step(10)
    await player.command(`summon item ${pos} {Item:{id:stone,count:5}}`)
    check("tick by tick", await moves(context, [at], 40))
    await player.command("kill @e[type=item]")
  })
}

for (const above of ["chest", "composter", "furnace", "stone", "stone_slab", "air"]) {
  for (const wait of [0, 8]) test(`hopper: a thing in its bowl (${above} above, waits ${wait})`, async (context) => {
    const { player, check } = context
    await build(context, { "2 1 0": "hopper", "2 2 0": above })
    await player.moveTo(AWAY)
    await player.command(`data merge block 3 65 1 {TransferCooldown:${wait}}`)
    await player.command("summon item 3.5 65.7 1.5 {Item:{id:stone,count:5}}")
    check("tick by tick", await moves(context, ["2 1 0"], 40))
    await player.command("kill @e[type=item]")
  })
}

/** How far from the edge of the cell, and how high. A full block on top leaves only the turn of the thing itself. */
const SPOTS = [
  ["-0.05", "0.9375"], ["-0.01", "0.9375"], ["0", "0.9375"], ["0.01", "0.9375"], ["0.05", "0.9375"], ["0.2", "0.9375"], ["0.5", "0.9375"], ["0.5", "0.999"], ["0.5", "0.7"],
  ["0.5", "0.6"], ["0.5", "0.44"], ["0.5", "0.43"], ["0.5", "0.4"], ["0.5", "0.1"], ["0.95", "0.9375"], ["1.01", "0.9375"], ["1.05", "0.9375"],
] as const

for (const side of ["x", "z"] as const) {
  test(`hopper: which things under a full block fall into it (${side})`, async (context) => {
    const { player, check } = context
    await build(context, {})
    await player.moveTo(AWAY)
    const seen: Record<string, unknown> = {}
    for (const [beside, up] of SPOTS) {
      await player.command("fill 2 65 0 4 65 2 dirt_path")
      await player.command("setblock 3 65 1 hopper")
      await player.command("setblock 3 66 1 stone")
      const at = side === "x" ? `${3 + Number(beside)} ${65 + Number(up)} 1.5` : `3.5 ${65 + Number(up)} ${1 + Number(beside)}`
      await player.command(`summon item ${at} {Item:{id:stick},Motion:[0d,0d,0d]}`)
      seen[`${beside} ${up}`] = await moves(context, ["2 1 0"], 4)
      await player.command("kill @e[type=item]")
      await player.command("setblock 3 65 1 air")
    }
    check("what lies in it", seen)
  })
}

const MOST = 2147483647
const IRON = "Items:[{Slot:0b,id:raw_iron,count:5},{Slot:1b,id:coal,count:2}]"
const LIT = `${IRON},lit_time_remaining:100,lit_total_time:100`
const RAW = "Items:[{Slot:0b,id:raw_iron,count:5}]"
const BEEF = "Items:[{Slot:0b,id:beef,count:1},{Slot:1b,id:beef,count:1}]"
const NUMBERS = {
  "furnace, all at the most": `furnace{${LIT},cooking_time_spent:${MOST},cooking_total_time:${MOST}}`,
  "furnace, the work at the most": `furnace{${LIT},cooking_time_spent:${MOST},cooking_total_time:200}`,
  "furnace, less than no work": `furnace{${LIT},cooking_time_spent:-5,cooking_total_time:200}`,
  "furnace, needs less than nothing": `furnace{${LIT},cooking_time_spent:3,cooking_total_time:-5}`,
  "furnace, less than no fire": `furnace{${IRON},lit_time_remaining:-5,lit_total_time:-5,cooking_time_spent:3,cooking_total_time:200}`,
  "furnace, numbers that are too large": `furnace{${LIT},cooking_time_spent:4294967396L,cooking_total_time:200}`,
  "furnace, the fuel goes at the most": `furnace{${IRON},cooking_time_spent:${MOST},cooking_total_time:${MOST}}`,
  "furnace, a speed below nothing": `furnace{${IRON},speed_multiplier:-1f}`,
  "furnace, a lit one with a speed below nothing": `furnace{${LIT},cooking_time_spent:198,cooking_total_time:200,speed_multiplier:-1f}`,
  "furnace, a lit one without speed": `furnace{${LIT},cooking_time_spent:198,cooking_total_time:200,speed_multiplier:0f}`,
  "furnace, a lit one with a huge speed": `furnace{${LIT},cooking_time_spent:198,cooking_total_time:200,speed_multiplier:1e30f}`,
  "furnace, a lit one with a tiny speed": `furnace{${LIT},cooking_time_spent:198,cooking_total_time:200,speed_multiplier:1e-30f}`,
  "furnace, cools from the most": `furnace{${RAW},cooking_time_spent:${MOST},cooking_total_time:200}`,
  "furnace, cools from less than nothing": `furnace{${RAW},cooking_time_spent:-5,cooking_total_time:200}`,
  "furnace, cools and needs less than nothing": `furnace{${RAW},cooking_time_spent:9,cooking_total_time:-5}`,
  "furnace, no fuel and less than no fire": `furnace{${RAW},lit_time_remaining:-5,lit_total_time:-7,cooking_time_spent:9,cooking_total_time:200}`,
  "furnace, a fire that ends below nothing": `furnace{Items:[{Slot:0b,id:stone_sword,count:1}],lit_time_remaining:2,cooking_time_spent:-9,cooking_total_time:5}`,
  "furnace, numbers with a point": `furnace{${LIT},cooking_time_spent:1e30d,cooking_total_time:7.9f}`,
  "furnace, new fuel for a strange time": `furnace{Items:[{Slot:0b,id:raw_iron,count:5},{Slot:1b,id:coal,count:2}],cooking_time_spent:-50,cooking_total_time:100}`,
  "furnace, a recipe used most often": `furnace{${LIT},cooking_time_spent:198,cooking_total_time:200,RecipesUsed:{"minecraft:iron_ingot_from_smelting_raw_iron":${MOST}}}`,
  "campfire, all at the most": `campfire{${BEEF},CookingTimes:[I;${MOST},${MOST},0,0],CookingTotalTimes:[I;${MOST},-2147483648,0,0]}`,
  "campfire, less than no work": `campfire{Items:[{Slot:1b,id:beef,count:1}],CookingTimes:[I;-3,-5,7,0],CookingTotalTimes:[I;1,-2,0,0]}`,
  "campfire, not lit": `campfire[lit=false]{${BEEF},CookingTimes:[I;${MOST},-5,0,0],CookingTotalTimes:[I;5,5,0,0]}`,
  "campfire, not lit and needs less than nothing": `campfire[lit=false]{${BEEF},CookingTimes:[I;9,-5,9,1],CookingTotalTimes:[I;-5,-9,0,0]}`,
  "hopper, less than no wait": `hopper{Items:[{Slot:0b,id:stone,count:2}],TransferCooldown:-20}`,
  "hopper, a wait that is too large": `hopper{Items:[{Slot:0b,id:stone,count:2}],TransferCooldown:4294967300L}`,
  "crafter, less than no time": `crafter{crafting_ticks_remaining:-20}`,
}

for (const [name, block] of Object.entries(NUMBERS)) {
  test(`strange numbers: ${name}`, async (context) => {
    const { player, step, check } = context
    await build(context, {})
    await player.moveTo(AWAY)
    await player.command(`setblock 3 65 1 ${block}`)
    for (const wait of [1, 1, 5]) {
      await step(wait)
      check(`after ${wait} more`, { data: await answers(context, ["data get block 3 65 1"]), state: player.block("2 1 0"), dropped: dropped(player) })
    }
    await player.command("setblock 3 65 1 air")
    await player.command("kill @e[type=!player]")
  })
}

test("furnace: several buckets of lava as fuel", async (context) => {
  const { player, step, check } = context
  await build(context, { "2 1 0": "furnace" })
  await player.moveTo(AWAY)
  await player.command("item replace block 3 65 1 container.0 with raw_iron 3")
  await player.command("item replace block 3 65 1 container.1 with lava_bucket[max_stack_size=16] 3")
  await step(5)
  check("after it", { inside: await contents(context, ["2 1 0"]), dropped: dropped(player) })
  await player.command("kill @e[type=item]")
})

/** What was cooked before the fuel came, and what it needed. */
const STARTED = [[100, 100], [99, 100], [150, 100], [100, 1000], [5000, 10000], [5, MOST], [MOST - 1, MOST], [200, 200], [150, 150], [10, 200], [300, 400], [400, 300], [0, 100], [-5, 100], [-9, -5], [-5, -9]] as const

test("furnace: new fuel for work that was begun", async (context) => {
  const { player, step, check } = context
  await build(context, {})
  await player.moveTo(AWAY)
  const seen: Record<string, unknown> = {}
  for (const [spent, needs] of STARTED) {
    await player.command(`setblock 3 65 1 furnace{Items:[{Slot:0b,id:raw_iron,count:5}],cooking_time_spent:${spent},cooking_total_time:${needs}}`)
    await player.command("item replace block 3 65 1 container.1 with coal")
    await step()
    seen[`${spent} of ${needs}`] = await answers(context, ["data get block 3 65 1 cooking_time_spent", "data get block 3 65 1 cooking_total_time", "data get block 3 65 1 Items"])
    await player.command("setblock 3 65 1 air")
  }
  check("after it", seen)
})

const FUELS = ["burn_time:100,speed_multiplier:-1", "burn_time:100,speed_multiplier:0", "burn_time:100,speed_multiplier:1e30", "burn_time:100,speed_multiplier:1e-30", "burn_time:-5,speed_multiplier:1", "burn_time:0,speed_multiplier:1", "burn_time:2147483647,speed_multiplier:1"]

for (const [index, fuel] of FUELS.entries()) {
  test(`furnace: a strange fuel (${fuel})`, async (context) => {
    const { player, step, check } = context
    await build(context, { "2 1 0": "furnace" })
    await player.moveTo(AWAY)
    const given = await answers(context, [
      "item replace block 3 65 1 container.0 with raw_iron 3",
      `item replace block 3 65 1 container.1 with stick[cooking_fuel={${fuel}}] 2`,
      `data get block 3 65 1`,
    ])
    await step(3 + index % 2)
    check("after it", { given, then: await answers(context, ["data get block 3 65 1"]), state: player.block("2 1 0") })
  })
}

test("summon: an item with an age that does not fit", async (context) => {
  const { player, step, check } = context
  await build(context, {})
  await player.moveTo(AWAY)
  for (const [index, age] of ["5990s", "71526", "40000", "71526L", "5990.9d", "1e30d"].entries()) await player.command(`summon item ${index * 2 - 4}.5 65 3.5 {Item:{id:stone,count:${index + 1}},Age:${age}}`)
  await step(20)
  check("those that are still there", dropped(player))
  await player.command("kill @e[type=item]")
})

/** What flies out is counted by the command that removes it. */
async function shoots(context: Context, block: string, pos: string, item: string, trigger: string): Promise<unknown> {
  const { player, step } = context
  await player.command(`setblock ${pos} ${block}{Items:[{Slot:0b,id:${item},count:1}]}`)
  await player.command(`setblock ${trigger} redstone_block`)
  await step(6)
  const after = await answers(context, [`data get block ${pos} Items`, "kill @e[type=!player]"])
  await player.command(`setblock ${trigger} air`)
  await player.command(`setblock ${pos} air`)
  return after
}

const SHOT = ["stone", "water_bucket", "bucket", "red_shulker_box", "flint_and_steel", "honeycomb", "glass_bottle", "iron_helmet", "cow_spawn_egg"]
for (const [name, facing, y] of [["the top", "up", 319], ["the bottom", "down", -64]] as const) {
  test(`dispenser: out of the world at ${name}`, async (context) => {
    await build(context, {})
    const seen: Record<string, unknown> = { dropper: await shoots(context, `dropper[facing=${facing}]`, `3 ${y} 1`, "stone", `4 ${y} 1`) }
    for (const item of SHOT) seen[item] = await shoots(context, `dispenser[facing=${facing}]`, `3 ${y} 1`, item, `4 ${y} 1`)
    context.check("what is left inside, and what flew", seen)
  })
}
