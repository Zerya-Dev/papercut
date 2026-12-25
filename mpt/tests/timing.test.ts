import { test } from "mpt"

test("piston: sticky extend and retract timing", async ({ scene, player, step }) => {
  await scene.place({ "0 0 0": "stone", "0 1 0": "lever[face=floor]", "1 0 0": "sticky_piston[facing=up]", "1 1 0": "stone" })
  await player.use("0 1 0")
  await step(8)
  await player.use("0 1 0")
  await step(8)
})

test("block: sand falls until it lands", async ({ scene, player, step }) => {
  await scene.place({ "0 0 0": "stone", "0 3 0": "torch", "0 4 0": "sand", "1 0 0": "stone" })
  await player.break("0 3 0")
  await step(20)
})

test("water: spreads over a floor", async ({ scene, player, step }) => {
  const floor: Record<string, string> = {}
  for (let x = 0; x < 4; x++) for (let z = 0; z < 3; z++) floor[`${x} 0 ${z}`] = "stone"
  await scene.place({ ...floor, "0 1 1": "water", "1 1 1": "stone", "0 1 0": "stone", "0 1 2": "stone", "-1 1 1": "stone" })
  await player.break("1 1 1")
  await step(30)
})

test("button: releases itself after its time", async ({ scene, player, step }) => {
  await scene.place({ "0 0 0": "stone", "0 1 0": "stone_button[face=floor]", "1 0 0": "redstone_lamp" })
  await player.use("0 1 0")
  await step(40)
})

test("observer: pulse timing after a change", async ({ scene, player, step }) => {
  await scene.place({ "0 0 0": "stone", "0 1 0": "lever[face=floor]", "1 1 0": "observer[facing=west]", "2 1 0": "redstone_lamp" })
  await player.use("0 1 0")
  await step(10)
})

test("redstone torch: turns off when its block is powered", async ({ scene, player, step }) => {
  await scene.place({ "0 0 0": "stone", "0 1 0": "lever[face=floor]", "1 0 0": "redstone_wall_torch[facing=east]" })
  await player.use("0 1 0")
  await step(5)
  await player.use("0 1 0")
  await step(5)
})

test("tick order: a command and a click in the same tick", async ({ scene, player, step }) => {
  await scene.place({ "0 0 0": "stone", "0 1 0": "lever[face=floor]", "1 0 0": "redstone_lamp" })
  await player.use("0 1 0")
  await player.command("setblock 1 65 1 stone")
  await step(3)
})

test("tick order: two clicks in the same tick", async ({ scene, player, step }) => {
  await scene.place({ "0 0 0": "stone", "0 1 0": "lever[face=floor]", "1 0 0": "redstone_lamp" })
  await player.use("0 1 0")
  await player.use("0 1 0")
  await step(8)
})

test("block: dispenser empties a water bucket", async ({ scene, player, step }) => {
  await scene.place({ "0 0 0": "stone", "0 1 0": "lever[face=floor]", "1 0 0": "dispenser[facing=east]", "2 -1 0": "stone" })
  await player.command("item replace block 2 64 1 container.0 with water_bucket")
  await step(2)
  await player.use("0 1 0")
  await step(20)
})

test("tick order: a command runs before an earlier click", async ({ scene, player, step }) => {
  await scene.place({ "0 0 0": "stone", "0 1 0": "lever[face=floor]", "1 1 0": "redstone_lamp" })
  await player.use("0 1 0")
  await player.command("setblock 1 65 1 minecraft:air")
  await step(8)
})
