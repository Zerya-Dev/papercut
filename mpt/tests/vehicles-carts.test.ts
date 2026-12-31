import { type Player, test } from "mpt"
import { type Blocks, items, strip, there, trace } from "./data/vehicles.ts"
import { data, one } from "./data/riding.ts"
import { answers } from "./data/answers.ts"

/** A line of rails at y 1 from x1 to x2 along z 3. */
function track(x1: number, x2: number, at: Record<number, string> = {}): Blocks {
  const blocks = strip("stone", [x1, 2], [x2, 4])
  for (let x = x1; x <= x2; x++) {
    const [name, state] = (at[x] ?? "rail").split("[")
    blocks[`${x} 1 3`] = `${name}[shape=east_west${state ? `,${state}` : "]"}`
  }
  return blocks
}

const stacks = (count: number, id: string, size = 64) => Array.from({ length: count }, (_, slot) => `{Slot:${slot}b,id:"${id}",count:${size}}`).join(",")

for (const [name, what] of [["empty", ""], ["one item", stacks(1, "stone", 1)], ["half full", stacks(13, "stone")], ["full", stacks(27, "stone")]] as const) {
  test(`chest minecart: rolls and slows (${name})`, async ({ scene, server, step, check }) => {
    await scene.place(track(1, 30))
    await scene.spawn("chest_minecart", "2.5 1 3.5", `{Motion:[0.3d,0d,0d],Items:[${what}]}`)
    check("the way", await trace(server, step, 40))
  })
}

test("hopper minecart: rolls and slows", async ({ scene, server, step, check }) => {
  await scene.place(track(1, 30))
  await scene.spawn("hopper_minecart", "2.5 1 3.5", "{Motion:[0.3d,0d,0d]}")
  check("the way", await trace(server, step, 30))
})

test("chest minecart: opened, kept across a restart, broken", async ({ scene, player, server, step, check }) => {
  await scene.place(track(1, 8))
  await player.moveTo("2.5 1 1.5", { yaw: -45, pitch: 30, ground: true })
  await scene.spawn("chest_minecart", "3.5 1 3.5")
  await player.give("diamond", 3, { slot: "hotbar.0" })
  await step(2)
  await player.interact("chest_minecart")
  await step(2)
  const chest = player.window()!
  check("opened", chest)
  await chest.put("diamond", 2)
  await chest.close()
  await step(1)
  await server.restart()
  await player.join()
  await step(3)
  check("kept", await data({ player, step } as never, one("chest_minecart"), "Items", "Pos"))
  await player.command("gamemode survival")
  await player.command("gamerule entity_drops true")
  await player.moveTo("2.5 1 1.5", { yaw: -45, pitch: 30, ground: true })
  await player.give("iron_sword", 1, { slot: "hotbar.0" })
  await step(20)
  await player.attack("chest_minecart")
  await step(2)
  check("dropped", (await items({ player, step })).sort())
  check("left", await there(server))
})

const HOPPER = (player: Player, step: (ticks: number) => Promise<void>) => data({ player, step } as never, one("hopper_minecart"), "Items", "Enabled", "Pos")

test("hopper minecart: takes from a chest above", async ({ scene, player, step, check }) => {
  await scene.place({ ...track(1, 8), "4 2 3": 'chest' })
  await player.command('data merge block 5 66 4 {Items:[{Slot:0b,id:"diamond",count:5},{Slot:5b,id:"stone",count:2}]}')
  await step(1)
  await scene.spawn("hopper_minecart", "4.5 1 3.5")
  const seen: string[] = []
  for (let tick = 0; tick < 4; tick++) seen.push(...(await HOPPER(player, step)))
  await step(10)
  seen.push(...(await HOPPER(player, step)))
  check("the cart", seen)
  check("the chest", await player.open("4 2 3"))
})

test("hopper minecart: picks up what lies on the rail", async ({ scene, player, server, step, check }) => {
  await scene.place(track(1, 14))
  await scene.spawn("item", "5.5 1.1 3.5", '{Item:{id:"diamond",count:3},PickupDelay:40,Motion:[0d,0d,0d]}')
  await scene.spawn("item", "6.5 1.1 3.9", '{Item:{id:"stone",count:64},PickupDelay:40,Motion:[0d,0d,0d]}')
  await scene.spawn("hopper_minecart", "2.5 1 3.5", "{Motion:[0.2d,0d,0d]}")
  const seen: number[] = []
  for (let tick = 0; tick < 30; tick++) {
    await step(1)
    seen.push((await server.entities("item")).length)
  }
  check("items left, each tick", seen)
  check("the cart", await HOPPER(player, step))
})

test("hopper minecart: an activator rail shuts it", async ({ scene, player, step, check }) => {
  await scene.place({ ...track(1, 8, { 4: "activator_rail[powered=true]" }), "4 2 3": "chest" })
  await player.command('data merge block 5 66 4 {Items:[{Slot:0b,id:"diamond",count:5}]}')
  await step(1)
  await scene.spawn("hopper_minecart", "4.5 1 3.5")
  await step(5)
  check("shut", await HOPPER(player, step))
  check("the chest", await player.open("4 2 3"))
})

test("hopper minecart: a hopper under the rail empties it", async ({ scene, player, step, check }) => {
  await scene.place({ ...track(1, 8), "4 0 3": "hopper[facing=down]" })
  await scene.spawn("hopper_minecart", "4.5 1 3.5", '{Items:[{Slot:0b,id:"diamond",count:5}],Enabled:0b}')
  await step(40)
  check("the cart", await HOPPER(player, step))
  check("the hopper", await answers({ player, step } as never, ["data get block 5 64 4 Items"]))
})

test("chest minecart: a hopper above the rail fills it", async ({ scene, player, step, check }) => {
  await scene.place({ ...track(1, 8), "4 2 3": "hopper[facing=down]" })
  await scene.spawn("chest_minecart", "4.5 1 3.5")
  await player.command('data merge block 5 66 4 {Items:[{Slot:0b,id:"diamond",count:5}]}')
  await step(40)
  check("the cart", await data({ player, step } as never, one("chest_minecart"), "Items"))
})

for (const [name, what] of [["empty", ""], ["one stone", stacks(1, "stone", 1)], ["full", stacks(27, "stone")]] as const) {
  test(`detector rail: a comparator reads a cart (${name})`, async ({ scene, step }) => {
    await scene.place({
      ...track(1, 8, { 4: "detector_rail" }), "4 0 2": "stone", "4 0 1": "stone", "4 1 2": "comparator[facing=south,mode=compare,powered=false]",
      "4 1 1": "redstone_wire[north=side,south=side]", "4 1 0": "redstone_lamp", "4 0 3": "stone",
    })
    await scene.spawn("chest_minecart", "4.5 1 3.5", `{Items:[${what}]}`)
    await step(30)
  })
}

for (const [name, block] of [["a plain cart", "minecart"], ["a hopper cart", "hopper_minecart"]] as const) {
  test(`detector rail: a comparator reads ${name}`, async ({ scene, step }) => {
    await scene.place({
      ...track(1, 8, { 4: "detector_rail" }), "4 0 2": "stone", "4 0 1": "stone", "4 1 2": "comparator[facing=south,mode=compare,powered=false]",
      "4 1 1": "redstone_wire[north=side,south=side]", "4 0 3": "stone",
    })
    await scene.spawn(block, "4.5 1 3.5", block === "hopper_minecart" ? '{Items:[{Slot:0b,id:"stone",count:64},{Slot:1b,id:"stone",count:64}]}' : undefined)
    await step(30)
  })
}

for (const [name, stand, yaw] of [["from the west", "1.5 1 3.5", -90], ["from the side", "3.5 1 1.5", 0]] as const) {
  test(`furnace minecart: fed with coal (${name})`, async ({ scene, player, server, step, check }) => {
    await scene.place(track(1, 24))
    await player.command("gamemode survival")
    await player.moveTo(stand, { yaw, pitch: 30, ground: true })
    await scene.spawn("furnace_minecart", "3.5 1 3.5")
    await player.give("coal", 2, { slot: "hotbar.0" })
    await step(2)
    await player.interact("furnace_minecart")
    await player.moveTo("3.5 1 1", { yaw: 0, pitch: 0, ground: true })
    check("the way", await trace(server, step, 40))
    check("left in the hand", player.inventory)
    check("the cart", await data({ player, step } as never, one("furnace_minecart"), "Fuel", "PushX", "PushZ"))
  })
}

for (const [name, way, motion, stand] of [
  ["east", "x", "0.2d,0d,0d", "tp Tester 15.1 65 4.5 90 30"], ["west", "x", "-0.2d,0d,0d", "tp Tester 11.9 65 4.5 -90 30"],
  ["south", "z", "0d,0d,0.2d", "tp Tester 4.5 65 15.1 180 30"], ["north", "z", "0d,0d,-0.2d", "tp Tester 4.5 65 11.9 0 30"],
] as const) {
  test(`furnace minecart: turned back with coal on its way ${name}`, async ({ scene, player, server, step, check }) => {
    const line = Object.entries(track(1, 25)).map(([place, block]) => {
      const [x, y, z] = place.split(" ")
      return way === "x" ? [place, block] : [`${z} ${y} ${x}`, block.replace("east_west", "north_south")]
    })
    await scene.place(Object.fromEntries(line))
    await player.command("gamemode survival")
    await player.give("coal", 2, { slot: "hotbar.0" })
    const push = motion.split(",").map((part) => `${Math.sign(Number.parseFloat(part)) + 0}d`)
    await scene.spawn("furnace_minecart", way === "x" ? "12.5 1 3.5" : "3.5 1 12.5", `{Fuel:200s,PushX:${push[0]},PushZ:${push[2]},Motion:[${motion}]}`)
    await step(2)
    // In the tick in which he is put there, so his client has not answered yet.
    await player.command(stand)
    await player.interact("furnace_minecart")
    check("the way", await trace(server, step, 15))
    check("left in the hand", player.inventory)
    check("the cart", await data({ player, step } as never, one("furnace_minecart"), "Fuel", "PushX", "PushZ", "Motion"))
  })
}

test("furnace minecart: burns out and stops", async ({ scene, server, step, check }) => {
  await scene.place(track(1, 30))
  await scene.spawn("furnace_minecart", "2.5 1 3.5", "{Fuel:20s,PushX:1d,PushZ:0d,Motion:[0.1d,0d,0d]}")
  check("the way", await trace(server, step, 45))
})

test("furnace minecart: pushes a cart and goes round a corner", async ({ scene, server, step, check }) => {
  const rails = track(1, 7)
  rails["8 1 3"] = "rail[shape=south_west]"
  for (let z = 4; z <= 9; z++) rails[`8 1 ${z}`] = "rail[shape=north_south]"
  for (let z = 4; z <= 9; z++) rails[`8 0 ${z}`] = "stone"
  rails["8 0 3"] = "stone"
  await scene.place(rails)
  await scene.spawn("furnace_minecart", "2.5 1 3.5", "{Fuel:200s,PushX:1d,PushZ:0d}")
  await scene.spawn("minecart", "4.5 1 3.5")
  check("the way", await trace(server, step, 60))
})

test("tnt minecart: an activator rail primes it", async ({ scene, player, server, step, check }) => {
  await scene.place(track(1, 24, { 4: "activator_rail[powered=true]" }))
  await player.moveTo("-4 6 -4")
  await scene.spawn("tnt_minecart", "2.5 1 3.5", "{Motion:[0.05d,0d,0d]}", { seed: "1" })
  check("the way", await trace(server, step, 100))
  check("fuse", player.saw("entity").filter((probe: any) => probe.change === "event"))
})

test("tnt minecart: the rails under it outlive the explosion", async ({ scene, server, step, check }) => {
  await scene.place(track(1, 9))
  await scene.spawn("tnt_minecart", "5.5 1 3.5", "{fuse:5}", { seed: "1" })
  await step(12)
  const left: string[] = []
  for (const x of [3, 4, 5, 6, 7]) for (const place of [`${x} 1 3`, `${x} 0 3`]) left.push(`${place} ${await server.block(place)}`)
  check("left", left)
})

for (const speed of [0.05]) {
  test(`tnt minecart: runs into a wall (${speed})`, async ({ scene, server, step, check }) => {
    const rails = track(1, 7)
    rails["8 1 3"] = "stone"
    rails["8 0 3"] = "stone"
    await scene.place(rails)
    await scene.spawn("tnt_minecart", "5.5 1 3.5", `{Motion:[${speed}d,0d,0d]}`, { seed: "1" })
    const seen: string[] = []
    for (let tick = 0; tick < 20; tick++) {
      await step(1)
      seen.push(`${tick} ${(await server.entities("tnt_minecart")).map((cart) => cart.pos.join(" ")).join()}`)
    }
    check("the cart", seen)
  })
}

for (const [name, motion, item] of [["on its way", "0.3d", "iron_sword"]] as const) {
  test(`tnt minecart: struck ${name}`, async ({ scene, player, server, step, check }) => {
    await scene.place(track(1, 24))
    await player.command("gamemode survival")
    await player.command("gamerule entity_drops true")
    await player.moveTo("2.5 1 1.5", { yaw: -30, pitch: 30, ground: true })
    await player.give(item, 1, { slot: "hotbar.0" })
    await step(20)
    await scene.spawn("tnt_minecart", "3.5 1 3.5", `{Motion:[${motion},0d,0d]}`, { seed: "1" })
    await step(1)
    await player.attack("tnt_minecart")
    await player.moveTo("-4 6 -4")
    const seen: number[] = []
    for (let tick = 0; tick < 45; tick++) {
      await step(1)
      seen.push((await server.entities("tnt_minecart")).length)
    }
    check("there, each tick", seen)
    check("dropped", await items({ player, step }))
  })
}

test("tnt minecart: falls from high", async ({ scene, server, step, check }) => {
  await scene.place(strip("obsidian", [2, 2], [5, 5]))
  await scene.spawn("tnt_minecart", "3.5 8 3.5", "{}", { seed: "1" })
  const seen: string[] = []
  for (let tick = 0; tick < 30; tick++) {
    await step(1)
    seen.push(`${tick} ${(await server.entities("tnt_minecart")).map((cart) => cart.pos.join(" ")).join()}`)
  }
  check("the cart", seen)
})

test("chain: a cart starts from a powered rail and passes a detector", async ({ scene, step }) => {
  await scene.place({
    ...track(1, 14, { 2: "powered_rail[powered=true]", 3: "powered_rail[powered=true]", 9: "detector_rail" }),
    "1 1 3": "stone", "2 0 2": "stone", "9 0 2": "stone", "9 1 2": "redstone_lamp",
  })
  await scene.spawn("minecart", "2.5 1 3.5")
  await step(5)
  await scene.spawn("minecart", "12.5 1 3.5")
  await step(70)
})

test("chain: a lever starts a hopper cart that fills below a chest", async ({ scene, player, server, step, check }) => {
  await scene.place({
    ...track(1, 14, { 2: "powered_rail", 9: "detector_rail" }), "1 1 3": "stone", "2 0 2": "stone", "2 1 2": "lever[face=floor,facing=north,powered=false]",
    "2 2 3": "chest", "9 0 2": "stone", "9 1 2": "redstone_lamp",
  })
  await player.command('data merge block 3 66 4 {Items:[{Slot:0b,id:"diamond",count:40}]}')
  await player.moveTo("2.5 3 0.5", { yaw: 0, pitch: 45 })
  await scene.spawn("hopper_minecart", "2.5 1 3.5")
  await step(8)
  await player.use("2 1 2")
  check("the way", await trace(server, step, 40))
  check("the cart", await HOPPER(player, step))
})

test("minecart: is pushed by a mob beside it also while somebody sits in it", async ({ scene, server, player, step, check }) => {
  await scene.place(strip("stone", [-3, -3], [3, 3]))
  await scene.spawn("minecart", "0 1 0")
  await scene.spawn("chicken", "0 1 3", "{NoAI:1b}")
  await player.command("ride @e[type=chicken,limit=1] mount @e[type=minecart,limit=1]")
  await step(2)
  await scene.spawn("pig", "0.3 1 0.8", "{NoAI:1b}")
  for (let tick = 1; tick <= 4; tick++) {
    await step()
    check(`tick ${tick}`, (await server.entities()).filter(({ type }) => type !== "player").map(({ type, pos, velocity }) => ({ type, pos, velocity })))
  }
})

for (const [rider, below] of [["oak_boat", "minecart"], ["minecart", "oak_boat"]]) test(`minecart: ${rider} that gets off ${below} stays where it sat`, async ({ scene, player, step, check, server }) => {
  await scene.place(strip("stone", [-4, -4], [8, 8]))
  await player.command("tp @s 2 65 9.5")
  await step(2)
  await scene.spawn(below, "2.1 1 1.4")
  await scene.spawn(rider, "2.1 1 4.6")
  await step(2)
  await player.command(`ride @e[type=${rider},limit=1] mount @e[type=${below},limit=1]`)
  await step(3)
  await player.command(`ride @e[type=${rider},limit=1] dismount`)
  for (let tick = 1; tick <= 4; tick++) {
    await step()
    check(`tick ${tick}`, (await server.entities()).filter(({ type }) => type !== "player").map(({ type, pos, velocity, yaw }) => ({ type, pos, velocity, yaw })))
  }
})
