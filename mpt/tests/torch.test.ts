import { test } from "mpt"

test("redstone torch: each one in a tower inverts the one below", async ({ scene, player, step }) => {
  await scene.place({
    "0 0 0": "stone",
    "0 1 0": "redstone_torch",
    "0 2 0": "stone",
    "0 3 0": "redstone_torch[lit=false]",
    "0 4 0": "stone",
    "0 5 0": "redstone_torch",
    "0 6 0": "redstone_lamp[lit=true]",
    "1 0 0": "lever[face=wall,facing=east]",
  })
  await player.use("1 0 0")
  await step(8)
  await player.use("1 0 0")
  await step(12)
})

test("redstone torch: burns out in a short loop, then recovers", async ({ scene, player, step }) => {
  await scene.place({
    "0 0 0": "stone",
    "1 0 0": "redstone_wall_torch[facing=east]",
    "0 1 0": "redstone_wire[east=up,west=side]",
    "1 1 0": "stone",
    "1 2 0": "redstone_wire[east=side,west=side]",
    "2 2 0": "stone",
  })
  await player.break("2 2 0")
  await step(240)
})

test("redstone torch: ignores a 1-tick pulse, reacts to 2 ticks", async ({ scene, player, step }) => {
  await scene.place({ "0 0 0": "stone", "0 1 0": "lever[face=floor]", "1 0 0": "redstone_wall_torch[facing=east]" })
  await player.use("0 1 0")
  await step(1)
  await player.use("0 1 0")
  await step(6)
  await player.use("0 1 0")
  await step(2)
  await player.use("0 1 0")
  await step(6)
})

test("redstone torch: breaks with its block", async ({ scene, player, step }) => {
  await scene.place({
    "0 0 0": "stone",
    "0 1 0": "redstone_torch",
    "0 2 0": "redstone_lamp[lit=true]",
    "1 0 0": "redstone_wall_torch[facing=east]",
    "2 0 0": "redstone_lamp[lit=true]",
  })
  await player.break("0 0 0")
  await step(8)
})
