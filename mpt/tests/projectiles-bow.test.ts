import { test } from "mpt"
import { others, archer, draw, bowTold } from "./data/projectiles.ts"

for (const ticks of [2, 3, 12, 20, 40]) {
  test(`bow: drawn and let go (${ticks} ticks)`, async (context) => {
    await archer(context, [["bow", 1], ["arrow", 4]])
    await draw(context, ticks)
    context.check("told", bowTold(context))
    context.check("world random", await context.server.worldRandom())
  })
}

test("bow: a full shot flies and sticks", async (context) => {
  await archer(context, [["bow", 1], ["arrow", 4]])
  await draw(context, 25, 30)
  context.check("told", bowTold(context))
})

test("bow: without arrows", async (context) => {
  await archer(context, [["bow", 1]])
  await draw(context, 25)
  context.check("told", bowTold(context))
})

test("bow: creative shoots without arrows", async (context) => {
  await archer(context, [["bow", 1]], false)
  await draw(context, 25)
})

for (const [name, enchantment] of [["infinity", 'infinity":1'], ["power", 'power":5'], ["flame", 'flame":1']] as const) {
  test(`bow: enchanted (${name})`, async (context) => {
    await archer(context, [[`bow[enchantments={"minecraft:${enchantment}}]`, 1], ["arrow", 4]], true, 8)
    await context.scene.spawn("cow", "5.5 1 0.5", '{NoAI:1b,Health:100f,attributes:[{id:"minecraft:max_health",base:100}]}', { seed: "5" })
    await context.server.worldRandom("12")
    await draw(context, 25, 12)
    await context.player.command("data get entity @e[type=cow,limit=1] Fire")
    await context.step()
    context.check("fire", context.player.messages().at(-1))
  })
}

test("bow: three shots wear it down", async (context) => {
  await archer(context, [["bow", 1], ["arrow", 4]])
  for (const shot of [1, 2, 3]) await draw(context, 8, 2, `shot ${shot}`)
  await context.player.command("data get entity @s Inventory")
  context.check("bow", context.player.messages().at(-1))
  context.check("all", await others(context.server))
})
