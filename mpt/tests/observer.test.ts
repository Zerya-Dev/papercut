import { test } from "mpt"

test("observer: change in front gives a 2-tick pulse at the back", async ({ scene, player, step }) => {
  await scene.place({
    "0 0 0": "stone",
    "0 1 0": "lever[face=floor]",
    "1 1 0": "observer[facing=west]",
    "2 1 0": "redstone_lamp",
    "1 2 0": "redstone_lamp",
  })
  await player.use("0 1 0")
  await step(10)
  await player.use("0 1 0")
  await step(10)
})

test("observer: ignores changes at its sides", async ({ scene, player, step }) => {
  await scene.place({ "1 1 1": "observer[facing=west]", "2 1 1": "redstone_lamp" })
  await player.hold("stone")
  await player.use("1 1 1", { face: "up" })
  await player.use("1 1 1", { face: "north" })
  await step(8)
  await player.use("1 1 1", { face: "west" })
  await step(10)
})

test("observer: misses a change during its own pulse", async ({ scene, player, step }) => {
  await scene.place({ "0 0 0": "stone", "0 1 0": "lever[face=floor]", "1 1 0": "observer[facing=west]" })
  await player.use("0 1 0")
  await step(1)
  await player.use("0 1 0")
  await step(2)
  await player.use("0 1 0")
  await step(8)
  await player.use("0 1 0")
  await step(8)
})

test("observer: two facing each other form a clock", async ({ scene, player, step }) => {
  await scene.place({ "0 0 1": "observer[facing=east]", "1 0 1": "observer[facing=west]", "0 1 1": "stone" })
  await player.break("0 1 1")
  await step(4)
  await player.break("1 0 1")
  await step(4)
  await player.hold("observer")
  await player.moveTo("4.5 0 1.5", { yaw: 90 })
  await player.use("0 0 1", { face: "east" })
  await step(20)
})

test("observer: powers wire, a repeater and a torch at its back", async ({ scene, player, step }) => {
  await scene.place({
    "0 0 0": "stone",
    "0 1 0": "lever[face=floor]",
    "1 1 0": "observer[facing=west]",
    "2 0 0": "stone",
    "3 0 0": "stone",
    "2 1 0": "redstone_wire[east=side,west=side]",
    "3 1 0": "repeater[facing=west,delay=2]",
    "0 1 2": "observer[facing=north]",
    "0 1 3": "stone",
    "0 2 3": "redstone_torch",
    "0 1 1": "redstone_lamp",
  })
  await player.use("0 1 0")
  await step(16)
})

test("observer: redstone wire connects only to its back", async ({ scene, player, step }) => {
  await scene.place({ "1 0 1": "stone", "0 1 1": "observer[facing=west]", "1 1 0": "observer[facing=west]", "2 1 1": "observer[facing=west]" })
  await player.hold("redstone")
  await player.use("1 0 1")
  await step(8)
})

test("observer: facing when placed by a player", async ({ scene, player, step }) => {
  await scene.place({ "0 0 2": "stone", "2 0 0": "stone" })
  await player.hold("observer")
  await player.moveTo("0.5 3 2.5", { yaw: 0, pitch: 80 })
  await player.use("0 0 2")
  await step(2)
  await player.moveTo("2.5 1 3.5", { yaw: 180, pitch: 10 })
  await player.use("2 0 0")
  await step(6)
})

test("observer: a chain passes one pulse along", async ({ scene, player, step }) => {
  await scene.place({
    "0 1 0": "stone",
    "1 1 0": "observer[facing=west]",
    "2 1 0": "observer[facing=west]",
    "3 1 0": "observer[facing=west]",
    "4 1 0": "redstone_lamp",
  })
  await player.break("0 1 0")
  await step(20)
})

test("observer: breaking it during its pulse removes the power", async ({ scene, player, step }) => {
  await scene.place({ "0 1 0": "stone", "1 1 0": "observer[facing=west]", "2 1 0": "stone", "3 1 0": "redstone_lamp" })
  await player.break("0 1 0")
  await step(2)
  await player.break("1 1 0")
  await step(8)
})
