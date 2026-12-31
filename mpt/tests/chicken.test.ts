import { type Context, test } from "mpt"

async function watch({ scene, player, step, check }: Context, data: string): Promise<void> {
  await scene.floor("stone", { size: 13 })
  await player.command("gamemode survival")
  await player.moveTo("-2.5 1 0.5")
  await scene.spawn("chicken", "2.5 1 0.5", `{NoAI:1b,EggLayTime:1,${data}}`)
  const eggs: Record<string, string> = {}
  for (let tick = 0; tick < 40; tick++) {
    await step(1)
    for (const { name, equipment } of player.entities("item")) eggs[name] ??= `${equipment.item} after ${tick}`
  }
  check("laid", Object.values(eggs))
  check("the sounds", player.saw("sound").flatMap(({ tick, sound, volume }) => (sound.includes("ambient") ? [] : [{ tick, sound, volume }])))
}

for (const variant of ["temperate", "warm", "cold"]) {
  test(`chicken: lays an egg (${variant})`, (context) => watch(context, `variant:"${variant}"`))
}

test("chicken: a chick lays no egg", (context) => watch(context, "Age:-24000"))
test("chicken: a jockey's mount lays no egg", (context) => watch(context, "IsChickenJockey:1b"))
