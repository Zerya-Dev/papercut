import { type Context, type Player, test } from "mpt"

const DYES = [
  "white", "orange", "magenta", "light_blue", "yellow", "lime", "pink", "gray",
  "light_gray", "cyan", "purple", "blue", "brown", "green", "red", "black",
]

async function meet({ scene, player }: Context, data = "", item = "shears", count = 1): Promise<string> {
  await scene.floor("stone", { size: 13 })
  await player.command("gamemode survival")
  await player.moveTo("0.5 1 0.5")
  await player.give(item, count)
  return scene.spawn("sheep", "2.5 1 0.5", `{NoAI:1b${data && `,${data}`}}`)
}

/** Wool that falls close together becomes one stack, so only the sum is not chance. */
const wool = (player: Player) => {
  const sums: Record<string, number> = {}
  for (const { equipment } of player.entities("item")) {
    const [item, count] = equipment.item!.split(" ") as [string, string]
    sums[item] = (sums[item] ?? 0) + Number(count)
  }
  return sums
}

const coat = (player: Player, sheep: string) =>
  player.saw("entity").reduce(
    (coat, probe) => probe.change === "state" && probe.entity === sheep
      ? { variant: probe.variant ?? coat.variant, sheared: probe.sheared ?? coat.sheared }
      : coat,
    { variant: "white", sheared: false },
  )

const sounds = (player: Player) =>
  player.saw("sound").flatMap(({ sound, volume }) => (sound.includes("ambient") ? [] : [{ sound, volume }]))

for (const [colour, data] of [["white", ""], ["red", "Color:14b"]] as const) {
  test(`sheep: is shorn and shorn again (${colour})`, async (context) => {
    const { player, step, check } = context
    const sheep = await meet(context, data)
    await player.command("gamerule mob_drops true")
    await player.command(`random reset minecraft:shearing/sheep/${colour} 3`)
    await step(1)
    for (const time of ["first", "second"]) {
      await player.interact(sheep)
      await step(2)
      check(`the sheep after the ${time} time`, coat(player, sheep))
      check(`wool after the ${time} time`, wool(player))
      check(`the shears after the ${time} time`, player.inventory)
    }
    check("the sounds", sounds(player))
  })
}

test("sheep: a lamb cannot be shorn", async (context) => {
  const { player, step, check } = context
  const sheep = await meet(context, "Age:-24000")
  await step(1)
  await player.interact(sheep)
  await step(2)
  check("the lamb", coat(player, sheep))
  check("wool", wool(player))
  check("the shears", player.inventory)
})

// Black first, so that each of the dyes changes the colour.
test("sheep: takes each of the dyes", async (context) => {
  const { player, step, check } = context
  const sheep = await meet(context, "Color:15b", "white_dye", 2)
  await step(1)
  const seen: Record<string, string> = {}
  for (const dye of DYES) {
    await player.command(`item replace entity @s weapon.mainhand with ${dye}_dye 2`)
    await step(1)
    await player.interact(sheep)
    await step(1)
    seen[dye] = `${player.entity(sheep)!.variant}, ${Object.values(player.inventory).join(", ")}`
  }
  check("after each dye", seen)
})

for (const [name, data] of [
  ["the colour that it has", "Color:14b"], ["when it is shorn", "Sheared:1b"], ["a lamb", "Age:-24000"],
] as const) {
  test(`sheep: is dyed red (${name})`, async (context) => {
    const { player, step, check } = context
    const sheep = await meet(context, data, "red_dye", 2)
    await step(1)
    await player.interact(sheep)
    await step(2)
    check("the sheep", coat(player, sheep))
    check("dye left", player.inventory)
  })
}
