import { test, type Context, type Player } from "mpt"
import { data, rides } from "./data/riding.ts"
import { strip } from "./data/vehicles.ts"

const there = { dimensions: true }

/** A lit portal with a floor before and behind it. Its opening begins at the corner. */
function portal([x, y, z]: [number, number, number], axis: "x" | "z", width: number, height: number): Record<string, string> {
  const blocks: Record<string, string> = {}
  for (let along = -1; along <= width; along++) {
    for (let up = -1; up <= height; up++) {
      const isFrame = along < 0 || along === width || up < 0 || up === height
      const at = axis === "x" ? `${x + along} ${y + up} ${z}` : `${x} ${y + up} ${z + along}`
      blocks[at] = isFrame ? "obsidian" : `nether_portal[axis=${axis}]`
    }
  }
  return blocks
}

/** Along the other axis, wider and higher than the one at home. */
async function bothPortals({ scene }: Context): Promise<void> {
  await scene.place({ ...strip("stone", [-1, -4], [5, 6]), ...portal([1, 1, 0], "x", 2, 3) })
  await scene.place({ ...strip("stone", [-5, -4], [5, 5], 4), ...portal([0, 5, -1], "z", 3, 4) }, { in: "the_nether" })
}

const wayDown = { "0 0 0": "end_portal", "1 0 0": "end_portal", "2 0 0": "end_portal", "0 0 1": "end_portal", "1 0 1": "end_portal", "2 0 1": "end_portal", "0 0 2": "end_portal", "1 0 2": "end_portal", "2 0 2": "end_portal" }

async function hold({ step }: Context, player: Player, dimension: "the_nether" | "the_end"): Promise<void> {
  await player.command(`execute in ${dimension} run forceload add -16 -16 16 16`)
  if (dimension === "the_end") await player.command("execute in the_end run forceload add 90 -10 110 10")
  await step(20)
}

const inside = async ({ server }: Context, dimension: string) => {
  const all = await server.entities(undefined, { in: dimension })
  const types = new Map(all.map(({ id, type }) => [id, type]))
  return all.map(({ type, pos, velocity, yaw, pitch, vehicle }) => ({ type, pos, velocity: type === "player" ? undefined : velocity, yaw, pitch, on: vehicle === undefined ? undefined : types.get(vehicle) }))
}

async function follow(context: Context, ticks: number, dimension: string): Promise<void> {
  for (let tick = 1; tick <= ticks; tick++) {
    await context.step()
    context.check(`tick ${tick}`, { here: await inside(context, "overworld"), there: await inside(context, dimension) })
  }
}

const rest = (context: Context, type: string) => data(context, `@e[type=${type},limit=1]`, "PortalCooldown")

test("portal vehicles: an empty boat slides through and turns with the portal", there, async (context) => {
  const { scene, player, step, check } = context
  await bothPortals(context)
  await hold(context, player, "the_nether")
  await player.command("tp @s 2 65 12.5")
  await step(5)
  await scene.spawn("oak_boat", "2.1 1 1.6", "{Motion:[0.02d,0d,-0.4d],Rotation:[170f,0f]}")
  await follow(context, 12, "the_nether")
  check("rest", await rest(context, "oak_boat"))
})

test("portal vehicles: a boat rests for 10 ticks, which count only out of the portal", there, async (context) => {
  const { scene, player, step, check } = context
  await bothPortals(context)
  await hold(context, player, "the_nether")
  await player.command("tp @s 2 65 12.5")
  await step(5)
  await scene.spawn("oak_boat", "2 1 0.5", "{NoGravity:1b}")
  const move = (where: string) => player.command(`execute in the_nether run tp @e[type=oak_boat] ${where}`)
  const where = async () => ({ here: (await inside(context, "overworld")).length, there: (await inside(context, "the_nether")).length, rest: await rest(context, "oak_boat") })
  await step(3)
  check("arrived", await where())
  await step(15)
  check("stays", await where())
  await move("4.5 69 1.5")
  await step(5)
  check("out for 5 ticks", await where())
  await move("1.5 69 1.5")
  await step(5)
  check("in too early", await where())
  await move("4.5 69 1.5")
  await step(12)
  check("out for 12 ticks", await where())
  await move("1.5 69 1.5")
  await step(3)
  check("in again", await where())
})

test("portal vehicles: a boat takes a pig and a chicken through, who sit in it again", there, async (context) => {
  const { scene, player, step, check } = context
  await bothPortals(context)
  await hold(context, player, "the_nether")
  await player.command("tp @s 2 65 12.5")
  await step(5)
  await scene.spawn("oak_boat", "2 1 3.5", "{Rotation:[180f,0f]}")
  await scene.spawn("pig", "1.6 1 5.5", "{NoAI:1b}", { seed: "1" })
  await scene.spawn("chicken", "2.6 1 5.5", "{NoAI:1b,EggLayTime:6000}", { seed: "2" })
  await step(2)
  await player.command("ride @e[type=pig,limit=1] mount @e[type=oak_boat,limit=1]")
  await player.command("ride @e[type=chicken,limit=1] mount @e[type=oak_boat,limit=1]")
  await step(3)
  await player.command("tp @e[type=oak_boat] 3 65 1.5")
  await follow(context, 8, "the_nether")
  for (const type of ["oak_boat", "pig", "chicken"]) check(`rest of the ${type}`, await rest(context, type))
})

test("portal vehicles: a chest boat falls into the end portal with its things", there, async (context) => {
  const { scene, player, step, check } = context
  await scene.place(wayDown)
  await hold(context, player, "the_end")
  await player.command("tp @s 1.5 65 8.5")
  await step(5)
  await scene.spawn("oak_chest_boat", "1.5 2 1.5", '{Motion:[0.05d,0d,0.02d],Rotation:[30f,0f],Items:[{Slot:3b,id:"minecraft:diamond",count:5},{Slot:20b,id:"minecraft:iron_sword",count:1}]}')
  await follow(context, 12, "the_end")
  check("things", await data(context, "@e[type=oak_chest_boat,limit=1]", "Items", "PortalCooldown"))
  check("spilt", (await context.server.entities("item")).length)
})

test("portal vehicles: a player rows into the nether with a pig behind them", there, async (context) => {
  const { scene, player, step, check } = context
  await bothPortals(context)
  await hold(context, player, "the_nether")
  await player.command("tp @s 2 65 6.5 180 0")
  await step(5)
  await scene.spawn("oak_boat", "2 1 4.5", "{Rotation:[180f,0f]}")
  await scene.spawn("pig", "4.5 1 5.5", "{NoAI:1b}", { seed: "1" })
  await step(3)
  await player.interact("oak_boat")
  await step(2)
  await player.command("ride @e[type=pig,limit=1] mount @e[type=oak_boat,limit=1]")
  await step(3)
  const before = rides(player).length
  const passed = player.saw("dimension").length
  let ticks = 0
  for (let z = 4.2; player.dimension() === "overworld" && ticks < 100; ticks++) {
    if (z > 0.6) z -= 0.3
    await player.drive(`2 1 ${z.toFixed(2)}`, { yaw: 180, pitch: 0, ground: true })
    await step()
  }
  check("ticks", ticks)
  check("arrived", await inside(context, "the_nether"))
  await step(5)
  check("later", await inside(context, "the_nether"))
  check("passed", player.saw("dimension").length - passed)
  check("own way", rides(player).slice(before).filter((probe: any) => probe.entity === player.name))
  check("ridden", await data(context, "@s", "RootVehicle.Entity.id", "PortalCooldown"))
  check("rest", await rest(context, "oak_boat"))
})

test("portal vehicles: a player rows into the end, and only without them the boat finds back", there, async (context) => {
  const { scene, player, step, check } = context
  await scene.place({ ...strip("stone", [-1, 3], [3, 7]), ...wayDown })
  await hold(context, player, "the_end")
  await player.command("tp @s 1.5 65 7.5 180 0")
  await step(5)
  await scene.spawn("oak_boat", "1.5 1 5.5", "{Rotation:[180f,0f]}")
  await step(3)
  await player.interact("oak_boat")
  await step(3)
  let ticks = 0
  for (let z = 5.5; player.dimension() === "overworld" && ticks < 100; ticks++) {
    if (z > 1.5) z -= 0.4
    await player.drive(`1.5 ${z > 2.4 ? 1 : 0.6} ${z.toFixed(2)}`, { yaw: 180, pitch: 0, ground: z > 2.4 })
    await step()
  }
  check("ticks", ticks)
  await step(5)
  check("there", await inside(context, "the_end"))
  check("ridden", await data(context, "@s", "RootVehicle.Entity.id", "PortalCooldown"))
  await step(12)
  await player.command("execute in the_end run setblock 100 50 0 end_portal")
  await step(6)
  check("held back", { dimension: player.dimension(), there: await inside(context, "the_end"), rest: await rest(context, "oak_boat") })
  await player.command("execute in the_end run setblock 100 50 0 air")
  await player.command("ride @s dismount")
  await player.command("tp @s 97.5 49 3.5")
  await step(15)
  await player.command("execute in the_end run setblock 100 49 0 end_portal")
  await step(6)
  check("alone", { there: await inside(context, "the_end"), here: (await inside(context, "overworld")).map(({ type }) => type) })
})

/** Rails that lead north into the portal at home, and east out of the other one. */
async function rails({ scene }: Context): Promise<void> {
  await scene.place(Object.fromEntries([1, 2, 3, 4, 5].map((z) => [`1 1 ${z}`, "rail[shape=north_south]"])))
  await scene.place(Object.fromEntries([1, 2, 3, 4].map((x) => [`${x} 5 -1`, "rail[shape=east_west]"])), { in: "the_nether" })
}

test("portal vehicles: a chest cart rolls in on a rail and out on one that turns with the portal", there, async (context) => {
  const { scene, player, step, check } = context
  await bothPortals(context)
  await rails(context)
  await hold(context, player, "the_nether")
  await player.command("tp @s 4 65 12.5")
  await step(5)
  await scene.spawn("chest_minecart", "1.5 1.0625 4.5", '{Motion:[0d,0d,-0.4d],Items:[{Slot:3b,id:"minecraft:diamond",count:5},{Slot:20b,id:"minecraft:iron_sword",count:1}]}')
  await follow(context, 24, "the_nether")
  check("things", await data(context, "@e[type=chest_minecart,limit=1]", "Items", "PortalCooldown"))
  check("spilt", (await context.server.entities("item")).length)
})

test("portal vehicles: a cart takes its player into the nether", there, async (context) => {
  const { scene, player, step, check } = context
  await bothPortals(context)
  await rails(context)
  await hold(context, player, "the_nether")
  await player.command("tp @s 3.5 65 5.5 180 0")
  await step(5)
  await scene.spawn("minecart", "1.5 1.0625 4.5")
  await step(3)
  await player.interact("minecart")
  await step(3)
  const before = rides(player).length
  const passed = player.saw("dimension").length
  await player.command("data merge entity @e[type=minecart,limit=1] {Motion:[0d,0d,-0.4d]}")
  await follow(context, 24, "the_nether")
  check("passed", player.saw("dimension").length - passed)
  check("own way", rides(player).slice(before).filter((probe: any) => probe.entity === player.name))
  check("ridden", await data(context, "@s", "RootVehicle.Entity.id", "PortalCooldown"))
  check("rest", await rest(context, "minecart"))
})

test("portal vehicles: a furnace cart and its push behind a portal that stands across", there, async (context) => {
  const { scene, player, step, check } = context
  await bothPortals(context)
  await rails(context)
  await hold(context, player, "the_nether")
  await player.command("tp @s 4 65 12.5")
  await step(5)
  await scene.spawn("furnace_minecart", "1.5 1.0625 3.5", "{Fuel:200s,PushX:0d,PushZ:-1d}")
  await follow(context, 30, "the_nether")
  check("push", await data(context, "@e[type=furnace_minecart,limit=1]", "Fuel", "PushX", "PushZ", "PortalCooldown"))
})

test("portal vehicles: a cart with a boat with a pig in it goes through as one", there, async (context) => {
  const { scene, player, step, check } = context
  await bothPortals(context)
  await hold(context, player, "the_nether")
  await player.command("tp @s 4 65 12.5")
  await step(5)
  await scene.spawn("oak_boat", "2.1 1 4.6", '{Passengers:[{id:"minecraft:pig",NoAI:1b}]}')
  await scene.spawn("minecart", "2.1 1 1.6")
  await player.command("ride @e[type=oak_boat,limit=1] mount @e[type=minecart,limit=1]")
  await step(3)
  await player.command("data merge entity @e[type=minecart,limit=1] {Motion:[0d,0d,-0.8d]}")
  await follow(context, 12, "the_nether")
  check("rests", [await rest(context, "minecart"), await rest(context, "oak_boat"), await rest(context, "pig")])
})
