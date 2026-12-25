import { test } from "mpt"

test("redstone block: powers from placement until it is broken", async ({ scene, player, step }) => {
  await scene.place({
    "0 0 1": "stone",
    "-1 1 1": "redstone_lamp",
    "0 1 0": "redstone_wire[north=side,south=side]",
    "0 0 0": "stone",
    "0 1 -1": "redstone_lamp",
    "1 0 1": "stone",
    "1 1 1": "repeater[facing=west]",
    "2 1 1": "redstone_lamp",
    "0 2 2": "stone",
    "0 1 2": "redstone_lamp",
    "0 2 3": "redstone_lamp",
  })
  await player.hold("redstone_block")
  await player.use("0 0 1")
  await step(6)
  await player.break("0 1 1")
  await step(10)
})

test("redstone block: does not power through a solid block", async ({ scene, player, step }) => {
  await scene.place({ "0 0 0": "stone", "0 1 1": "stone", "0 1 2": "redstone_lamp", "1 1 0": "stone", "2 1 0": "redstone_wire", "2 0 0": "stone", "0 2 0": "redstone_lamp" })
  await player.hold("redstone_block")
  await player.use("0 0 0")
  await step(3)
  await player.use("0 1 1", { face: "up" })
  await step(3)
  await player.use("1 1 0", { face: "up" })
  await step(3)
})

test("redstone block: turns off a torch standing on it", async ({ scene, player, step }) => {
  await scene.place({ "0 0 0": "stone", "0 1 0": "redstone_block", "1 1 0": "stone", "1 2 0": "redstone_torch", "0 2 0": "redstone_torch" })
  await player.hold("redstone")
  await player.use("0 0 0", { face: "east" })
  await player.break("0 1 0")
  await step(4)
  await player.hold("redstone_block")
  await player.use("0 0 0")
  await step(3)
  await player.hold("redstone_torch")
  await player.use("0 1 0")
  await step(6)
})
