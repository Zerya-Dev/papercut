import { test, type Context, type InnerEntity } from "mpt"

const CANNOT_WALK = 'attributes:[{id:"minecraft:movement_speed",base:0.0}]'

const inside = ({ pos, yaw, head, goals, growth, love, random }: InnerEntity) => ({ pos, yaw, head, goals, growth, love, random })

/** With seeds every tick can be compared, until a birth: a calf has random numbers of its own. */
async function everyTick({ server, step, check }: Context, ticks: number): Promise<void> {
  for (let done = 0; done < ticks; done++) {
    await step(1)
    check("the cows", (await server.entities("cow")).map(inside))
  }
}

const meadow = async ({ scene }: Context) => {
  await scene.floor("dirt", { size: 25, y: -1 })
  await scene.floor("grass_block", { size: 25 })
}

/** A player in creative mode does not attract animals, but they look at one who is near. */
const farAway = ({ player }: Context) => player.moveTo("-0.5 11 -0.5")

test("breeding: two cows are fed and have a calf", async (context) => {
  const { scene, player, server, step, check } = context
  await meadow(context)
  await player.command("gamemode survival")
  await player.moveTo("0.5 1 0.5")
  await player.give("wheat", 3)
  const cow = await scene.spawn("cow", "2.5 1 2.5", "{}", { seed: "1" })
  const other = await scene.spawn("cow", "2.5 1 -1.5", "{}", { seed: "2" })
  await everyTick(context, 2)
  await player.interact(cow)
  await player.interact(other)
  await everyTick(context, 56)
  await step(6)
  check("all three", (await server.entities("cow")).map(({ growth, love }) => ({ growth, love })))
  check("the hearts", player.saw("entity").filter((probe) => probe.change === "event"))
  check("wheat left", player.inventory)
})

test("breeding: a cow in love is hurt", async (context) => {
  const { scene, player } = context
  await meadow(context)
  await player.moveTo("0.5 1 0.5")
  const cow = await scene.spawn("cow", "2.5 1 0.5", `{InLove:600,${CANNOT_WALK}}`, { seed: "1" })
  await everyTick(context, 12)
  await player.attack(cow)
  await everyTick(context, 5)
})

test("breeding: a calf follows its mother", async (context) => {
  const { scene } = context
  await meadow(context)
  await farAway(context)
  await scene.spawn("cow", "-6.5 1 0.5", "{}", { seed: "1" })
  await scene.spawn("cow", "0.5 1 0.5", "{Age:-24000}", { seed: "11" })
  await everyTick(context, 150)
})

for (const [name, age] of [["it still has long to grow", -24000], ["it is nearly grown up", -100]] as const) {
  test(`breeding: a calf is fed (${name})`, async (context) => {
    const { scene, player, check } = context
    await scene.floor("grass_block", { size: 9 })
    await player.command("gamemode survival")
    await player.moveTo("0.5 1 0.5")
    await player.give("wheat", 3)
    const calf = await scene.spawn("cow", "2.5 1 0.5", `{Age:${age},${CANNOT_WALK}}`, { seed: "1" })
    await everyTick(context, 3)
    await player.interact(calf)
    await everyTick(context, 10)
    await player.interact(calf)
    await everyTick(context, 5)
    check("wheat left", player.inventory)
  })
}

test("breeding: a calf grows up beside a wall", async (context) => {
  const { scene, player, check } = context
  await scene.floor("stone", { size: 9 })
  await scene.place({ "3 1 -1": "stone", "3 1 0": "stone", "3 1 1": "stone" })
  await farAway(context)
  const calf = await scene.spawn("cow", "2.7 1 0.5", `{Age:-10,${CANNOT_WALK}}`, { seed: "1" })
  await everyTick(context, 15)
  check("what the player saw", player.entity(calf))
})

test("breeding: a spawn egg on a cow makes a calf", async ({ scene, player, step, server, check }) => {
  await scene.floor("stone", { size: 9 })
  await player.command("gamemode survival")
  await player.moveTo("0.5 1 0.5")
  await player.give("cow_spawn_egg", 2)
  const cow = await scene.spawn("cow", "2.5 1 0.5", '{NoAI:1b,variant:"cold"}')
  await step(1)
  await player.interact(cow)
  await step(1)
  check("eggs left", player.inventory)
  check("both", (await server.entities("cow")).map(({ pos, yaw, growth, love }) => ({ pos, yaw, growth, love })))
  check("the calf", player.entity("cow#2")?.variant)
})

const FOODS = {
  sheep: ["wheat_seeds", "carrot", "wheat"],
  chicken: ["wheat", "carrot", "wheat_seeds", "melon_seeds", "pumpkin_seeds", "beetroot_seeds", "torchflower_seeds", "pitcher_pod"],
  pig: ["wheat", "golden_carrot", "carrot", "potato", "beetroot"],
} as const

type Animal = keyof typeof FOODS

for (const [kind, foods] of Object.entries(FOODS) as [Animal, readonly string[]][]) {
  test(`breeding: what a ${kind} eats`, async ({ scene, player, server, step, check }) => {
    await scene.floor("stone", { size: 9 })
    await player.command("gamemode survival")
    await player.moveTo("0.5 1 0.5")
    const animal = await scene.spawn(kind, "2.5 1 0.5", "{NoAI:1b}")
    await step(1)
    for (const food of foods) {
      await player.command(`data merge entity @e[type=${kind},limit=1] {InLove:0}`)
      await player.command(`item replace entity @s weapon.mainhand with ${food} 2`)
      await step(1)
      await player.interact(animal)
      await step(1)
      check(`after ${food}`, { love: (await server.entities(kind))[0]!.love, held: player.inventory })
    }
    check("the hearts", player.saw("entity").filter((probe) => probe.change === "event"))
  })

  test(`breeding: a baby ${kind} is fed`, async ({ scene, player, server, step, check }) => {
    await scene.floor("stone", { size: 9 })
    await player.command("gamemode survival")
    await player.moveTo("0.5 1 0.5")
    await player.give(foods.at(-1)!, 3)
    const baby = await scene.spawn(kind, "2.5 1 0.5", "{NoAI:1b,Age:-24000}")
    await step(1)
    for (const time of ["first", "second"]) {
      await player.interact(baby)
      await step(5)
      check(`after the ${time} time`, { growth: (await server.entities(kind))[0]!.growth, held: player.inventory })
    }
  })
}

/** Both parents are alike where the baby would take one of them by chance. */
const PAIRS: [name: string, kind: Animal, food: string, one: string, other: string][] = [
  ["two chickens", "chicken", "wheat_seeds", 'variant:"cold"', 'variant:"cold"'],
  ["two pigs", "pig", "carrot", 'variant:"warm"', 'variant:"warm"'],
  ["two sheep of one colour", "sheep", "wheat", "Color:12b", "Color:12b"],
  ["a red and a yellow sheep", "sheep", "wheat", "Color:14b", "Color:4b"],
  ["a white and a black sheep", "sheep", "wheat", "Color:0b", "Color:15b"],
]

for (const [name, kind, food, one, other] of PAIRS) {
  test(`breeding: ${name} have a baby`, async ({ scene, player, server, step, check }) => {
    await scene.floor("stone", { size: 13 })
    await player.command("gamemode survival")
    await player.moveTo("0.5 1 0.5")
    await player.give(food, 2)
    const first = await scene.spawn(kind, "2.5 1 1.5", `{${CANNOT_WALK},${one}}`)
    const second = await scene.spawn(kind, "2.5 1 -0.5", `{${CANNOT_WALK},${other}}`)
    await step(2)
    await player.interact(first)
    await player.interact(second)
    await step(100)
    check("how many", (await server.entities(kind)).length)
    const baby = player.entity(`${kind}#3`)
    check("the baby", { baby: baby?.baby, variant: baby?.variant })
    check("food left", player.inventory)
  })
}
