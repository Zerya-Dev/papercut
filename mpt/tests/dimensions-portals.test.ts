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

const world = (scene: string): string => {
  const [x, y, z] = scene.split(" ").map(Number) as [number, number, number]
  return `${x + 1} ${y + 64} ${z + 1}`
}

const fire = (player: Player, frame: Frame, dimension = "overworld") => player.command(`execute in ${dimension} run setblock ${world(cell(frame, 1, 1))} fire`)

async function solid(context: Context, from: [number, number, number], to: [number, number, number], dimension: string): Promise<Record<string, string>> {
  const found: Record<string, string> = {}
  for (let y = from[1]; y <= to[1]; y++) {
    for (let z = from[2]; z <= to[2]; z++) {
      for (let x = from[0]; x <= to[0]; x++) {
        const state = await context.server.block(`${x} ${y} ${z}`, { in: dimension })
        if (!state.endsWith("air")) found[`${x} ${y} ${z}`] = state
      }
    }
  }
  return found
}

async function hold(context: Context, player: Player, dimension = "the_nether"): Promise<void> {
  await player.command(`execute in ${dimension} run forceload add -16 -16 16 16`)
  await context.step(20)
}

const inside = async (context: Context, type: string | undefined, dimension: string) =>
  (await context.server.entities(type, { in: dimension })).map(({ type, pos, velocity, yaw, pitch, vehicle }) => ({ type, pos, velocity, yaw, pitch, rides: vehicle !== undefined }))

async function ticksUntil(context: Context, done: () => boolean, max = 130): Promise<number> {
  for (let ticks = 0; ticks < max; ticks++) {
    if (done()) return ticks
    await context.step()
  }
  return -1
}

const stone = '{Item:{id:"minecraft:stone",count:1},NoGravity:1b,PickupDelay:32767}'

test("portals: fire lights a frame of obsidian along either axis, with or without corners", there, async (context) => {
  const { scene, server, player, step, check } = context
  const frames: Frame[] = [{}, { at: [6, 0, 0], axis: "z", corners: true }, { at: [-8, 0, 0], width: 3, height: 4 }]
  await scene.place(Object.assign({}, ...frames.map(obsidian)))
  await fire(player, frames[0]!)
  await fire(player, frames[1]!)
  await player.command(`setblock ${world(cell(frames[2]!, 2, 3))} fire`)
  await step(3)
  for (const [number, frame] of frames.entries()) check(`frame ${number}`, [await server.block(cell(frame, 1, 1)), await server.block(cell(frame, frame.width ?? 2, frame.height ?? 3))])
  check("sounds", player.saw("sound"))
})

test("portals: the inside is 2 to 21 wide and 3 to 21 high, empty but for fire, in a frame of obsidian alone", there, async (context) => {
  const { scene, server, player, step, check } = context
  const frames: Record<string, Frame> = {
    narrow: { at: [0, 0, 0], width: 1 },
    low: { at: [0, 0, 3], height: 2 },
    crying: { at: [0, 0, 6], of: "crying_obsidian" },
    torch: { at: [0, 0, 9] },
    widest: { at: [-24, 0, 12], width: 21 },
    "too wide": { at: [-24, 0, 15], width: 22 },
    highest: { at: [8, 0, 0], height: 21 },
    "too high": { at: [8, 0, 3], height: 22 },
    open: { at: [0, 0, -3] },
  }
  const blocks = Object.assign({}, ...Object.values(frames).map(obsidian))
  blocks[cell(frames.torch!, 2, 1)] = "torch"
  delete blocks[cell(frames.open!, 1, 4)]
  await scene.place(blocks)
  for (const frame of Object.values(frames)) await fire(player, frame)
  await step(3)
  for (const [name, frame] of Object.entries(frames)) check(name, await server.block(cell(frame, 1, 1)))
  check("far corners", [await server.block(cell(frames.widest!, 21, 3)), await server.block(cell(frames.highest!, 2, 21))])
})

test("portals: flint and steel lights a frame in the overworld and the nether, in the end the fire stays fire", there, async (context) => {
  const { scene, server, player, step, check } = context
  await scene.floor("stone", { size: 3, y: -1 })
  await scene.place(obsidian())
  await scene.place(obsidian(), { in: "the_nether" })
  await scene.place(obsidian(), { in: "the_end" })
  await hold(context, player)
  await hold(context, player, "the_end")
  await player.command("tp @s 2.5 64 3.5 180 20")
  await player.hold("flint_and_steel")
  await step(10)
  await player.use("1 0 0", { face: "up" })
  await step(3)
  check("overworld", [await server.block("1 1 0"), await server.block("2 3 0")])
  // The pitch is drawn from a random source that no test can seed.
  check("sounds", player.saw("sound").map(({ sound, source, volume, pos }) => ({ sound, source, volume, pos })))
  await fire(player, {}, "the_nether")
  await fire(player, {}, "the_end")
  await step(3)
  check("nether", await server.block("1 1 0", { in: "the_nether" }))
  check("end", await server.block("1 1 0", { in: "the_end" }))
})

test("portals: a portal goes out when its frame or one of its blocks goes, not for a corner or a block beside it", there, async (context) => {
  const { scene, server, player, step, check } = context
  const frames: Frame[] = [{ corners: true }, { at: [0, 0, 4] }, { at: [6, 0, 0], axis: "z", width: 3 }]
  await scene.place(Object.assign({}, ...frames.map(lit)))
  await step(2)
  await player.command(`setblock ${world("0 0 0")} air`)
  await player.command(`setblock ${world("1 1 1")} stone`)
  await player.command(`setblock ${world("1 1 -1")} stone`)
  await player.command(`setblock ${world("1 1 1")} air`)
  await step(3)
  check("corner and neighbours", [await server.block("1 1 0"), await server.block("2 3 0")])
  await player.command(`setblock ${world("0 2 0")} air`)
  await player.command(`setblock ${world(cell(frames[1]!, 2, 2))} air`)
  await player.command(`setblock ${world(cell(frames[2]!, 2, 2))} stone`)
  await step(1)
  check("after one tick", [await server.block("1 1 0"), await server.block("2 3 0"), await server.block(cell(frames[1]!, 1, 1)), await server.block(cell(frames[2]!, 1, 1)), await server.block(cell(frames[2]!, 3, 3))])
  await step(3)
  check("effects", player.saw("effect"))
  check("seen", [player.block("1 1 0"), player.block("2 3 0"), player.block(cell(frames[2]!, 3, 3))])
})

test("portals: a creative player goes at once, and a portal is built where there is none", there, async (context) => {
  const { scene, player, step, check } = context
  await scene.floor("stone", { size: 3, y: -1 })
  await scene.place(lit())
  await player.command("gamemode creative")
  await player.command("tp @s 1.5 64 3.5 30 10")
  await step(10)
  await player.command("tp @s 2.3 65 1.6 30 10")
  check("ticks", await ticksUntil(context, () => player.dimension() === "the_nether"))
  await step(10)
  for (const what of ["Pos", "Rotation", "Motion", "PortalCooldown"]) await player.command(`data get entity @s ${what}`)
  await step(3)
  check("answers", player.messages())
  check("passing", player.saw("dimension"))
  check("sounds", player.saw("sound", "effect"))
  check("built", await solid(context, [-4, 3, -4], [3, 12, 3], "the_nether"))
})

test("portals: a player in survival waits 80 ticks, and time out of the portal counts back fourfold", there, async (context) => {
  const { scene, player, step, check } = context
  await scene.floor("stone", { size: 3, y: -1 })
  await scene.place(lit())
  await player.command("gamemode survival")
  await player.command("tp @s 1.5 64 3.5")
  await step(10)
  await player.command("tp @s 2.5 65 1.5")
  await step(40)
  await player.command("tp @s 1.5 64 3.5")
  await step(5)
  await player.command("tp @s 2.5 65 1.5")
  check("ticks after coming back", await ticksUntil(context, () => player.dimension() === "the_nether"))
  check("health", player.health)
})

test("portals: the two delay rules set how long players wait", there, async (context) => {
  const { scene, player, step, check } = context
  await scene.floor("stone", { size: 3, y: -1 })
  await scene.place(lit())
  await player.command("gamerule players_nether_portal_default_delay 5")
  await player.command("gamerule players_nether_portal_creative_delay 12")
  await player.command("gamemode creative")
  await player.command("tp @s 1.5 64 3.5")
  await step(10)
  await player.command("tp @s 2.5 65 1.5")
  check("creative", await ticksUntil(context, () => player.dimension() === "the_nether"))
  await step(10)
  await player.command("execute in overworld run tp @s 1.5 64 3.5")
  // The wait after a change of dimension runs out only once the server has the player's answer, which goes with the next command.
  await step(1)
  await player.command("gamemode survival")
  await step(20)
  await player.command("tp @s 2.5 65 1.5")
  check("survival", await ticksUntil(context, () => player.dimension() === "the_nether"))
})

test("portals: entities go at once to a portal that is built for the first of them", there, async (context) => {
  const { scene, server, player, step, check } = context
  await scene.place(lit())
  await hold(context, player)
  await player.command("tp @s 1.5 66 8.5")
  await step(5)
  await scene.spawn("item", "1.3 1.2 0.5", stone, { seed: "1" })
  await scene.spawn("armor_stand", "1.8 1 0.6", "{NoGravity:1b,Rotation:[70f,0f]}", { seed: "2" })
  await scene.spawn("pig", "2.5 1 0.4", "{NoAI:1b,NoGravity:1b,Rotation:[20f,15f]}", { seed: "3" })
  await step(1)
  check("after one tick", { there: await inside(context, undefined, "the_nether"), here: await inside(context, "pig", "overworld") })
  await step(1)
  check("after two ticks", await inside(context, undefined, "the_nether"))
  await step(5)
  check("after seven", await inside(context, undefined, "the_nether"))
  for (const type of ["item", "pig"]) await player.command(`execute in the_nether run data get entity @e[type=${type},limit=1] PortalCooldown`)
  check("a stand without gravity stays", await inside(context, "armor_stand", "overworld"))
  await step(2)
  check("answers", player.messages())
  check("built", await solid(context, [-4, 3, -4], [3, 12, 3], "the_nether"))
  check("seen", player.saw("sound", "effect"))
  check("source", await server.block("1 1 0"))
})

test("portals: the place inside the portal, the speed and the look turn with the portal on the other side", there, async (context) => {
  const { scene, player, step, check } = context
  await scene.place(lit())
  await scene.place(lit({ at: [-1, 4, -2], axis: "z", width: 3, height: 4 }), { in: "the_nether" })
  await hold(context, player)
  await player.command("tp @s 1.5 66 8.5")
  await step(5)
  await scene.spawn("item", "1.3 1.7 0.5", '{Item:{id:"minecraft:stone",count:1},NoGravity:1b,PickupDelay:32767,Motion:[0.1d,0.05d,0.02d]}', { seed: "1" })
  await scene.spawn("pig", "2.6 2 0.65", "{NoAI:1b,NoGravity:1b,Rotation:[70f,0f]}", { seed: "2" })
  await step(3)
  check("arrived", await inside(context, undefined, "the_nether"))
  await step(10)
  check("later", await inside(context, undefined, "the_nether"))
})

for (const axis of ["x", "z"] as const) {
  for (const up of [0.4, 1]) {
    test(`portals: along ${axis}, ${up} above the sill, into a taller portal`, there, async (context) => {
      const { scene, player, step, check } = context
      await scene.place(lit())
      await scene.place(lit({ at: [-1, 4, -1], axis, width: 3, height: 4 }), { in: "the_nether" })
      await hold(context, player)
      await player.command("gamemode creative")
      await player.command("tp @s 2.7 66 8.5")
      await step(5)
      await scene.spawn("pig", `1.7 ${1 + up} 0.5`, "{NoAI:1b,NoGravity:1b}", { seed: "1" })
      await step(4)
      check("pig", await inside(context, "pig", "the_nether"))
      await player.command("kill @e[type=pig]")
      await player.command(`tp @s 2.7 ${65 + up} 1.5`)
      check("ticks", await ticksUntil(context, () => player.dimension() === "the_nether", 30))
      const asked = player.messages().length
      for (const what of ["Pos", "Rotation"]) await player.command(`data get entity @s ${what}`)
      await step(2)
      check("player", player.messages().slice(asked))
    })
  }
}

test("portals: what arrives in a portal stays in it, and goes back only after it has been out", there, async (context) => {
  const { scene, player, step, check } = context
  await scene.floor("stone", { size: 3, y: -1 })
  await scene.place(lit())
  await scene.place(lit({ at: [-1, 4, -1] }), { in: "the_nether" })
  await hold(context, player)
  await player.command("gamemode creative")
  await player.command("tp @s 2.5 65 1.5")
  check("there", await ticksUntil(context, () => player.dimension() === "the_nether"))
  await step(40)
  check("stays", player.dimension())
  await player.command("tp @s ~ ~ ~4")
  await step(5)
  await player.command("tp @s ~ ~ ~-4")
  check("back after 5 ticks out", await ticksUntil(context, () => player.dimension() === "overworld", 30))
  await player.command("tp @s ~ ~ ~4")
  await step(15)
  await player.command("tp @s ~ ~ ~-4")
  check("back after 15 ticks out", await ticksUntil(context, () => player.dimension() === "overworld", 30))
})

test("portals: the portal taken is the nearest within 16 blocks of the place divided by eight", there, async (context) => {
  const { scene, player, step, check } = context
  await scene.place(lit())
  await scene.place(lit({ at: [9, 1, -1] }), { in: "the_nether" })
  await scene.place(lit({ at: [-13, 1, -1] }), { in: "the_nether" })
  await scene.place(lit({ at: [-1, 12, -1] }), { in: "the_nether" })
  await hold(context, player)
  await scene.spawn("item", "1.5 1.2 0.5", stone, { seed: "1" })
  await step(5)
  check("arrived", await inside(context, "item", "the_nether"))
})

test("portals: on a floor in the nether the new portal stands on it", there, async (context) => {
  const { scene, player, step, check } = context
  await scene.place(lit())
  const floor: Record<string, string> = {}
  for (let x = -6; x <= 4; x++) for (let z = -6; z <= 4; z++) floor[`${x} -10 ${z}`] = "netherrack"
  await scene.place(floor, { in: "the_nether" })
  await hold(context, player)
  await scene.spawn("item", "1.5 1.2 0.5", stone, { seed: "1" })
  await step(5)
  check("arrived", await inside(context, "item", "the_nether"))
  check("built", await solid(context, [-5, -10, -5], [3, -4, 3], "the_nether"))
})

test("portals: projectiles go through, keeping their flight", there, async (context) => {
  const { scene, player, step, check } = context
  await scene.place(lit())
  await scene.place(lit({ at: [-1, 1, -1] }), { in: "the_nether" })
  await hold(context, player)
  await player.command("tp @s 1.5 66 8.5")
  await step(5)
  await scene.spawn("snowball", "1.3 2.2 1.3", "{Motion:[0d,0d,-0.5d]}", { seed: "1" })
  await scene.spawn("arrow", "1.7 2.5 1.6", "{Motion:[0.02d,0.01d,-0.6d]}", { seed: "2" })
  for (let tick = 1; tick <= 6; tick++) {
    await step()
    check(`tick ${tick}`, { here: await inside(context, undefined, "overworld"), there: await inside(context, undefined, "the_nether") })
  }
})

test("portals: a mount takes its rider through", there, async (context) => {
  const { scene, player, step, check } = context
  await scene.floor("stone", { size: 3, y: -1 })
  await scene.place(lit({ width: 3, height: 4 }))
  await hold(context, player)
  await player.command("gamemode creative")
  await player.command(`summon pig 1.5 64 4.5 {NoAI:1b,NoGravity:1b,Tags:["mine"]}`)
  await player.command("tp @s 1.5 64 4.5")
  await step(10)
  await player.command("ride @s mount @e[tag=mine,limit=1]")
  await step(3)
  await player.command("tp @e[tag=mine] 3.5 65 1.5")
  check("ticks", await ticksUntil(context, () => player.dimension() === "the_nether", 30))
  await step(10)
  check("pig", await inside(context, "pig", "the_nether"))
  await player.command("data get entity @s RootVehicle.Entity.id")
  await player.command("data get entity @s PortalCooldown")
  await step(3)
  check("passing", player.saw("dimension"))
  check("answers", player.messages())
})

test("portals: the chunks at the portal that something came out of stay alive for 300 ticks", there, async (context) => {
  const { scene, step, check } = context
  await scene.place(lit())
  await scene.spawn("item", "1.5 1.2 0.5", stone, { seed: "1" })
  await step(5)
  let total = 0
  for (const ticks of [100, 250, 100, 300]) {
    await step(ticks)
    total += ticks
    check(`${total} ticks on`, (await inside(context, "item", "the_nether")).length)
  }
})

test("portals: what falls or lies there keeps its place between the sides, the living and vehicles do not", there, async (context) => {
  const { scene, player, step, check } = context
  await scene.place(lit())
  await scene.place(lit({ at: [-1, 4, -2], axis: "z", width: 3, height: 4 }), { in: "the_nether" })
  await hold(context, player)
  await player.command("tp @s 1.5 66 8.5")
  await step(5)
  const kinds: [string, string][] = [["tnt", "fuse:200"], ["falling_block", 'BlockState:{Name:"minecraft:sand"},Time:1'], ["experience_orb", "Value:3"], ["minecart", "Rotation:[170f,0f]"], ["chicken", "NoAI:1b,EggLayTime:6000,Rotation:[170f,0f]"]]
  for (const [type, tag] of kinds) {
    await scene.spawn(type, "1.6 2 0.7", `{${tag},NoGravity:1b}`)
    await step(4)
    check(type, (await inside(context, type, "the_nether")).map(({ pos, velocity }) => ({ pos, velocity })))
    await player.command(`execute in the_nether run kill @e[type=${type}]`)
    await step(2)
  }
})
