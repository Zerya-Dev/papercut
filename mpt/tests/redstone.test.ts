import { test } from "mpt"

test("redstone lamp: turned on and off by a lever", async ({ scene, player, step }) => {
  await scene.place({ "0 0 0": "stone", "0 1 0": "lever[face=floor]", "1 0 0": "redstone_lamp" })
  await player.use("0 1 0")
  await step(5)
  await player.use("0 1 0")
  await step(10)
})

test("redstone lamp: turn-off delay after its lever", async ({ scene, player, until, check }) => {
  await scene.place({ "0 0 0": "stone", "0 1 0": "lever[face=floor,powered=true]", "1 0 0": "redstone_lamp[lit=true]" })
  await player.use("0 1 0")
  await until({ "0 1 0": "lever[powered=false]" }, { max: 5 })
  check("ticks from lever to lamp", await until({ "1 0 0": "redstone_lamp[lit=false]" }, { max: 40 }))
})

test("redstone wire: loses power with distance", async ({ scene, player, step }) => {
  await scene.place({
    "0 0 0": "stone",
    "1 0 0": "stone",
    "2 0 0": "stone",
    "3 0 0": "stone",
    "0 1 0": "lever[face=floor]",
    "1 1 0": "redstone_wire[east=side,west=side]",
    "2 1 0": "redstone_wire[east=side,west=side]",
    "3 1 0": "redstone_wire[east=side,west=side]",
  })
  await player.use("0 1 0")
  await step(3)
  await player.use("0 1 0")
  await step(3)
})

test("repeater: delays a signal by its setting", async ({ scene, player, step }) => {
  await scene.place({
    "0 0 0": "stone",
    "1 0 0": "stone",
    "2 0 0": "stone",
    "0 1 0": "lever[face=floor]",
    "1 1 0": "repeater[facing=west]",
    "2 1 0": "redstone_lamp",
  })
  await player.use("1 1 0")
  await step(2)
  await player.use("0 1 0")
  await step(10)
  await player.use("0 1 0")
  await step(20)
})
