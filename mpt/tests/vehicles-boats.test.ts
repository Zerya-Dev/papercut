import { type Player, test } from "mpt"
import { basin, items, strip, there, trace } from "./data/vehicles.ts"
import { data, one, rides, sounds } from "./data/riding.ts"

const seen = (player: Player) => ({ learned: rides(player), sounds: sounds(player) })

for (const [kind, height] of [["oak_boat", 4], ["bamboo_raft", 4]] as const) {
  test(`boat: falls to the ground (${kind} from ${height})`, async ({ scene, player, server, step, check }) => {
    await scene.place(strip("stone", [2, 2], [6, 6]))
    await scene.spawn(kind, `4.5 ${height} 4.5`)
    check("the way", await trace(server, step, 30))
    check("seen", sounds(player))
  })
}

for (const ground of ["stone", "ice", "slime_block"]) {
  test(`boat: slides over the ground (${ground})`, async ({ scene, server, step, check }) => {
    await scene.place(strip(ground, [2, 2], [14, 5]))
    await scene.spawn("oak_boat", "3.5 1 3.5", "{Motion:[0.6d,0d,0.1d]}")
    check("the way", await trace(server, step, 30))
  })
}

for (const [name, y] of [["dropped from above", 6], ["put under water", 1]] as const) {
  test(`boat: in still water (${name})`, async ({ scene, player, server, step, check }) => {
    await scene.place(basin([2, 2], [6, 6], 3))
    await scene.spawn("oak_boat", `4.5 ${y} 4.5`, "{Motion:[0.2d,0d,0d]}")
    check("the way", await trace(server, step, 60))
    check("seen", sounds(player))
  })
}

test("boat: flowing water carries it", async ({ scene, server, step, check }) => {
  const channel: Record<string, string> = strip("stone", [1, 2], [12, 4])
  for (let x = 1; x <= 12; x++) {
    channel[`${x} 1 2`] = "stone"
    channel[`${x} 1 4`] = "stone"
    if (x <= 8) channel[`${x} 1 3`] = x === 1 ? "water" : `water[level=${x - 1}]`
  }
  await scene.place(channel)
  await scene.spawn("oak_boat", "3.5 2 3.0")
  check("the way", await trace(server, step, 50))
})

for (const [name, bottom, drag, rider] of [
  ["up", "soul_sand", "false", false],
  ["down", "magma_block", "true", false],
  ["down", "magma_block", "true", true],
] as const) {
  test(`boat: over a bubble column (${name}${rider ? ", with a pig" : ""})`, async ({ scene, player, server, step, check }) => {
    await scene.place(basin([3, 3], [4, 4], 3, `bubble_column[drag=${drag}]`, bottom))
    await scene.spawn("oak_boat", "4.0 4 4.0")
    if (rider) await scene.spawn("pig", "4.0 4.6 4.0", "{NoAI:1b}", { seed: "1" })
    check("the way", await trace(server, step, 90))
    check("seen", seen(player).learned)
  })
}

for (const kind of ["oak_boat", "oak_chest_boat"]) {
  test(`boat: mobs beside it get in (${kind})`, async ({ scene, player, server, step, check }) => {
    await scene.floor("stone", { size: 15 })
    await scene.spawn(kind, "4.5 1 4.5", "{Rotation:[90f,0f]}")
    await scene.spawn("pig", "5.5 1 4.5", "{NoAI:1b}", { seed: "1" })
    await scene.spawn("cow", "3.5 1 4.5", "{NoAI:1b}", { seed: "2" })
    await scene.spawn("chicken", "4.5 1 5.4", "{NoAI:1b}", { seed: "3" })
    check("the way", await trace(server, step, 6))
    check("seen", seen(player).learned)
  })
}

for (const mob of ["iron_golem", "spider", "zombie", "creaking"]) {
  test(`boat: what gets in and what is pushed (${mob})`, async ({ scene, server, step, check }) => {
    await scene.floor("stone", { size: 15 })
    await scene.spawn("oak_boat", "4.5 1 4.5")
    await scene.spawn(mob, "5.4 1 4.6", "{NoAI:1b}", { seed: "1" })
    check("the way", await trace(server, step, 8))
  })
}

test("boat: two boats push each other", async ({ scene, server, step, check }) => {
  await scene.floor("stone", { size: 15 })
  await scene.spawn("oak_boat", "4.5 1 4.5")
  await scene.spawn("oak_chest_boat", "5.3 1 4.8")
  check("the way", await trace(server, step, 20))
})

test("boat: a player gets in, steers and gets off", async ({ scene, player, server, step, check }) => {
  await scene.floor("stone", { size: 15 })
  await scene.place({ "3 1 8": "stone" })
  await player.command("gamemode survival")
  await player.moveTo("1.5 1 3.5", { yaw: -90, pitch: 30, ground: true })
  await scene.spawn("oak_boat", "3.5 1 3.5")
  await step(2)
  await player.interact("oak_boat")
  await step(2)
  const where = async () => [...(await there(server)), ...(await data({ player, step } as never, "Tester", "Pos", "Rotation"))]
  check("in", await where())
  for (const z of [3.8, 4.2, 4.6]) {
    await player.drive(`3.5 1 ${z}`, { yaw: 20, pitch: 0, ground: true })
    await step(1)
  }
  check("driven", await where())
  await player.drive("3.5 1 16", { yaw: 0, pitch: 0, ground: true })
  await step(2)
  check("too far at once", await where())
  for (const z of [5.4, 6.2, 7.0, 7.8]) {
    await player.drive(`3.5 1 ${z}`, { yaw: 0, pitch: 0, ground: true })
    await step(1)
  }
  check("into a wall", await where())
  await player.drive("3.5 1.6 6.2", { yaw: 0, pitch: 0, ground: false })
  await step(2)
  check("lifted", await where())
  await player.sneak()
  await step(3)
  check("off", await where())
  check("seen", seen(player))
})

for (const [kind, yaw] of [["oak_boat", 0], ["bamboo_raft", 90]] as const) {
  test(`boat: a player behind a pig (${kind}, yaw ${yaw})`, async ({ scene, player, server, step, check }) => {
    await scene.floor("stone", { size: 15 })
    await player.command("gamemode survival")
    await player.moveTo("1.5 1 3.5", { yaw: -90, pitch: 30, ground: true })
    await scene.spawn(kind, "3.5 1 3.5", `{Rotation:[${yaw}f,0f]}`)
    await scene.spawn("pig", "3.5 1 3.5", "{NoAI:1b}", { seed: "1" })
    await step(3)
    await player.interact(kind)
    await step(3)
    check("two", [...(await there(server)), ...(await data({ player, step } as never, "Tester", "Pos"))])
    await scene.spawn("cow", "4.4 1 3.5", "{NoAI:1b}", { seed: "2" })
    check("a third", await trace(server, step, 4))
    await player.sneak()
    await step(3)
    check("off", [...(await there(server)), ...(await data({ player, step } as never, "Tester", "Pos"))])
  })
}

for (const [name, item, gap] of [
  ["a fist every tick", "air", 1], ["a fist, rested", "air", 5], ["a fist, slowly", "air", 12],
  ["a wooden sword", "wooden_sword", 15],
] as const) {
  test(`boat: breaks or not (${name})`, async ({ scene, player, server, step, check }) => {
    await scene.floor("stone", { size: 9 })
    await player.command("gamemode survival")
    await player.command("gamerule entity_drops true")
    await player.moveTo("1.5 1 3.5", { yaw: -90, pitch: 30, ground: true })
    await scene.spawn("spruce_boat", "3.5 1 3.5", '{CustomName:"Nelly"}')
    if (item !== "air") await player.give(item, 1, { slot: "hotbar.0" })
    await step(20)
    let punches = 0
    while (punches < 12 && (await server.entities("spruce_boat")).length > 0) {
      await player.attack("spruce_boat")
      await step(1)
      punches++
      if ((await server.entities("spruce_boat")).length > 0 && gap > 1) await step(gap - 1)
    }
    check("punches", punches)
    check("dropped", await items({ player, step }))
    check("seen", sounds(player))
  })
}

for (const [name, mode, drops] of [["in creative", "creative", true], ["without entity_drops", "survival", false]] as const) {
  test(`boat: punched ${name}`, async ({ scene, player, server, step, check }) => {
    await scene.floor("stone", { size: 9 })
    await player.command(`gamemode ${mode}`)
    await player.command(`gamerule entity_drops ${drops}`)
    await player.moveTo("1.5 1 3.5", { yaw: -90, pitch: 30, ground: true })
    await scene.spawn("oak_boat", "3.5 1 3.5")
    await step(2)
    const left: number[] = []
    for (let punch = 0; punch < 6; punch++) {
      if ((await server.entities("oak_boat")).length > 0) await player.attack("oak_boat")
      await step(1)
      left.push((await server.entities()).filter((entity) => entity.type !== "player").length)
    }
    check("left", left)
  })
}

for (const [name, yaw, pitch] of [["ahead", -90, 40]] as const) {
  test(`boat: placed by hand on the ground (${name})`, async ({ scene, player, server, step, check }) => {
    await scene.floor("stone", { size: 9 })
    await player.command("gamemode survival")
    await player.moveTo("0.5 1 3.5", { yaw, pitch, ground: true })
    await player.give("oak_boat", 1, { slot: "hotbar.0" })
    await step(2)
    await player.useAhead(0.1)
    await step(3)
    check("there", await there(server))
    check("left in the hand", player.inventory)
  })
}

test("boat: placed by hand on water", async ({ scene, player, server, step, check }) => {
  await scene.place({ ...basin([2, 2], [6, 6], 1), "0 0 3": "stone", "0 1 3": "stone" })
  await player.command("gamemode survival")
  await player.moveTo("0.5 2 3.5", { yaw: -90, pitch: 30, ground: true })
  await player.give("birch_chest_boat", 1, { slot: "hotbar.0" })
  await step(2)
  await player.useAhead(0.1)
  check("there", await trace(server, step, 8))
})

test("boat: not placed where it does not fit", async ({ scene, player, server, step, check }) => {
  await scene.floor("stone", { size: 9 })
  await scene.place({ "4 1 3": "stone", "4 2 3": "stone" })
  await player.command("gamemode survival")
  await player.moveTo("1.5 1 3.5", { yaw: -90, pitch: 30, ground: true })
  await player.give("oak_boat", 1, { slot: "hotbar.0" })
  await step(2)
  await player.useAhead(0.1)
  await step(3)
  check("there", await there(server))
  check("in the hand", player.inventory)
})

test("boat: a chest boat keeps its things and drops them", async ({ scene, player, server, step, check }) => {
  await scene.floor("stone", { size: 9 })
  await player.moveTo("1.5 1 3.5", { yaw: -90, pitch: 30, ground: true })
  await scene.spawn("oak_chest_boat", "3.5 1 3.5")
  await player.give("diamond", 3, { slot: "hotbar.0" })
  await step(2)
  await player.sneak()
  await player.interact("oak_chest_boat")
  await step(2)
  const chest = player.window()!
  check("opened", chest)
  await chest.put("diamond", 2)
  await chest.close()
  await player.sneak(false)
  await step(1)
  await server.restart()
  await player.join()
  await step(3)
  check("kept", await data({ player, step } as never, one("oak_chest_boat"), "Items", "Pos"))
  await player.command("gamemode survival")
  await player.command("gamerule entity_drops true")
  await player.moveTo("1.5 1 3.5", { yaw: -90, pitch: 30, ground: true })
  await player.give("iron_sword", 1, { slot: "hotbar.0" })
  await step(20)
  for (let punch = 0; punch < 3 && (await server.entities("oak_chest_boat")).length > 0; punch++) {
    await player.attack("oak_chest_boat")
    await step(1)
  }
  check("dropped", (await items({ player, step })).sort())
})

test("boat: a pig in a boat is there after a restart", async ({ scene, player, server, step, check }) => {
  await scene.floor("stone", { size: 9 })
  await scene.spawn("oak_boat", "3.5 1 3.5", "{Rotation:[37f,0f]}")
  await scene.spawn("pig", "3.5 1 3.5", "{NoAI:1b}", { seed: "1" })
  await step(5)
  check("before", await there(server))
  await server.restart()
  await player.join()
  await step(3)
  check("after", await there(server))
})
