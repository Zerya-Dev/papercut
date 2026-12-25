import { test } from "mpt"

const two = { players: ["Alex", "Sam"] } as const

test("two players see each other", two, async ({ scene, players: { Alex, Sam }, step }) => {
  await scene.place({ "0 0 0": "stone", "0 1 0": "lever[face=floor]", "1 0 0": "redstone_lamp" })
  await step(4)
  await Alex.moveTo("1.5 2 0.5", { yaw: 90, pitch: 20 })
  await step(4)
  await Alex.moveTo("1.5 2 0.5", { yaw: 180, pitch: -20 })
  await step(4)
  await Alex.hold("stone")
  await step(4)
  await Alex.use("0 0 0", { face: "north" })
  await step(2)
  await Alex.break("0 0 -1")
  await step(2)
  await Sam.use("0 1 0")
  await step(4)
  await Alex.hold("diamond_sword")
  await step(4)
})

test("two players use commands", two, async ({ scene, players: { Alex, Sam }, step }) => {
  await scene.place({ "0 0 0": "stone" })
  await Alex.command("setblock 1 65 1 redstone_lamp[lit=true]")
  await step(2)
  await Alex.command("setblock 1 65 1 redstone_lamp[lit=true]")
  await step(2)
  await Alex.command("setblock ~ ~2 ~ minecraft:stone")
  await step(2)
  await Alex.command("tp 10 70 -20.5")
  await step(2)
  await Alex.command("tp Sam ~ ~1 ~ 90 0")
  await step(2)
  await Alex.command("tp Alex 0 66 0")
  await step(2)
  await Alex.command("tp Sam")
  await step(2)
  await Sam.command("time set 1000")
  await step(2)
  await Sam.command("time set midnight")
  await step(2)
  await Sam.command("time add 100")
  await step(2)
  await Sam.command("gamemode spectator")
  await step(4)
  await Sam.command("gamemode spectator")
  await step(2)
  await Sam.command("gamemode creative Alex")
  await step(2)
  await Sam.command("gamemode creative")
  await step(4)
})

test("mistakes in commands", async ({ scene, player, step }) => {
  await scene.place({ "0 0 0": "stone" })
  for (const text of ["nothing here", "setblock 1 65", "setblock 1 65 1 stone[lit=true]", "setblock 1 65 1 nothing", "time set x", "gamemode wrong", "tp Nobody", "setblock 1 400 1 stone"]) {
    await player.command(text)
    await step(1)
  }
})

test("a player walks away and comes back to a lit room", async ({ scene, player, step }) => {
  const blocks: Record<string, string> = { "1 1 1": "glowstone", "9 0 2": "redstone_wire", "9 -1 2": "stone", "20 3 0": "lever[face=floor]", "20 2 0": "glass" }
  for (let x = -4; x <= 4; x++) {
    for (let z = -4; z <= 4; z++) {
      blocks[`${x} 0 ${z}`] = "stone"
      blocks[`${x} 5 ${z}`] = "stone"
      if (Math.max(Math.abs(x), Math.abs(z)) === 4 && x !== 0) for (let y = 1; y < 5; y++) blocks[`${x} ${y} ${z}`] = "stone"
    }
  }
  await scene.place(blocks)
  await step(1)
  await player.moveTo("0 9 0.5")
  await step(1)
  // Farther than the view distance of a test player, so that the room comes back as new chunks.
  for (const x of [8, 16, 24, 32, 40, 48, 56, 64, 72, 80, 72, 64, 56, 48, 40, 32, 24, 16, 8]) {
    await player.moveTo(`${x} 9 0.5`)
    await step(2)
  }
})
