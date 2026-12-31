import { test, type Context, type Player } from "mpt"

const there = { dimensions: true }

type Axis = "x" | "z"

interface Frame {
  at?: [number, number, number]
  axis?: Axis
  width?: number
  height?: number
  of?: string
  corners?: boolean
}

const cell = (frame: Frame, along: number, up: number): string => {
  const [x, y, z] = frame.at ?? [0, 0, 0]
  return (frame.axis ?? "x") === "x" ? `${x + along} ${y + up} ${z}` : `${x} ${y + up} ${z + along}`
}

/** "0 0 0" of a frame is its lower corner block, so the inside starts one along and one up. */
function obsidian(frame: Frame = {}): Record<string, string> {
  const { width = 2, height = 3, of = "obsidian", corners = false } = frame
  const blocks: Record<string, string> = {}
  for (let along = 0; along <= width + 1; along++) {
    for (let up = 0; up <= height + 1; up++) {
      const sides = Number(along === 0 || along === width + 1) + Number(up === 0 || up === height + 1)
      if (sides === 1 || (sides === 2 && corners)) blocks[cell(frame, along, up)] = of
    }
  }
  return blocks
}

function lit(frame: Frame = {}): Record<string, string> {
  const { width = 2, height = 3 } = frame
  const blocks = obsidian(frame)
  for (let along = 1; along <= width; along++) {
    for (let up = 1; up <= height; up++) blocks[cell(frame, along, up)] = `nether_portal[axis=${frame.axis ?? "x"}]`
  }
  return blocks
}

async function hold(context: Context, player: Player, dimension = "the_nether"): Promise<void> {
  await player.command(`execute in ${dimension} run forceload add -16 -16 16 16`)
  await context.step(20)
}

const inside = async (context: Context, type: string | undefined, dimension: string) =>
  (await context.server.entities(type, { in: dimension })).map(({ type, pos, velocity, yaw, pitch, vehicle }) => ({ type, pos, velocity, yaw, pitch, rides: vehicle !== undefined }))

const stone = '{Item:{id:"minecraft:stone",count:1},NoGravity:1b,PickupDelay:32767}'

const two = { dimensions: true, players: ["Alice", "Bob"] as const }

async function throwUp(context: Context, player: Player): Promise<void> {
  await player.command("tp @s 1.5 64 2.5 180 -90")
  await context.step(10)
  await player.useAhead(1)
  await context.step(1)
}

async function ticksUntil(context: Context, done: () => boolean, max = 130): Promise<number> {
  for (let ticks = 0; ticks < max; ticks++) {
    if (done()) return ticks
    await context.step()
  }
  return -1
}

test("portals edges: the other player hears and sees the one who goes, and two go in the same tick to one new portal", two, async (context) => {
  const { scene, players: { Alice, Bob }, step, check } = context
  await scene.floor("stone", { size: 3, y: -1 })
  await scene.place(lit())
  await hold(context, Alice)
  await Alice.command("gamemode creative Alice")
  await Alice.command("gamemode creative Bob")
  await Alice.command("tp Alice 1.5 64 3.5")
  await Alice.command("tp Bob 2.5 64 4.5")
  await step(10)
  await Alice.command("tp Alice 2.5 65 1.5")
  await step(5)
  check("Bob sees", { saw: Bob.saw("sound", "effect", "dimension"), entities: Bob.entities() })
  await Alice.command("tp Bob 2.5 65 1.5")
  await step(5)
  check("both", { Alice: Alice.dimension(), Bob: Bob.dimension(), places: await inside(context, "player", "the_nether") })
})

test("portals edges: an item and a pig that stay in the portal they came out of never wait long enough to go back", there, async (context) => {
  const { scene, player, step, check } = context
  await scene.place(lit())
  await scene.place(lit({ at: [-1, 4, -1] }), { in: "the_nether" })
  await hold(context, player)
  await scene.spawn("item", "1.3 1.2 0.5", stone, { seed: "1" })
  await scene.spawn("pig", "2.5 1 0.5", "{NoAI:1b,NoGravity:1b}", { seed: "2" })
  await step(400)
  check("there", await inside(context, undefined, "the_nether"))
  for (const type of ["item", "pig"]) await player.command(`execute in the_nether run data get entity @e[type=${type},limit=1] PortalCooldown`)
  await step(2)
  check("answers", player.messages())
})

test("end: a flying pearl is saved with its thrower and lands after a restart", there, async (context) => {
  const { scene, server, player, step, check } = context
  await scene.floor("stone", { size: 9, y: -1 })
  await hold(context, player, "overworld")
  await player.command("difficulty peaceful")
  await player.command("gamemode survival")
  await player.command("give @s ender_pearl")
  await throwUp(context, player)
  check("thrown", (await server.entities("ender_pearl")).length)
  await server.restart()
  await step(5)
  check("before the thrower is back", (await server.entities("ender_pearl")).length)
  await player.join()
  await step(5)
  check("after the thrower is back", (await server.entities("ender_pearl")).length)
  await step(200)
  check("landed", (await server.entities("ender_pearl")).length)
  check("seen", player.saw("health").map(({ health }) => health))
  check("health", player.health)
})

test("portals edges: a delay of nothing takes a player in the first tick, and the largest one never does", there, async (context) => {
  const { scene, player, step, check } = context
  await scene.floor("stone", { size: 3, y: -1 })
  await scene.place(lit())
  await player.command("gamerule players_nether_portal_default_delay 2147483647")
  await player.command("gamerule players_nether_portal_creative_delay 0")
  await player.command("gamemode survival")
  await player.command("tp @s 1.5 64 3.5")
  await step(10)
  await player.command("tp @s 2.5 65 1.5")
  check("largest", await ticksUntil(context, () => player.dimension() === "the_nether"))
  await player.command("gamemode creative")
  check("nothing, after waiting there", await ticksUntil(context, () => player.dimension() === "the_nether", 10))
})

test("portals edges: a pearl goes through a portal and takes its thrower after it", there, async (context) => {
  const { scene, player, step, check } = context
  await scene.floor("stone", { size: 4, y: -1 })
  await scene.place(lit({ width: 3 }))
  const floor: Record<string, string> = {}
  for (let x = -6; x <= 6; x++) for (let z = -12; z <= 6; z++) floor[`${x} -1 ${z}`] = "netherrack"
  for (let x = -6; x <= 6; x++) for (let y = 0; y <= 6; y++) floor[`${x} ${y} -6`] = "netherrack"
  await scene.place(floor, { in: "the_nether" })
  await scene.place(lit({ at: [-1, 0, -1], width: 3 }), { in: "the_nether" })
  await hold(context, player)
  await player.command("gamerule spawn_monsters false")
  await player.command("gamemode survival")
  await player.command("tp @s 2.5 64 4.5 180 0")
  await step(10)
  await player.command("give @s ender_pearl")
  await step(3)
  await player.useAhead(1)
  // Where the pearl flies is drawn from a random source that no test can seed, so only the outcome is checked.
  await ticksUntil(context, () => player.dimension() === "the_nether", 60)
  await step(5)
  check("thrower", { dimension: player.dimension(), health: player.health })
  check("passing", player.saw("dimension").map(({ dimension }) => dimension))
})
