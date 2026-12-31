import { type Context, test } from "mpt"
import { answers } from "./data/answers.ts"
import { data, one, places, rides, sounds, sources } from "./data/riding.ts"
import { night } from "./data/mobs.ts"

const jockey = (chicken = "", zombie = "") => `{IsChickenJockey:1b${chicken},Passengers:[{id:zombie,IsBaby:1b${zombie}}]}`

async function arena(context: Context, size = 25): Promise<void> {
  await context.scene.floor("stone", { size })
  await night(context)
}

/** The places of all, after so many ticks each. */
async function follow(context: Context, moments: readonly number[]): Promise<void> {
  let tick = 0
  for (const moment of moments) {
    await context.step(moment - tick)
    tick = moment
    context.check(`tick ${tick}`, await places(context))
  }
}

for (const seed of ["1", "2", "3"]) {
  test(`jockey: a young zombie on a chicken hunts a player, seed ${seed}`, async (context) => {
    const { scene, player, check } = context
    await arena(context)
    await player.command("gamemode survival")
    await player.command("attribute @s max_health base set 200")
    await player.command("effect give @s instant_health 1 10")
    await player.moveTo("8.5 1 0.5", { yaw: 90, pitch: 0, ground: true })
    await context.step(2)
    await scene.spawn("chicken", "-6.5 1 0.5", jockey(), { seed })
    await follow(context, [1, 5, 10, 20, 30, 40, 60, 80, 100, 130, 160, 200])
    check("their sources", await sources(context))
    check("seen", rides(player).filter((probe: any) => probe.entity !== "Tester" || probe.change !== "move"))
  })
}

test("jockey: a young zombie steers other mounts too", async (context) => {
  const { scene, player, check } = context
  await arena(context)
  await player.command("gamemode survival")
  await player.command("attribute @s max_health base set 200")
  await player.command("effect give @s instant_health 1 10")
  await player.moveTo("8.5 1 0.5", { yaw: 90, pitch: 0, ground: true })
  await context.step(2)
  for (const [kind, z] of [["pig", -4.5], ["cow", 0.5], ["sheep", 5.5]] as const) {
    await scene.spawn(kind, `-6.5 1 ${z}`, "{Passengers:[{id:zombie,IsBaby:1b}]}", { seed: "1" })
  }
  await follow(context, [1, 10, 30, 60])
  check("their sources", await sources(context))
})

test("jockey: a grown zombie on a chicken", async (context) => {
  const { scene, player, check } = context
  await arena(context)
  await player.command("gamemode survival")
  await player.moveTo("8.5 1 0.5", { yaw: 90, pitch: 0, ground: true })
  await context.step(2)
  await scene.spawn("chicken", "-2.5 1 0.5", "{Passengers:[{id:zombie}]}", { seed: "1" })
  await follow(context, [1, 10, 30, 60])
  check("their sources", await sources(context))
})

test("jockey: a chicken without AI is not steered", async (context) => {
  const { scene, player, check } = context
  await arena(context)
  await player.command("gamemode survival")
  await player.moveTo("8.5 1 0.5", { yaw: 90, pitch: 0, ground: true })
  await context.step(2)
  await scene.spawn("chicken", "-2.5 1 0.5", jockey(",NoAI:1b"), { seed: "1" })
  await follow(context, [1, 10, 30])
  check("their sources", await sources(context))
})

test("jockey: they fall from high up, the chicken slowly", async (context) => {
  const { scene, player, check } = context
  await arena(context, 9)
  await scene.spawn("chicken", "0.5 12 0.5", jockey(), { seed: "1" })
  await follow(context, [1, 5, 10, 20, 40, 80])
  check("health", [...(await data(context, one("chicken"), "Health")), ...(await data(context, one("zombie"), "Health"))])
  check("seen", rides(player))
})

test("jockey: the chicken lays no egg while it is one", async (context) => {
  const { scene, player, step, check } = context
  await arena(context, 7)
  await scene.spawn("chicken", "-1.5 1 0.5", "{IsChickenJockey:1b,EggLayTime:5,NoAI:1b,Passengers:[{id:zombie,IsBaby:1b,NoAI:1b}]}", { seed: "1" })
  await scene.spawn("chicken", "1.5 1 0.5", "{EggLayTime:5,NoAI:1b,Passengers:[{id:zombie,IsBaby:1b,NoAI:1b}]}", { seed: "1" })
  await scene.spawn("chicken", "1.5 1 2.5", "{IsChickenJockey:1b,EggLayTime:5,NoAI:1b}", { seed: "1" })
  await step(12)
  check("data", await answers(context, ["execute as @e[type=chicken] run data get entity @s EggLayTime"]))
  check("seen", player.saw("entity").flatMap((probe: any) => (probe.change === "appear" && probe.type === "item" ? [probe.tick] : [])))
  check("sounds", sounds(player))
  check("their sources", await sources(context))
})

const DEATHS = {
  "the rider": "zombie",
  "the chicken of a jockey": "chicken",
}

for (const [name, kind] of Object.entries(DEATHS)) {
  test(`jockey: ${name} dies by a player`, async (context) => {
    const { scene, player, step, check } = context
    await arena(context, 9)
    await player.command("gamerule mob_drops true")
    await player.command("random reset minecraft:entities/zombie 1")
    await player.command("random reset minecraft:entities/chicken 1")
    await player.command("gamemode survival")
    await player.moveTo("0.5 1 0.5", { yaw: 0, pitch: 0, ground: true })
    await scene.spawn("chicken", "0.5 1 2.5", jockey(",NoAI:1b", ",NoAI:1b"), { seed: "1" })
    await step(2)
    await player.command(`damage ${one(kind)} 100 minecraft:player_attack by @s`)
    await step(2)
    check("at once", await places(context))
    check("their sources", await sources(context))
    await step(80)
    check("later", await places(context))
    check("experience", player.saw("experience").at(-1)?.points ?? 0)
    check("seen", rides(player).filter((probe: any) => probe.change !== "move"))
  })
}
