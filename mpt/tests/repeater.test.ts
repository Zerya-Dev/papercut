import { test } from "mpt"

for (const delay of [1, 2, 3, 4]) {
  test(`repeater: stretches a short pulse to its delay (delay ${delay})`, async ({ scene, player, step }) => {
    await scene.place({
      "0 0 0": "stone",
      "1 0 0": "stone",
      "0 1 0": "lever[face=floor]",
      "1 1 0": `repeater[facing=west,delay=${delay}]`,
      "2 1 0": "redstone_lamp",
    })
    await player.use("0 1 0")
    await step(1)
    await player.use("0 1 0")
    await step(30)
  })
}

test("repeater: locked, keeps its state until unlocked", async ({ scene, player, step }) => {
  await scene.place({
    "1 0 0": "stone",
    "0 0 0": "stone",
    "1 0 1": "stone",
    "1 0 2": "stone",
    "0 1 0": "lever[face=floor]",
    "1 1 0": "repeater[facing=west]",
    "1 1 1": "repeater[facing=south]",
    "1 1 2": "lever[face=floor]",
    "2 1 0": "redstone_lamp",
  })
  await player.use("1 1 2")
  await step(4)
  await player.use("0 1 0")
  await step(6)
  await player.use("1 1 2")
  await step(6)
  await player.use("1 1 2")
  await step(4)
  await player.use("0 1 0")
  await step(6)
  await player.use("1 1 2")
  await step(12)
})

test("repeater: locked before its delay ends, does not switch", async ({ scene, player, step }) => {
  await scene.place({
    "1 0 0": "stone",
    "0 0 0": "stone",
    "1 0 1": "stone",
    "1 0 2": "stone",
    "0 1 0": "lever[face=floor]",
    "1 1 0": "repeater[facing=west,delay=4]",
    "1 1 1": "repeater[facing=south]",
    "1 1 2": "lever[face=floor]",
  })
  await player.use("0 1 0")
  await step(1)
  await player.use("1 1 2")
  await step(12)
  await player.use("1 1 2")
  await step(12)
})

test("repeater: a chain passes a pulse on", async ({ scene, player, step }) => {
  await scene.place({
    "0 0 0": "stone",
    "1 0 0": "stone",
    "2 0 0": "stone",
    "3 0 0": "stone",
    "0 1 0": "lever[face=floor]",
    "1 1 0": "repeater[facing=west]",
    "2 1 0": "repeater[facing=west,delay=3]",
    "3 1 0": "repeater[facing=west,delay=2]",
    "4 1 0": "redstone_lamp",
  })
  await player.use("0 1 0")
  await step(2)
  await player.use("0 1 0")
  await step(30)
})

test("repeater: input only from the back, output only to the front", async ({ scene, player, step }) => {
  await scene.place({
    "1 0 1": "stone",
    "0 0 1": "stone",
    "2 0 1": "stone",
    "1 0 0": "stone",
    "1 1 1": "repeater[facing=west]",
    "0 1 1": "lever[face=floor]",
    "1 1 0": "lever[face=floor]",
    "2 1 1": "stone",
    "3 1 1": "redstone_lamp",
    "2 1 2": "redstone_lamp",
    "1 1 2": "redstone_lamp",
  })
  await player.use("1 1 0")
  await step(5)
  await player.use("0 1 1")
  await step(5)
  await player.use("0 1 1")
  await step(12)
})

test("repeater: placed next to power, turns on by itself", async ({ scene, player, step }) => {
  await scene.place({ "1 0 1": "stone", "1 1 2": "redstone_block", "1 1 0": "redstone_lamp" })
  await player.moveTo("1.5 1 5.5", { yaw: 180, pitch: 30 })
  await player.hold("repeater")
  await player.use("1 0 1")
  await step(8)
  await player.break("1 0 1")
  await step(8)
})

test("repeater: rechecks its lock when the block below changes", async ({ scene, player, step }) => {
  await scene.place({
    "0 1 0": "redstone_lamp",
    "0 2 0": "repeater[facing=north,locked=true]",
    "1 1 0": "stone",
    "2 1 0": "lever[face=wall,facing=east]",
  })
  await player.use("2 1 0")
  await step(4)
})

test("repeater: locked by another repeater at its side", async ({ scene, player, step }) => {
  await scene.place({
    ...Object.fromEntries([0, 1, 2].flatMap((x) => [0, 1, 2].map((z) => [`${x} 0 ${z}`, "stone"]))),
    "0 1 0": "lever[face=floor]",
    "1 1 0": "repeater[facing=west]",
    "2 1 0": "redstone_lamp",
    "1 1 1": "repeater[facing=south]",
    "1 1 2": "lever[face=floor]",
  })
  await player.use("1 1 2")
  await step(5)
  await player.use("0 1 0")
  await step(5)
  await player.use("1 1 2")
  await step(10)
})
