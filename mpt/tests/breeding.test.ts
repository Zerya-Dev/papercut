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
