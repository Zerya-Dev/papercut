import { test } from "mpt"

const floor = { "0 0 1": "stone", "1 0 1": "stone", "2 0 1": "stone", "3 0 1": "stone", "1 0 0": "stone", "1 0 2": "stone" }

test("comparator: outputs its input strength after 2 ticks", async ({ scene, player, step }) => {
  await scene.place({
    ...floor,
    "-1 0 1": "stone",
    "-1 1 1": "lever[face=floor]",
    "0 1 1": "redstone_wire[east=side,west=side]",
    "1 1 1": "comparator[facing=west]",
    "2 1 1": "redstone_wire[east=side,west=side]",
    "3 1 1": "redstone_lamp",
  })
  await player.use("-1 1 1")
  await step(6)
  await player.use("-1 1 1")
  await step(12)
})

for (const mode of ["compare", "subtract"]) {
  test(`comparator: side weaker, then stronger than back (${mode})`, async ({ scene, player, step }) => {
    await scene.place({
      ...floor,
      "0 1 1": "lever[face=floor]",
      "1 1 1": `comparator[facing=west,mode=${mode}]`,
      "2 1 1": "redstone_wire[east=side,west=side]",
      "3 1 1": "redstone_wire[east=side,west=side]",
      "1 1 2": "redstone_wire[north=side,south=side]",
      "1 0 3": "stone",
      "1 1 3": "redstone_wire[north=side,south=side]",
      "1 0 4": "stone",
      "1 1 4": "lever[face=floor]",
      "1 1 0": "repeater[facing=north]",
    })
    await player.use("0 1 1")
    await step(5)
    await player.use("1 1 4")
    await step(5)
    await player.use("0 1 1")
    await step(5)
    await player.use("1 1 4")
    await step(5)
  })
}

test("comparator: side equal to back, switching modes by click", async ({ scene, player, step }) => {
  await scene.place({
    ...floor,
    "0 1 1": "redstone_block",
    "1 1 1": "comparator[facing=west]",
    "2 1 1": "redstone_wire[east=side,west=side]",
    "1 1 0": "repeater[facing=north]",
    "1 0 -1": "stone",
    "1 1 -1": "lever[face=floor]",
  })
  await player.use("1 1 -1")
  await step(8)
  await player.use("1 1 1")
  await step(4)
  await player.use("1 1 1")
  await step(4)
  await player.use("1 1 1")
  await step(2)
  await player.use("1 1 -1")
  await step(8)
})

test("comparator: side input from a redstone block, not a lever", async ({ scene, player, step }) => {
  await scene.place({
    ...floor,
    "0 1 1": "redstone_block",
    "1 1 1": "comparator[facing=west,mode=subtract]",
    "2 1 1": "redstone_wire[east=side,west=side]",
    "1 1 2": "lever[face=floor]",
  })
  await player.use("1 1 2")
  await step(5)
  await player.hold("redstone_block")
  await player.use("1 0 0", { face: "up" })
  await step(5)
  await player.break("1 1 0")
  await step(5)
})

test("comparator: subtract mode fed by its own output flickers", async ({ scene, player, step }) => {
  await scene.place({
    ...floor,
    "2 0 2": "stone",
    "0 1 1": "lever[face=floor]",
    "1 1 1": "comparator[facing=west,mode=subtract]",
    "2 1 1": "redstone_wire[west=side,south=side]",
    "2 1 2": "redstone_wire[north=side,west=side]",
    "1 1 2": "redstone_wire[east=side,north=side]",
  })
  await player.use("0 1 1")
  await step(14)
  await player.use("0 1 1")
  await step(8)
})

test("comparator: ignores a 1-tick pulse, passes a 2-tick pulse", async ({ scene, player, step }) => {
  await scene.place({
    ...floor,
    "0 1 1": "lever[face=floor]",
    "1 1 1": "comparator[facing=west]",
    "2 1 1": "redstone_lamp",
  })
  await player.use("0 1 1")
  await step(1)
  await player.use("0 1 1")
  await step(10)
  await player.use("0 1 1")
  await step(2)
  await player.use("0 1 1")
  await step(12)
})

test("comparator: locks a repeater from the side", async ({ scene, player, step }) => {
  await scene.place({
    ...floor,
    "1 0 3": "stone",
    "0 1 1": "lever[face=floor]",
    "1 1 1": "repeater[facing=west]",
    "1 1 2": "comparator[facing=south]",
    "1 1 3": "lever[face=floor]",
  })
  await player.use("1 1 3")
  await step(4)
  await player.use("0 1 1")
  await step(5)
  await player.use("1 1 3")
  await step(8)
})

test("comparator: faces the placer, turns on, breaks with its block", async ({ scene, player, step }) => {
  await scene.place({ "1 0 1": "stone", "1 1 2": "redstone_block", "1 1 0": "redstone_lamp" })
  await player.moveTo("1.5 1 5.5", { yaw: 180, pitch: 30 })
  await player.hold("comparator")
  await player.use("1 0 1")
  await step(8)
  await player.break("1 0 1")
  await step(8)
})

test("comparator: redstone wire connects to all four sides", async ({ scene, player, step }) => {
  await scene.place({
    "1 0 1": "stone",
    "0 0 1": "stone",
    "2 0 1": "stone",
    "1 0 0": "stone",
    "0 1 1": "comparator[facing=west]",
    "2 1 1": "comparator[facing=north]",
  })
  await player.hold("redstone")
  await player.use("1 0 1")
  await step(3)
  await player.break("0 1 1")
  await step(3)
})

test("comparator: reads a barrel and subtracts the side input", async ({ scene, player, step }) => {
  await scene.place({
    ...Object.fromEntries([0, 1, 2, 3].flatMap((x) => [0, 1, 2].map((z) => [`${x} 0 ${z}`, "stone"]))),
    "0 1 0": "barrel",
    "1 1 0": "comparator[facing=west,mode=subtract]",
    "2 1 0": "redstone_wire[east=side,west=side]",
    "1 1 1": "redstone_wire[north=side,south=side]",
    "1 1 2": "lever[face=floor]",
  })
  await player.command("item replace block 1 65 1 container.0 with stone 64")
  await step(6)
  await player.use("1 1 2")
  await step(6)
})
