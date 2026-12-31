import { type Context, test } from "mpt"
import { answers } from "../tests/data/answers.ts"

const ZOMBIE =
  'NoAI:1b,CanPickUpLoot:1b,equipment:{mainhand:{id:"iron_sword",components:{"minecraft:enchantments":{"minecraft:sharpness":2},"minecraft:damage":5}},' +
  'offhand:{id:"stone",count:5},head:{id:"iron_helmet",components:{"minecraft:custom_name":"Pot"}},chest:{id:"diamond_chestplate",components:{"minecraft:damage":100}},' +
  'legs:{id:"golden_leggings"},feet:{id:"leather_boots",components:{"minecraft:dyed_color":16711680}},body:{id:"iron_horse_armor"},saddle:{id:"saddle"}},' +
  "drop_chances:{mainhand:0.0f,offhand:1.0f,head:2.0f,legs:0.5f,saddle:2.0f}"

const PIG = 'NoAI:1b,equipment:{saddle:{id:"saddle"}},drop_chances:{saddle:2.0f}'

const FIELDS = ["equipment", "drop_chances", "CanPickUpLoot", "PersistenceRequired"]

const look = (context: Context) =>
  answers(context, ["zombie", "pig"].flatMap((kind) => FIELDS.map((field) => `data get entity @e[type=${kind},limit=1] ${field}`)))

test("entity: a zombie and a pig keep what they wear across restarts", async (context) => {
  const { scene, player, server, step, check } = context
  await scene.floor("stone", { size: 9 })
  await player.command("time set midnight")
  await scene.spawn("zombie", "2.5 1 0.5", `{${ZOMBIE}}`)
  await scene.spawn("pig", "2.5 1 2.5", `{${PIG}}`)
  await step(2)
  for (const restart of [1, 2, 3]) {
    await server.restart()
    await player.join()
    await step(2)
    check(`seen after restart ${restart}`, player.entities().filter(({ type }) => type !== "player").map(({ type, equipment }) => ({ type, equipment })).sort((a, b) => a.type.localeCompare(b.type)))
    check(`data after restart ${restart}`, await look(context))
  }
})
