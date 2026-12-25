import { test } from "mpt"

// Several things happen in one tick in these scenes, and their order decides the result.

test("repeater: the locking repeater ticks before the locked one", async ({ scene, player, step }) => {
  await scene.place({
    "0 0 0": "stone",
    "1 0 0": "stone",
    "1 0 1": "stone",
    "1 0 2": "stone",
    "2 0 0": "stone",
    "2 0 1": "stone",
    "2 0 2": "stone",
    "0 1 0": "lever[face=floor]",
    "1 1 0": "redstone_wire[east=side,south=side,west=side]",
    "1 1 1": "redstone_wire[north=side,south=side]",
    "1 1 2": "redstone_wire[east=side,north=side]",
    "2 1 2": "redstone_wire[north=side,west=side]",
    "2 1 0": "repeater[facing=west]",
    "2 1 1": "repeater[facing=south]",
    "3 1 0": "redstone_lamp",
  })
  await player.use("0 1 0")
  await step(8)
  await player.use("0 1 0")
  await step(12)
})

test("redstone torch: mutual pair, the one released first wins", async ({ scene, player, step }) => {
  await scene.place({
    "0 0 1": "stone",
    "0 0 2": "stone",
    "1 0 2": "stone",
    "2 0 0": "stone",
    "2 0 2": "stone",
    "3 0 2": "stone",
    "0 1 0": "stone",
    "3 1 0": "stone",
    "0 2 0": "lever[face=floor,powered=true]",
    "3 2 0": "lever[face=floor,powered=true]",
    "1 1 0": "redstone_wall_torch[facing=east,lit=false]",
    "2 1 0": "redstone_wire[east=side,west=side]",
    "3 1 1": "redstone_wall_torch[facing=south,lit=false]",
    "3 1 2": "redstone_wire[north=side,west=side]",
    "2 1 2": "redstone_wire[east=side,west=side]",
    "1 1 2": "redstone_wire[east=side,west=side]",
    "0 1 2": "redstone_wire[east=side,north=side]",
    "0 1 1": "redstone_wire[north=side,south=side]",
  })
  await player.use("3 2 0")
  await player.use("0 2 0")
  await step(8)
})
