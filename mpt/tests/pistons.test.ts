import { test } from "mpt"

test("piston: extending sends a block update to a lamp beside it", async ({ scene, player, step }) => {
  await scene.place({
    "0 1 1": "redstone_torch",
    "0 2 1": "redstone_lamp",
    "1 2 1": "piston[facing=up]",
    "2 1 1": "stone",
    "2 2 1": "lever[face=floor]",
  })
  await player.use("2 2 1")
  await step(6)
})

test("piston: extending gives an observer beside it a shape update", async ({ scene, player, step }) => {
  await scene.place({
    "0 1 0": "stone",
    "0 2 0": "lever[face=floor]",
    "1 1 0": "piston[facing=up]",
    "2 1 0": "observer[facing=west]",
  })
  await player.use("0 2 0")
  await step(8)
})

test("piston: powered, stays retracted when an observer arrives", async ({ scene, player, step }) => {
  await scene.place({
    "2 1 1": "stone",
    "2 2 1": "lever[face=floor]",
    "1 2 1": "sticky_piston[facing=up]",
    "1 3 1": "observer[facing=down]",
  })
  await player.use("2 2 1")
  await step(5)
  await player.use("2 2 1")
  await step(2)
  await player.use("2 2 1")
  await step(12)
})

test("observer: moved while powered, updates the block behind it", async ({ scene, player, step }) => {
  await scene.place({
    "0 1 1": "stone",
    "0 2 1": "lever[face=floor]",
    "1 1 1": "observer[facing=west]",
    "1 2 1": "sticky_piston[facing=down]",
    "2 0 1": "stone",
    "2 1 1": "redstone_lamp",
  })
  await player.use("0 2 1")
  await step(4)
  await player.use("0 2 1")
  await step(12)
})
