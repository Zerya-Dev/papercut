import { test } from "mpt"

const sides = {
  floor: ["1 2 1", "face=floor", "1 0 1"],
  ceiling: ["1 0 1", "face=ceiling", "1 2 1"],
  north: ["1 1 0", "face=wall,facing=north", "1 1 2"],
  south: ["1 1 2", "face=wall,facing=south", "1 1 0"],
  west: ["0 1 1", "face=wall,facing=west", "2 1 1"],
  east: ["2 1 1", "face=wall,facing=east", "0 1 1"],
}

for (const [side, [lever, state, lamp]] of Object.entries(sides) as [string, [string, string, string]][]) {
  test(`lever: powers the lamp behind its block (${side})`, async ({ scene, player, step }) => {
    await scene.place({ "1 1 1": "stone", [lever]: `lever[${state}]`, [lamp]: "redstone_lamp" })
    await player.use(lever)
    await step(3)
    await player.use(lever)
    await step(6)
    await player.use(lever)
    await step(3)
    await player.break("1 1 1")
    await step(6)
  })
}

test("lever: does not power through glass", async ({ scene, player, step }) => {
  await scene.place({
    "0 0 0": "glass",
    "0 1 0": "lever[face=floor]",
    "0 0 1": "redstone_lamp",
    "1 1 0": "redstone_lamp",
  })
  await player.use("0 1 0")
  await step(3)
  await player.break("0 1 0")
  await step(6)
})

test("lever: flipped by two players in one tick, ends unchanged", { players: ["Alex", "Sam"] }, async ({ scene, players: { Alex, Sam }, step }) => {
  await scene.place({ "0 0 0": "stone", "0 1 0": "lever[face=floor]", "1 0 0": "redstone_lamp" })
  await Alex.use("0 1 0")
  await Sam.use("0 1 0")
  await step(8)
  await Sam.use("0 1 0")
  await step(3)
})

test("player: two place in the same spot, the first one wins", { players: ["Alex", "Sam"] }, async ({ scene, players: { Alex, Sam }, step }) => {
  await scene.place({ "0 0 0": "stone" })
  await Alex.hold("redstone_block")
  await Sam.hold("glass")
  await Sam.use("0 0 0")
  await Alex.use("0 0 0")
  await step(2)
})

test("lever: clicked while another player breaks its block", { players: ["Alex", "Sam"] }, async ({ scene, players: { Alex, Sam }, step }) => {
  await scene.place({
    "0 0 0": "stone",
    "0 1 0": "lever[face=floor]",
    "2 0 0": "stone",
    "2 1 0": "lever[face=floor]",
  })
  await Alex.break("0 0 0")
  await Sam.use("0 1 0")
  await Alex.use("2 1 0")
  await Sam.break("2 0 0")
  await step(3)
})

const BESIDE = { west: "0 1 1", east: "2 1 1", down: "1 0 1", up: "1 2 1", north: "1 1 0", south: "1 1 2" }

function glassAround(open?: string): Record<string, string> {
  return Object.fromEntries(Object.entries(BESIDE).flatMap(([face, pos]) => (face === open ? [] : [[pos, "glass"]])))
}

for (const { yaw, ahead } of [{ yaw: 90, ahead: "west" }, { yaw: 180, ahead: "north" }, { yaw: -90, ahead: "east" }]) {
  test(`lever: attaches to the floor if no wall is ahead (${ahead})`, async ({ scene, player, step }) => {
    await scene.place(glassAround(ahead))
    await player.moveTo("-0.5 2 -0.5", { yaw, pitch: 0 })
    await player.hold("lever")
    await step(1)
    await player.use("1 1 1")
    await step(2)
  })
}

test("lever: turn and place in one tick uses the old direction", async ({ scene, player, step }) => {
  await scene.place(glassAround())
  await player.moveTo("-0.5 2 -0.5", { yaw: 0, pitch: 0 })
  await player.hold("lever")
  await step(1)
  await player.moveTo("-0.5 2 -0.5", { yaw: 90, pitch: 0 })
  await player.use("1 1 1")
  await step(2)
})
