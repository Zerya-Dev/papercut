import { type Context, test } from "mpt"
import { type Blocks, basin, strip, there, trace } from "./data/vehicles.ts"
import { data, one, rides, tp } from "./data/riding.ts"
import { answers } from "./data/answers.ts"

function track(x1: number, x2: number, at: Record<number, string> = {}): Blocks {
  const blocks = strip("stone", [x1, 2], [x2, 4])
  for (let x = x1; x <= x2; x++) {
    const [name, state] = (at[x] ?? "rail").split("[")
    blocks[`${x} 1 3`] = `${name}[shape=east_west${state ? `,${state}` : "]"}`
  }
  return blocks
}

const FUEL = ["Fuel", "PushX", "PushZ"] as const

test("boat: far under water it throws its rider out", async ({ scene, player, server, step, check }) => {
  await scene.place(basin([2, 2], [5, 5], 12))
  await scene.spawn("oak_boat", "3.5 1 3.5")
  await scene.spawn("pig", "3.5 1 3.5", "{NoAI:1b}", { seed: "1" })
  await player.command("ride @e[type=pig,limit=1] mount @e[type=oak_boat,limit=1]")
  const seen: string[] = []
  for (let tick = 0; tick < 75; tick++) {
    await step(1)
    if (tick % 5 === 0 || (tick > 55 && tick < 66)) seen.push(...(await there(server)).map((line) => `${tick}: ${line}`))
  }
  check("the way", seen)
  check("seen", rides(player))
})

test("boat: very fast on blue ice into a wall", async ({ scene, server, step, check }) => {
  await scene.place({ ...strip("blue_ice", [1, 2], [20, 4]), "14 1 2": "stone", "14 1 3": "stone", "14 1 4": "stone" })
  await scene.spawn("oak_boat", "2.5 1 3.5", "{Motion:[5d,0d,0.5d]}")
  check("the way", await trace(server, step, 12))
})

test("boat: half on land and half over water", async ({ scene, server, step, check }) => {
  const pool = basin([4, 2], [8, 6], 1)
  await scene.place({ ...pool, "3 1 4": "stone", "2 1 4": "stone", "2 0 4": "stone" })
  await scene.spawn("oak_boat", "3.7 2 4.5", "{Motion:[0.05d,0d,0d]}")
  check("the way", await trace(server, step, 30))
})

test("boat: a minecart rolls into it", async ({ scene, server, step, check }) => {
  await scene.place(track(1, 14))
  await scene.spawn("oak_boat", "6.5 1 3.5")
  await scene.spawn("minecart", "3.5 1 3.5", "{Motion:[0.3d,0d,0d]}")
  check("the way", await trace(server, step, 25))
})

test("minecart: far faster than its limit", async ({ scene, server, step, check }) => {
  await scene.place(track(1, 20))
  await scene.spawn("minecart", "2.5 1 3.5", "{Motion:[20d,0d,0d]}")
  check("the way", await trace(server, step, 12))
})

test("minecart: at rest on a powered rail with nothing to start from", async ({ scene, server, step, check }) => {
  await scene.place(track(1, 6, { 3: "powered_rail[powered=true]" }))
  await scene.spawn("minecart", "3.2 1 3.5")
  check("the way", await trace(server, step, 8))
})

test("minecart: an activator rail throws a player off", async ({ scene, player, server, step, check }) => {
  await scene.place(track(1, 14, { 7: "activator_rail[powered=true]" }))
  await player.command("gamemode survival")
  await player.moveTo("2.5 1 1.5", { yaw: 0, pitch: 30, ground: true })
  await scene.spawn("minecart", "3.5 1 3.5", "{Motion:[0d,0d,0d]}")
  await step(2)
  await player.interact("minecart")
  await player.command("data merge entity @e[type=minecart,limit=1] {Motion:[0.3d,0d,0d]}")
  await step(25)
  check("there", [...(await there(server)), ...(await data({ player, step } as never, "Tester", "Pos"))])
  check("seen", rides(player))
})

for (const [name, fuel, item] of [["nearly full", "28400s", "coal"], ["one more would be too much", "28401s", "coal"], ["charcoal", "0s", "charcoal"]] as const) {
  test(`furnace minecart: fuel, ${name}`, async ({ scene, player, step, check }) => {
    await scene.place(track(1, 8))
    await player.command("gamemode survival")
    await player.moveTo("2.5 1 3.5", { yaw: -90, pitch: 30, ground: true })
    await scene.spawn("furnace_minecart", "4.5 1 3.5", `{Fuel:${fuel}}`)
    await player.give(item, 2, { slot: "hotbar.0" })
    await step(2)
    await player.interact("furnace_minecart")
    await step(1)
    check("the cart", await data({ player, step } as never, one("furnace_minecart"), ...FUEL))
    check("left", player.inventory)
  })
}

test("tnt minecart: no explosions by gamerule", async ({ scene, player, server, step, check }) => {
  await scene.place(track(1, 14, { 4: "activator_rail[powered=true]" }))
  await player.command("gamerule tnt_explodes false")
  await scene.spawn("tnt_minecart", "2.5 1 3.5", "{Motion:[0.3d,0d,0d]}", { seed: "1" })
  check("the way", await trace(server, step, 20))
  check("seen", rides(player))
})

test("tnt minecart: one blows up another", async ({ scene, server, step, check }) => {
  await scene.place(strip("obsidian", [1, 2], [9, 4]))
  await scene.place(Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`${i + 1} 1 3`, "rail[shape=east_west]"])))
  await scene.spawn("tnt_minecart", "3.5 1 3.5", "{fuse:3}", { seed: "1" })
  await scene.spawn("tnt_minecart", "5.5 1 3.5", "{}", { seed: "1" })
  await scene.spawn("minecart", "7.5 1 3.5")
  const seen: string[] = []
  for (let tick = 0; tick < 7; tick++) {
    await step(1)
    seen.push(`${tick} ${(await server.entities()).filter((e) => e.type.endsWith("minecart")).map((e) => `${e.type} ${e.pos.map((n) => n.toFixed(3)).join(" ")}`).join(" | ")}`)
  }
  check("carts", seen)
})

test("hopper minecart: no room but one stack", async ({ scene, player, server, step, check }) => {
  await scene.place(track(1, 8))
  const items = [0, 1, 2, 3, 4].map((slot) => `{Slot:${slot}b,id:"stone",count:${slot === 2 ? 60 : 64}}`).join(",")
  await scene.spawn("hopper_minecart", "4.5 1 3.5", `{Items:[${items}]}`)
  await scene.spawn("item", "4.5 1.1 3.5", '{Item:{id:"stone",count:10},PickupDelay:40,Motion:[0d,0d,0d]}')
  await step(10)
  check("cart", await data({ player, step } as never, one("hopper_minecart"), "Items"))
  check("left", await answers({ player, step } as never, ["execute as @e[type=item] run data get entity @s Item.count"]))
  check("there", (await there(server)).length)
})

test("chest minecart: a comparator does not read it off the detector", async ({ scene, step }) => {
  await scene.place({
    ...track(1, 8, { 4: "detector_rail" }), "4 0 2": "stone", "4 0 1": "stone", "4 1 2": "comparator[facing=south,mode=compare,powered=false]",
    "4 1 1": "redstone_wire[north=side,south=side]", "4 0 3": "stone",
  })
  await scene.spawn("chest_minecart", "4.5 1 3.5", '{Items:[{Slot:0b,id:"stone",count:64}],Motion:[0.4d,0d,0d]}')
  await step(50)
})

test("rail: on a block that goes", async ({ scene, player, server, step, check }) => {
  await scene.place({ "3 0 3": "stone", "3 1 3": "rail[shape=east_west]", "4 0 3": "stone", "4 1 3": "rail[shape=ascending_east]", "5 1 3": "stone", "6 0 3": "stone", "6 1 3": "powered_rail[shape=ascending_east]", "7 1 3": "stone" })
  await player.command("gamerule block_drops true")
  await player.moveTo("2.5 3 1.5", { yaw: -30, pitch: 40 })
  await step(1)
  for (const place of ["3 0 3", "5 1 3", "7 1 3"]) {
    await player.break(place)
    await step(2)
  }
  check("left", [await server.block("3 1 3"), await server.block("4 1 3"), await server.block("6 1 3")])
  check("dropped", (await answers({ player, step } as never, ["execute as @e[type=item] run data get entity @s Item.id"])))
})

test("boat: held in the air by its rider", async ({ scene, player, server, step, check }) => {
  await scene.place(strip("stone", [2, 2], [6, 6]))
  await scene.spawn("oak_boat", "4.5 1 4.5")
  await step(2)
  await tp(player, 4.5, 2, 2.5)
  await step(1)
  await player.interact("oak_boat")
  await player.command("gamemode survival")
  for (let tick = 0; tick < 175; tick++) {
    await player.drive("4.5 6 4.5", { yaw: 0, pitch: 0 })
    await step(1)
  }
  check("there", await there(server))
  check("seen", rides(player))
})

for (const [kind, sneaking] of [["oak_boat", true], ["oak_chest_boat", false]] as const) {
  test(`boat: clicked (${kind}${sneaking ? ", sneaking" : ""})`, async ({ scene, player, server, step, check }) => {
    await scene.place(strip("stone", [2, 2], [8, 8]))
    await scene.spawn(kind, "4.5 1 4.5")
    await step(2)
    await tp(player, 4.5, 2, 2.5)
    await step(1)
    await player.sneak(sneaking)
    await player.interact(kind)
    await step(3)
    check("there", await there(server))
    check("window", player.saw("window").map((probe: any) => ({ ...probe, tick: undefined })))
  })
}

test("boat: not entered while its eye is in water", async ({ scene, player, server, step, check }) => {
  await scene.place(basin([2, 2], [6, 6], 6))
  await scene.spawn("oak_boat", "4.5 2 4.5")
  await step(2)
  await tp(player, 4.5, 3, 3.5)
  await step(1)
  await player.interact("oak_boat")
  await step(2)
  check("there", await there(server))
})

test("boat: not placed by one who stands inside another", async ({ scene, player, server, step, check }) => {
  await scene.place(strip("stone", [2, 2], [8, 8]))
  await scene.spawn("oak_boat", "4.5 1 4.5")
  await step(2)
  await player.command("gamemode survival")
  await tp(player, 4.5, 1, 4.5, "0 60")
  await player.hold("birch_boat")
  await player.use("4 0 5")
  await step(3)
  check("there", await there(server))
})

test("tnt minecart: a burning arrow sets it off", async ({ scene, player, server, step, check }) => {
  await scene.place(strip("stone", [1, 2], [12, 4]))
  await scene.place({ "8 1 3": "rail[shape=east_west]" })
  await player.moveTo("-4 6 -4")
  await scene.spawn("tnt_minecart", "8.5 1 3.5", "{}", { seed: "1" })
  await scene.spawn("arrow", "5.5 1.3 3.5", "{Fire:200s,Motion:[1d,0d,0d]}")
  const seen: number[] = []
  for (let tick = 0; tick < 12; tick++) {
    await step(1)
    seen.push((await server.entities("tnt_minecart")).length)
  }
  check("there, each tick", seen)
})

test("boat: broken under two riders by hits", async ({ scene, player, server, step, check }) => {
  await scene.floor("stone", { size: 13, y: 0 })
  await player.command("gamemode creative")
  await scene.spawn("oak_boat", "3.5 1 3.5", "{Passengers:[{id:pig},{id:chicken}]}")
  await tp(player, 1.5, 1, 3.5, "-90 20")
  await step(3)
  await player.attack("oak_boat")
  check("the riders", await trace(server, step, 4))
})

test("boat: killed under a player", async (context) => {
  const { scene, player, step, check } = context
  await scene.floor("stone", { size: 13, y: 0 })
  await player.command("gamemode creative")
  await scene.spawn("oak_boat", "3.5 1 3.5", "{}")
  await tp(player, 3.5, 1, 1.5, "0 20")
  await step(3)
  await player.interact("oak_boat")
  await step(2)
  await player.command("kill @e[type=oak_boat]")
  await step(1)
  check("the player", await data(context, "@s", "Pos"))
})

for (const mode of ["survival", "creative"])
  for (const x of [2.5, 2.9])
    test(`boat: ${mode}, a step to ${x} beside or into it`, async (context) => {
      const { scene, player, server, step, check } = context
      await scene.floor("stone", { size: 13, y: 0 })
      await scene.spawn("oak_boat", "3.5 1 3.5", "{}")
      await player.command(`gamemode ${mode}`)
      await tp(player, 1.8, 1, 3.5, "-90 0")
      await step(3)
      await player.tryMoveTo(`${x} 1 3.5`, { yaw: -90, pitch: 0, ground: true })
      await step(1)
      check("both", [await there(server), await data(context, "@s", "Pos")])
      await player.tryMoveTo(`${x} 1.5625 3.5`, { yaw: -90, pitch: 0, ground: true })
      await step(1)
      check("on top", [await there(server), await data(context, "@s", "Pos")])
    })

/** What becomes of the pads, tick by tick, and what somebody who stands by hears and sees of it. */
async function pads(context: Pick<Context, "player" | "server" | "step">, cells: readonly string[], ticks: number, each?: (tick: number) => Promise<void>, identify = true) {
  const { player, server, step } = context
  const seen: string[] = []
  for (let tick = 0; tick < ticks; tick++) {
    await each?.(tick)
    await step(1)
    seen.push(...(await there(server)).map((line) => `${tick}: ${line}`))
  }
  seen.push(...(await answers({ player, step } as never, cells.map((cell) => {
    // Commands take world positions, which in this pond are the scene's moved by 1 64 1.
    const [x, y, z] = cell.split(" ").map(Number)
    return `execute if block ${x! + 1} ${y! + 64} ${z! + 1} lily_pad`
  }))))
  if (identify) {
    // What the items are, once they can be picked up.
    // So that the player does not push the boat into a pad.
    await player.command("kill @e[type=oak_boat]")
    await step(10)
    for (let visit = 0; visit < 6; visit++) {
      await player.command("tp @s @e[type=item,limit=1,sort=nearest]")
      await step(5)
    }
    seen.push(...(await answers({ player, step } as never, ["clear @s lily_pad 0"])))
  }
  // The splashes have a random pitch.
  return { seen, noticed: player.saw("sound", "effect").filter((probe: any) => !/ambient|\.step|splash/.test(probe.sound ?? "")) }
}

/** Water whose surface is below y 2, so a pad lies in the cell at y 2. */
async function pond({ scene, player }: Pick<Context, "scene" | "player">, at: readonly string[]) {
  await scene.place(basin([2, 2], [9, 6], 1))
  await scene.place(Object.fromEntries(at.map((cell) => [cell, "lily_pad"])))
  await player.command("gamerule block_drops true")
  await player.moveTo("4.5 5 -0.5", { yaw: 0, pitch: 30 })
}

test("boat: falls onto a lily pad", async (context) => {
  await pond(context, ["4 2 4"])
  await context.scene.spawn("oak_boat", "4.5 4 4.5")
  const { seen, noticed } = await pads(context, ["4 2 4"], 30)
  context.check("the way", seen)
  context.check("noticed", noticed)
})

// Which of its two drops the player reaches is chance, so this one does not pick them up.
test("boat: drifts into lily pads", async (context) => {
  await pond(context, ["6 2 3", "6 2 4", "7 2 4"])
  await context.scene.spawn("oak_boat", "3.5 1.5 4.3", "{Motion:[0.4d,0d,0d]}")
  const { seen, noticed } = await pads(context, ["6 2 3", "6 2 4", "7 2 4"], 14, undefined, false)
  context.check("the way", seen)
  context.check("noticed", noticed)
})

test("boat: rowed into a lily pad", async (context) => {
  const { player } = context
  await pond(context, ["6 2 4"])
  await context.scene.spawn("oak_boat", "3.5 1.5 4.5")
  await context.step(20)
  await tp(player, 3.5, 3, 2.5)
  await context.step(1)
  await player.interact("oak_boat")
  await context.step(2)
  // At 5.375 its bow is as far as the edge of the pad, which lies a sixteenth into its cell.
  const way = [3.85, 4.2, 4.55, 4.9, 5.25, 5.375, 5.375, 5.375]
  const { seen, noticed } = await pads(context, ["6 2 4"], way.length, async (tick) => {
    await player.drive(`${way[tick]} 1.5 4.5`, { yaw: -90, pitch: 0, ground: false })
  })
  context.check("the way", seen)
  context.check("noticed", noticed)
})

for (const [name, y] of [["on top of", "2.09375"], ["a little above", "2.2"], ["inside", "2"]] as const) {
  test(`boat: put ${name} a lily pad`, async (context) => {
    await pond(context, ["4 2 4"])
    await context.scene.spawn("oak_boat", `4.5 ${y} 4.5`)
    const { seen, noticed } = await pads(context, ["4 2 4"], 6)
    context.check("the way", seen)
    context.check("noticed", noticed)
  })
}

test("boat: beside a lily pad", async (context) => {
  await pond(context, ["4 2 4", "6 2 4"])
  await context.scene.spawn("oak_boat", "5.6875 1.5 4.5", "{NoGravity:1b}")
  const { seen } = await pads(context, ["4 2 4", "6 2 4"], 4)
  context.check("the way", seen)
})
