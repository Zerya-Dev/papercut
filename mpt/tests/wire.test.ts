import { test } from "mpt"

test("redstone wire: climbs a block until a block above cuts it", async ({ scene, player, step }) => {
  await scene.place({
    "0 0 0": "stone",
    "1 0 0": "stone",
    "2 0 0": "stone",
    "3 0 0": "stone",
    "3 1 0": "stone",
    "0 1 0": "lever[face=floor]",
    "1 1 0": "redstone_wire[east=side,west=side]",
    "2 1 0": "redstone_wire[east=up,west=side]",
    "3 2 0": "redstone_wire[east=side,west=side]",
  })
  await player.use("0 1 0")
  await step(2)
  await player.hold("stone")
  await player.use("2 1 0")
  await step(2)
  await player.break("2 2 0")
  await step(2)
})

test("redstone wire: glass above does not cut a climbing wire", async ({ scene, player, step }) => {
  await scene.place({
    "0 0 0": "stone",
    "1 0 0": "stone",
    "1 1 0": "stone",
    "0 1 0": "redstone_wire[east=up,west=side]",
    "1 2 0": "redstone_wire[east=side,west=side]",
    "-1 0 0": "stone",
    "-1 1 0": "lever[face=floor]",
  })
  await player.use("-1 1 0")
  await step(2)
  await player.hold("glass")
  await player.use("0 1 0")
  await step(2)
  await player.break("0 2 0")
  await player.hold("stone")
  await player.use("0 1 0")
  await step(2)
})

test("redstone wire: climbs glass but does not run down from it", async ({ scene, player, step }) => {
  await scene.place({
    "0 0 0": "stone",
    "1 0 0": "stone",
    "1 1 0": "glass",
    "2 0 0": "stone",
    "2 1 0": "stone",
    "-1 0 0": "stone",
    "-1 1 0": "lever[face=floor]",
    "0 1 0": "redstone_wire[east=up,west=side]",
    "1 2 0": "redstone_wire[east=side,west=side]",
    "2 2 0": "lever[face=floor]",
  })
  await player.use("-1 1 0")
  await step(2)
  await player.use("-1 1 0")
  await step(2)
  await player.use("2 2 0")
  await step(2)
})

test("redstone wire: breaks with its block, the rest loses power", async ({ scene, player, step }) => {
  await scene.place({
    "0 0 0": "stone",
    "1 0 0": "stone",
    "2 0 0": "stone",
    "3 0 0": "stone",
    "0 1 0": "lever[face=floor,powered=true]",
    "1 1 0": "redstone_wire[east=side,west=side,power=15]",
    "2 1 0": "redstone_wire[east=side,west=side,power=14]",
    "3 1 0": "redstone_wire[east=side,west=side,power=13]",
    "4 1 0": "redstone_lamp[lit=true]",
  })
  await player.break("2 0 0")
  await step(8)
})

test("redstone wire: placed, takes shape and power from neighbours", async ({ scene, player, step }) => {
  await scene.place({
    "0 0 0": "stone",
    "1 0 0": "stone",
    "1 0 1": "stone",
    "1 1 1": "stone",
    "2 0 0": "stone",
    "1 0 -1": "redstone_lamp",
    "0 1 0": "redstone_block",
    "1 2 1": "redstone_wire[east=side,west=side,north=side,south=side]",
    "2 1 0": "repeater[facing=west]",
  })
  await player.hold("redstone")
  await player.use("1 0 0")
  await step(5)
  await player.break("0 1 0")
  await step(8)
})

test("redstone wire: powers the block below and those it points at", async ({ scene, player, step }) => {
  await scene.place({
    "0 0 0": "stone",
    "0 1 0": "lever[face=floor]",
    "1 0 0": "stone",
    "1 1 0": "redstone_wire[east=side,west=side]",
    "2 1 0": "stone",
    "3 1 0": "redstone_lamp",
    "1 0 1": "redstone_lamp",
    "1 1 -1": "redstone_lamp",
    "1 1 1": "redstone_lamp",
  })
  await player.use("0 1 0")
  await step(3)
  await player.use("0 1 0")
  await step(6)
})
