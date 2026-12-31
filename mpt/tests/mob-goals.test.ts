import { type Context, type Player, test } from "mpt"
import { CANNOT_WALK, night } from "./data/mobs.ts"

const seeded = { seed: "1" }

const seenOf = (player: Player, mob: string, ...changes: string[]) =>
  player.saw("entity").filter((probe) => probe.entity === mob && changes.includes(probe.change))

/** When it is hurt, burns or dies, and what it shows about itself. */
const life = (player: Player, mob: string) => seenOf(player, mob, "state", "flags", "hurt", "event", "disappear")

const meadow = async ({ scene }: Context) => {
  await scene.floor("dirt", { size: 25, y: -1 })
  await scene.floor("grass_block", { size: 25 })
}

/** With this seed a young sheep starts to eat within ten ticks. */
const EATS_SOON = "8"

for (const [name, plant, rule] of [
  ["grass becomes dirt", "", ""], ["a plant", "short_grass", ""], ["without mob_griefing", "", "mob_griefing false"],
] as const) {
  test(`entity: a shorn sheep eats (${name})`, async (context) => {
    const { scene, player, step, check } = context
    await meadow(context)
    if (plant) await scene.floor(plant, { size: 25, y: 1 })
    if (rule) await player.command(`gamerule ${rule}`)
    await player.moveTo("-0.5 9 -0.5")
    const sheep = await scene.spawn("sheep", "0.5 1 0.5", "{Sheared:1b,Age:-24000}", { seed: EATS_SOON })
    await step(90)
    check("the sheep", seenOf(player, sheep, "state", "event"))
    check("where it ate", around(player, sheep))
  })
}

test("entity: a grown sheep eats and has wool again", async (context) => {
  const { scene, player, step, check } = context
  await meadow(context)
  await player.moveTo("-0.5 9 -0.5")
  const sheep = await scene.spawn("sheep", "-0.5 1 -0.5", "{Sheared:1b}", { seed: "19" })
  await step(110)
  check("the sheep", seenOf(player, sheep, "state", "event"))
  check("under it", player.block("-1 0 -1"))
})

/** The block that a mob stands on, and the one at its feet. */
function around(player: Player, mob: string): (string | null)[] {
  const [x, , z] = player.entity(mob)!.pos.split(" ").map((value) => Math.floor(Number(value)))
  return [player.block(`${x} 0 ${z}`), player.block(`${x} 1 ${z}`)]
}

const ground = ({ scene }: Context) => scene.floor("stone", { size: 9 })

for (const [name, at, data, extra] of [
  ["in the open", "2.5 1 2.5", "", {}],
  ["under a roof", "2.5 1 2.5", "", { "2 4 2": "stone" }],
  ["in water", "2.5 1 2.5", "", { "2 1 2": "water", "2 2 2": "water", "1 1..2 2": "stone", "3 1..2 2": "stone", "2 1..2 1": "stone", "2 1..2 3": "stone" }],
  ["with a helmet", "2.5 1 2.5", ',equipment:{head:{id:"iron_helmet"}}', {}],
] as const) {
  test(`entity: a zombie by day (${name})`, async (context) => {
    const { scene, player, step, check } = context
    await ground(context)
    const blocks: Record<string, string> = {}
    for (const [area, state] of Object.entries(extra as Record<string, string>)) {
      const [x, y, z] = area.split(" ") as [string, string, string]
      for (const level of y === "1..2" ? ["1", "2"] : [y]) blocks[`${x} ${level} ${z}`] = state
    }
    await scene.place(blocks)
    await player.moveTo("-0.5 3 -0.5")
    const zombie = await scene.spawn("zombie", at, `{${CANNOT_WALK}${data}}`, seeded)
    await step(200)
    check("the zombie", life(player, zombie))
  })
}

/** A player who is hurt by nothing else and does not heal. */
async function prey({ player, step }: Context, at: string, difficulty: string): Promise<void> {
  await player.command(`difficulty ${difficulty}`)
  await player.command("gamemode survival")
  await player.command("gamerule natural_health_regeneration false")
  await player.moveTo(at, { yaw: 90, pitch: 0, ground: true })
  await step(1)
}

/** Whether full health is told at the start depends on what the player had before. */
const health = (player: Player) => player.saw("health").flatMap(({ tick, health }) => (health < 20 ? [`${tick} ${health}`] : []))

for (const difficulty of ["easy", "normal", "hard"]) {
  test(`entity: a zombie hits a player (${difficulty})`, async (context) => {
    const { scene, player, step, check } = context
    await ground(context)
    await night(context)
    await prey(context, "2.5 1 0.5", difficulty)
    const zombie = await scene.spawn("zombie", "0.5 1 0.5", "{}", seeded)
    await step(90)
    check("health", health(player))
    check("hurt", seenOf(player, player.name, "hurt"))
    check("the zombie", seenOf(player, zombie, "state", "swing"))
  })
}

test("entity: a zombie raises its arms and lowers them", async (context) => {
  const { scene, player, step, check } = context
  await scene.floor("stone", { size: 25 })
  await night(context)
  await prey(context, "6.5 1 0.5", "easy")
  const zombie = await scene.spawn("zombie", "0.5 1 0.5", "{}", seeded)
  await step(40)
  await player.command("gamemode creative")
  await step(60)
  check("the arms", seenOf(player, zombie, "state"))
})

for (const kind of ["villager", "iron_golem"]) {
  test(`entity: a zombie attacks another mob (${kind})`, async (context) => {
    const { scene, player, step, check } = context
    await ground(context)
    await night(context)
    await player.moveTo("-0.5 6 -0.5")
    const other = await scene.spawn(kind, "3.5 1 0.5", "{NoAI:1b}")
    const zombie = await scene.spawn("zombie", "0.5 1 0.5", "{}", seeded)
    await step(90)
    check("the other", seenOf(player, other, "hurt", "state"))
    check("the zombie", seenOf(player, zombie, "state", "swing"))
  })
}

for (const difficulty of ["hard", "normal"]) {
  test(`entity: a zombie that can break doors is at a door (${difficulty})`, async (context) => {
    const { scene, player, step, check } = context
    await ground(context)
    // The zombie has to see whom it wants, so there is a window beside the door.
    const walls: Record<string, string> = {}
    for (const y of [1, 2, 3]) {
      for (let x = -1; x <= 5; x++) for (const z of [-1, 2]) walls[`${x} ${y} ${z}`] = "stone"
      for (const z of [0, 1]) walls[`-1 ${y} ${z}`] = walls[`5 ${y} ${z}`] = "stone"
    }
    Object.assign(walls, { "2 3 0": "stone", "2 3 1": "stone", "2 1 1": "stone" })
    await scene.place({ ...walls, "2 1 0": "oak_door[facing=east,half=lower]", "2 2 0": "oak_door[facing=east,half=upper]" })
    await night(context)
    await player.command(`difficulty ${difficulty}`)
    await player.moveTo("-0.5 6 -2.5")
    await scene.spawn("villager", "4.5 1 1.5", "{NoAI:1b}")
    await scene.spawn("zombie", "0.5 1 1.5", "{CanBreakDoors:1b}", seeded)
    await step(400)
    check("the door", [player.block("2 1 0"), player.block("2 2 0")])
    check("the breaking", [...player.saw("cracks").map(({ tick, stage }) => `${tick} ${stage ?? "gone"}`), ...player.saw("effect").map(({ tick, effect }) => `${tick} ${effect}`)])
  })
}
