import { type Context, type Player, test } from "mpt"
import { type Blocks, items, strip, there, trace } from "./data/vehicles.ts"
import { data, rides, sounds, tp } from "./data/riding.ts"

type Server = Context["server"]
type Step = (ticks: number) => Promise<void>

async function states(server: Server, places: readonly string[]) {
  const read: string[] = []
  for (const place of places) read.push(`${place} ${await server.block(place)}`)
  return read
}

async function lay(player: Player, step: Step, rail: string, places: readonly [number, number][]) {
  await player.give(rail, 64, { slot: "hotbar.0" })
  await step(1)
  for (const [x, z] of places) {
    await player.moveTo(`${x + 0.5} 3 ${z - 1.5}`, { yaw: 0, pitch: 45 })
    await player.use(`${x} 0 ${z}`)
    await step(1)
  }
}

const SHAPES: Record<string, [number, number][]> = {
  "a corner": [[3, 3], [4, 3], [4, 4]],
  "a line, then a branch": [[2, 3], [3, 3], [4, 3], [3, 4], [3, 2]],
  "a ring of four": [[3, 3], [4, 3], [4, 4], [3, 4]],
  "a square of nine": [[2, 2], [3, 2], [4, 2], [2, 3], [3, 3], [4, 3], [2, 4], [3, 4], [4, 4]],
}

for (const [name, order] of Object.entries(SHAPES)) {
  for (const rail of ["rail", "powered_rail"]) {
    test(`rail: takes its shape, ${name} (${rail})`, async ({ scene, player, server, step, check }) => {
      await scene.place(strip("stone", [1, 1], [6, 6]))
      await lay(player, step, rail, order)
      check("shapes", await states(server, order.map(([x, z]) => `${x} 1 ${z}`)))
    })
  }
}

for (const [name, up] of [["east", "5 1 3"]] as const) {
  test(`rail: climbs to the ${name}`, async ({ scene, player, server, step, check }) => {
    await scene.place({ ...strip("stone", [1, 1], [6, 6]), [up]: "stone" })
    const [ux, uy, uz] = up.split(" ").map(Number) as [number, number, number]
    await player.give("rail", 64, { slot: "hotbar.0" })
    await step(1)
    for (const [x, y, z] of [[ux, uy + 1, uz], [3, 1, 3], [name === "east" ? 4 : 2, 1, 3]] as const) {
      await player.moveTo(`${x + 0.5} 4 ${z - 1.5}`, { yaw: 0, pitch: 45 })
      await player.use(`${x} ${y - 1} ${z}`)
      await step(1)
    }
    check("shapes", await states(server, ["2 1 3", "3 1 3", "4 1 3", `${ux} ${uy + 1} ${uz}`]))
  })
}

test("rail: a lever turns a junction", async ({ scene, player, server, step, check }) => {
  await scene.place({ ...strip("stone", [1, 1], [6, 6]), "3 1 2": "lever[face=floor,facing=north]" })
  await lay(player, step, "rail", [[3, 3], [2, 3], [4, 3], [3, 4]])
  check("before", await states(server, ["3 1 3", "2 1 3", "4 1 3", "3 1 4"]))
  await player.moveTo("3.5 3 0.5", { yaw: 0, pitch: 45 })
  await player.give("air", 1, { slot: "hotbar.0" })
  for (const turn of ["on", "off", "on again"]) {
    await player.use("3 1 2")
    await step(3)
    check(turn, await states(server, ["3 1 3", "2 1 3", "4 1 3", "3 1 4"]))
  }
})

for (const rail of ["powered_rail", "activator_rail"]) {
  for (const source of rail === "activator_rail" ? [0] : [0, 11]) {
    test(`rail: power runs along the line (${rail} from ${source})`, async ({ scene, player, server, step, check }) => {
      const line: Blocks = strip("stone", [0, 2], [11, 4])
      for (let x = 0; x <= 11; x++) line[`${x} 1 3`] = `${rail}[shape=east_west]`
      await scene.place(line)
      await tp(player, source + 0.5, 3, 0.5, "0 45")
      await step(2)
      await player.give("redstone_torch", 1, { slot: "hotbar.0" })
      await step(1)
      await player.use(`${source} 0 2`)
      await step(3)
      const places = Array.from({ length: 12 }, (_, x) => `${x} 1 3`)
      check("on", await states(server, places))
      await player.break(`${source} 1 2`)
      await step(3)
      check("off", await states(server, places))
    })
  }
}

/** A line of rails at y 1 from x1 to x2 along z 3. */
function track(x1: number, x2: number, rail = "rail[shape=east_west]"): Blocks {
  const blocks = strip("stone", [x1, 2], [x2, 4])
  for (let x = x1; x <= x2; x++) blocks[`${x} 1 3`] = rail
  return blocks
}

for (const [name, rail, motion] of [
  ["plain rail", "rail", "0.3d"], ["plain rail, very fast", "rail", "3d"], ["powered rail on", "powered_rail[powered=true]", "0.1d"],
  ["powered rail off", "powered_rail", "0.6d"], ["detector rail", "detector_rail", "0.3d"],
  ["powered rail on, from rest", "powered_rail[powered=true]", "0d"],
] as const) {
  test(`minecart: rolls along a ${name}`, async ({ scene, server, step, check }) => {
    const [block, state] = rail.split("[")
    await scene.place(track(1, 16, `${block}[shape=east_west${state ? `,${state}` : "]"}`))
    await scene.spawn("minecart", "2.3 1 3.7", `{Motion:[${motion},0d,0.1d]}`)
    check("the way", await trace(server, step, 30))
  })
}

for (const [name, side] of [["at its west end", 0]] as const) {
  test(`minecart: a powered rail beside a block starts it (${name})`, async ({ scene, server, step, check }) => {
    await scene.place({ ...track(1, 8), "3 1 3": "powered_rail[shape=east_west,powered=true]", [side === 0 ? "2 1 3" : "4 1 3"]: "stone" })
    await scene.spawn("minecart", "3.5 1 3.5")
    check("the way", await trace(server, step, 20))
  })
}

const CURVES: Record<string, Blocks> = {
  "south east": { "3 1 3": "rail[shape=south_east]", "4 1 3": "rail[shape=east_west]", "5 1 3": "rail[shape=east_west]", "3 1 4": "rail[shape=north_south]", "3 1 5": "rail[shape=north_south]" },
  "a zigzag": { "3 1 3": "rail[shape=south_east]", "4 1 3": "rail[shape=south_west]", "4 1 4": "rail[shape=north_east]", "5 1 4": "rail[shape=south_west]", "5 1 5": "rail[shape=north_east]", "6 1 5": "rail[shape=south_west]", "3 1 4": "rail[shape=north_south]" },
}

for (const [name, rails] of Object.entries(CURVES)) {
  for (const speed of name === "a zigzag" ? [0.15] : [0.15, 1]) {
    test(`minecart: takes curves (${name}, ${speed})`, async ({ scene, server, step, check }) => {
      await scene.place({ ...strip("stone", [1, 1], [8, 8]), ...rails })
      await scene.spawn("minecart", "3.5 1 4.8", `{Motion:[0d,0d,-${speed}d]}`)
      check("the way", await trace(server, step, 30))
    })
  }
}

const HILL: Blocks = {
  ...strip("stone", [1, 2], [14, 4]),
  "4 1 3": "stone", "5 1 3": "stone", "6 1 3": "stone", "7 1 3": "stone", "5 2 3": "stone",
  "2 1 3": "rail[shape=east_west]", "3 1 3": "rail[shape=ascending_east]", "4 2 3": "rail[shape=ascending_east]",
  "5 3 3": "rail[shape=east_west]", "6 2 3": "rail[shape=ascending_west]", "7 2 3": "rail[shape=east_west]",
}

for (const [name, at, motion] of [["rolls down from the top", "5.5 3 3.5", "0.05d"], ["climbs fast", "2.5 1 3.5", "0.8d"], ["rests on the slope", "3.5 1.5 3.5", "0d"]] as const) {
  test(`minecart: a hill (${name})`, async ({ scene, server, step, check }) => {
    await scene.place(HILL)
    await scene.spawn("minecart", at, `{Motion:[${motion},0d,0d]}`)
    check("the way", await trace(server, step, 45))
  })
}

for (const ground of ["stone", "ice"]) {
  test(`minecart: leaves the rails onto ${ground}`, async ({ scene, server, step, check }) => {
    await scene.place({ ...strip(ground, [1, 2], [14, 4]), "2 1 3": "rail[shape=east_west]", "3 1 3": "rail[shape=east_west]" })
    await scene.spawn("minecart", "2.5 1 3.5", "{Motion:[0.7d,0d,0.05d]}")
    check("the way", await trace(server, step, 25))
  })
}

for (const bed of ["soul_sand", "honey_block"]) {
  for (const [name, kind, more] of [["minecart", "minecart", ""], ["furnace minecart", "furnace_minecart", "Fuel:200s,PushX:1d,PushZ:0d,"]] as const) {
    test(`${name}: rolls over ${bed} and leaves the rails above it`, async ({ scene, server, step, check }) => {
      const blocks = strip(bed, [1, 2], [14, 4])
      for (let x = 1; x <= 5; x++) blocks[`${x} 1 3`] = "rail[shape=east_west]"
      await scene.place(blocks)
      await scene.spawn(kind, "2.5 1 3.5", `{${more}Motion:[0.6d,0d,0d]}`)
      check("the way", await trace(server, step, 20))
    })
  }
  test(`minecart: falls onto a rail on ${bed}`, async ({ scene, server, step, check }) => {
    await scene.place({ ...strip(bed, [1, 2], [14, 4]), "6 1 3": "rail[shape=east_west]", "7 1 3": "rail[shape=east_west]" })
    await scene.spawn("minecart", "5.6 1.6 3.5", "{Motion:[0.2d,0d,0d]}")
    check("the way", await trace(server, step, 12))
  })
}

for (const [name, kind, rail, at, motion] of [
  ["west", "minecart", "east_west", "9.5 1 3.5", "-0.3d,0d,0d"], ["north", "chest_minecart", "north_south", "3.5 1 9.5", "0d,0d,-0.3d"],
] as const) {
  test(`${kind}: no speed is less than nothing on its way ${name}`, async ({ scene, player, step, check }) => {
    const blocks: Blocks = {}
    for (let place = 1; place <= 10; place++) {
      blocks[rail === "east_west" ? `${place} 0 3` : `3 0 ${place}`] = "stone"
      blocks[rail === "east_west" ? `${place} 1 3` : `3 1 ${place}`] = `rail[shape=${rail}]`
    }
    await scene.place(blocks)
    await scene.spawn(kind, at, `{Motion:[${motion}]}`)
    await step(3)
    check("the speed", await data({ player, step } as never, `@e[type=${kind},limit=1]`, "Motion"))
  })
}

test("minecart: falls off the rails and lands", async ({ scene, server, step, check }) => {
  await scene.place({ ...track(1, 3), ...strip("stone", [4, 2], [12, 4], -3) })
  await scene.spawn("minecart", "2.5 1 3.5", "{Motion:[0.5d,0d,0d]}")
  check("the way", await trace(server, step, 30))
})

test("minecart: one rolls into another", async ({ scene, server, step, check }) => {
  await scene.place(track(1, 16))
  await scene.spawn("minecart", "2.5 1 3.5", "{Motion:[0.5d,0d,0d]}")
  await scene.spawn("minecart", "6.5 1 3.5")
  check("the way", await trace(server, step, 25))
})

for (const mob of ["pig", "iron_golem"]) {
  for (const speed of [0.05, 0.3]) {
    test(`minecart: meets a mob (${mob}, ${speed})`, async ({ scene, player, server, step, check }) => {
      await scene.place(track(1, 16))
      await scene.spawn("minecart", "3.5 1 3.5", `{Motion:[${speed}d,0d,0d]}`)
      await scene.spawn(mob, "6.5 1 3.5", "{NoAI:1b}", { seed: "1" })
      check("the way", await trace(server, step, 30))
      check("seen", rides(player))
    })
  }
}

test("minecart: an activator rail throws the rider off", async ({ scene, player, server, step, check }) => {
  await scene.place({ ...track(1, 16), "6 1 3": "activator_rail[shape=east_west,powered=true]" })
  await scene.spawn("minecart", "2.5 1 3.5", "{Motion:[0.3d,0d,0d]}")
  await scene.spawn("pig", "2.5 1 3.5", "{NoAI:1b}", { seed: "1" })
  check("the way", await trace(server, step, 30))
  check("seen", rides(player))
})

test("minecart: a player pushes it", async ({ scene, player, server, step, check }) => {
  await scene.place(track(1, 16))
  await player.command("gamemode survival")
  await player.moveTo("3 1 3.5", { yaw: -90, pitch: 30, ground: true })
  await scene.spawn("minecart", "6.5 1 3.5")
  await step(2)
  await player.moveTo("5.9 1.0625 3.5", { ground: true })
  check("the way", await trace(server, step, 20))
})

test("minecart: a player rides and gets off", async ({ scene, player, server, step, check }) => {
  await scene.place(track(1, 16))
  await player.command("gamemode survival")
  await player.moveTo("2 1 1.5", { yaw: -45, pitch: 30, ground: true })
  await scene.spawn("minecart", "3.5 1 3.5", "{Motion:[0d,0d,0d]}")
  await step(2)
  await player.interact("minecart")
  await step(3)
  check("in", [...(await there(server)), ...(await data({ player, step } as never, "Tester", "Pos"))])
  await player.sneak()
  await step(3)
  check("off", [...(await there(server)), ...(await data({ player, step } as never, "Tester", "Pos"))])
  check("seen", rides(player))
})

for (const [name, item] of [["a fist", "air"], ["a stone sword", "stone_sword"]] as const) {
  test(`minecart: breaks (${name})`, async ({ scene, player, server, step, check }) => {
    await scene.place(track(1, 6))
    await player.command("gamemode survival")
    await player.command("gamerule entity_drops true")
    await player.moveTo("2.5 1 1.5", { yaw: -45, pitch: 30, ground: true })
    await scene.spawn("minecart", "3.5 1 3.5", '{CustomName:"Kart"}')
    if (item !== "air") await player.give(item, 1, { slot: "hotbar.0" })
    await step(20)
    let punches = 0
    while (punches < 12 && (await server.entities("minecart")).length > 0) {
      await player.attack("minecart")
      await step(5)
      punches++
    }
    check("punches", punches)
    check("dropped", await items({ player, step }))
    check("seen", sounds(player))
  })
}

for (const [name, block] of [["a rail", "rail[shape=east_west]"], ["no rail", "stone_slab"]] as const) {
  test(`minecart: placed by hand on ${name}`, async ({ scene, player, server, step, check }) => {
    await scene.place({ "3 0 3": "stone", "3 1 3": block, "4 1 3": "stone" })
    await player.command("gamemode survival")
    await player.moveTo("1.5 2 1.5", { yaw: -45, pitch: 30 })
    await player.give("minecart", 1, { slot: "hotbar.0" })
    await step(1)
    await player.use("3 1 3")
    await step(3)
    check("there", await there(server))
    check("in the hand", player.inventory)
  })
}

test("minecart: keeps its way across a restart", async ({ scene, player, server, step, check }) => {
  await scene.place(track(1, 16))
  await scene.spawn("minecart", "2.5 1 3.5", "{Motion:[0.4d,0d,0d]}")
  check("before", await trace(server, step, 4))
  await server.restart()
  await player.join()
  check("after", await trace(server, step, 5))
})

test("detector rail: presses and lets go", async ({ scene, step }) => {
  await scene.place({ ...track(1, 14), "5 1 3": "detector_rail[shape=east_west]", "5 1 2": "redstone_wire[north=side,south=side]", "5 0 2": "stone" })
  await scene.place({ "5 0 3": "stone", "4 0 3": "stone" })
  await scene.spawn("minecart", "2.5 1 3.5", "{Motion:[0.3d,0d,0d]}")
  await step(60)
})
