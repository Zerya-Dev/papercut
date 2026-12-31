import { type Context, test } from "mpt"
import { fields, night, one, told } from "./data/mobs.ts"

const ATTRIBUTES = ["max_health", "follow_range", "attack_damage", "armor", "spawn_reinforcements", "movement_speed"]

const attributes = (context: Context) =>
  told(context, [...ATTRIBUTES.map((name) => `attribute ${one("zombie")} ${name} get`), `attribute ${one("zombie")} movement_speed base get`])

async function meet(context: Context, data: string): Promise<string> {
  await context.scene.floor("stone", { size: 9 })
  await night(context)
  const zombie = await context.scene.spawn("zombie", "2.5 1 0.5", `{NoAI:1b,${data}}`)
  await context.step(1)
  return zombie
}

for (const [name, data] of [["an adult", "IsBaby:0b"], ["a baby", "IsBaby:1b"]] as const) {
  test(`zombie: its attributes (${name})`, async (context) => {
    await meet(context, data)
    context.check("attributes", await attributes(context))
  })
}

test("zombie: a baby stays a baby", async (context) => {
  const { player, step, check } = context
  const zombie = await meet(context, "IsBaby:1b")
  await step(200)
  check("the zombie", player.entity(zombie))
  check("its data", await fields(context, "zombie", ["IsBaby", "Age"]))
})

test("zombie: is made a baby and an adult again", async (context) => {
  const { player, step, check } = context
  const zombie = await meet(context, "IsBaby:0b")
  for (const flag of ["1b", "0b"]) {
    await player.command(`data merge entity ${one("zombie")} {IsBaby:${flag}}`)
    await step(1)
    check(`seen with IsBaby ${flag}`, player.entity(zombie)!.baby ?? false)
    check(`attributes with IsBaby ${flag}`, await attributes(context))
  }
})
