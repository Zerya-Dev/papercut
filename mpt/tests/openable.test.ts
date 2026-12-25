import { test } from "mpt"

for (const [name, state] of [
  ["trapdoor: follows power regardless of earlier clicks (oak)", "oak_trapdoor[facing=west]"],
  ["trapdoor: follows power regardless of earlier clicks (iron)", "iron_trapdoor[facing=west,half=top]"],
  ["fence gate: follows power regardless of earlier clicks", "oak_fence_gate[facing=west]"],
] as const) {
  test(name, async ({ scene, player, step }) => {
    await scene.place({ "0 0 0": "stone", "0 1 0": "lever[face=floor]", "1 0 0": state, "0 0 2": "stone" })
    await player.use("1 0 0", { face: "north" })
    await step(2)
    await player.use("0 1 0")
    await step(2)
    await player.use("1 0 0", { face: "north" })
    await step(2)
    await player.use("0 1 0")
    await step(2)
  })
}

test("fence gate: a click opens it away from the player", async ({ scene, player, step }) => {
  await scene.place({ "0 0 2": "oak_fence_gate[facing=north]", "2 0 2": "oak_fence_gate[facing=south]", "4 0 2": "oak_fence_gate[facing=east]" })
  await player.moveTo("2.5 1 0.5", { yaw: 0 })
  await player.use("0 0 2")
  await player.use("2 0 2")
  await player.use("4 0 2")
  await step(2)
  await player.use("0 0 2")
  await step(2)
})

test("door: power at either half opens a wooden door", async ({ scene, player, step }) => {
  await scene.place({
    "1 0 1": "stone",
    "1 1 1": "oak_door[facing=west,half=lower]",
    "1 2 1": "oak_door[facing=west,half=upper]",
    "2 1 1": "stone",
    "2 1 2": "lever[face=wall,facing=south]",
    "0 2 1": "stone",
    "0 3 1": "lever[face=floor]",
  })
  await player.use("2 1 2")
  await step(2)
  await player.use("0 3 1")
  await step(2)
  await player.use("2 1 2")
  await step(2)
  await player.use("0 3 1")
  await step(2)
})

test("door: a click opens a wooden door, not an iron one", async ({ scene, player, step }) => {
  await scene.place({
    "0 0 1": "stone",
    "0 1 1": "oak_door[half=lower]",
    "0 2 1": "oak_door[half=upper]",
    "2 0 1": "stone",
    "2 1 1": "iron_door[half=lower]",
    "2 2 1": "iron_door[half=upper]",
    "3 0 1": "stone",
    "3 1 1": "lever[face=floor]",
  })
  await player.use("0 2 1", { face: "north" })
  await player.use("2 1 1", { face: "north" })
  await step(2)
  await player.use("3 1 1")
  await step(2)
  await player.use("0 1 1", { face: "north" })
  await step(2)
})

test("door: breaks as a whole, from either half or its support", async ({ scene, player, step }) => {
  await scene.place({
    "0 0 1": "stone",
    "0 1 1": "oak_door[half=lower]",
    "0 2 1": "oak_door[half=upper]",
    "1 0 1": "stone",
    "1 1 1": "oak_door[half=lower]",
    "1 2 1": "oak_door[half=upper]",
    "2 0 1": "stone",
    "2 1 1": "oak_door[half=lower]",
    "2 2 1": "oak_door[half=upper]",
  })
  await player.break("0 1 1")
  await step(1)
  await player.break("1 2 1")
  await step(1)
  await player.break("2 0 1")
  await step(1)
})

test("door: door, trapdoor and gate placed next to power start open", async ({ scene, player, step }) => {
  await scene.place({
    "0 0 2": "stone",
    "0 3 2": "redstone_block",
    "2 0 2": "stone",
    "3 1 2": "redstone_block",
    "4 0 2": "stone",
    "4 1 3": "redstone_block",
    "-1 0 0": "stone",
  })
  await player.moveTo("2.5 1 0.5", { yaw: 0, pitch: 20 })
  await player.hold("oak_door")
  await player.use("0 0 2")
  await player.hold("oak_trapdoor")
  await player.use("2 0 2")
  await player.hold("oak_fence_gate")
  await player.use("4 0 2")
  await player.hold("iron_door")
  await player.use("-1 0 0")
  await step(3)
  await player.break("0 3 2")
  await player.break("3 1 2")
  await player.break("4 1 3")
  await step(3)
})

test("trapdoor: placement follows the clicked face", async ({ scene, player, step }) => {
  await scene.place({ "1 2 1": "stone" })
  await player.moveTo("3.5 1 4.5", { yaw: 135, pitch: 0 })
  await player.hold("oak_trapdoor")
  for (const face of ["up", "down", "north", "south", "west", "east"] as const) await player.use("1 2 1", { face })
  await step(2)
})

test("door: placed beside another door, mirrors its hinge", async ({ scene, player, step }) => {
  await scene.place({ "0 0 2": "stone", "1 0 2": "stone", "3 0 2": "stone", "4 0 2": "stone", "4 1 2": "stone" })
  await player.moveTo("2.5 1 0.5", { yaw: 0, pitch: 20 })
  await player.hold("oak_door")
  await player.use("1 0 2")
  await player.use("0 0 2")
  await player.use("3 0 2")
  await step(2)
})

test("trapdoor: lever and torch on top pop off when it opens", async ({ scene, player, step }) => {
  await scene.place({
    "0 0 0": "oak_trapdoor[half=top]",
    "0 1 0": "lever[face=floor]",
    "2 0 0": "oak_trapdoor[half=top]",
    "2 1 0": "redstone_torch",
    "0 0 2": "oak_trapdoor[half=bottom]",
  })
  await player.hold("lever")
  await player.use("0 0 2", { face: "north" })
  await step(2)
  await player.use("0 0 0")
  await player.use("2 0 0")
  await step(3)
})

test("trapdoor: wire climbs onto a top one, breaks when it opens", async ({ scene, player, step }) => {
  await scene.place({
    "-1 0 0": "stone",
    "-1 1 0": "lever[face=floor]",
    "0 0 0": "stone",
    "0 1 0": "redstone_wire[west=side,east=side]",
    "1 1 0": "oak_trapdoor[half=top]",
    "1 2 0": "redstone_wire[west=side,east=side]",
  })
  await player.use("-1 1 0")
  await step(2)
  await player.use("1 1 0")
  await step(2)
})

test("trapdoor: placed against air, half follows the clicked face", async ({ scene, player, step }) => {
  await scene.place({ "3 0 3": "stone" })
  await player.hold("oak_trapdoor")
  for (const [place, face] of [["0 1 1", "up"], ["1 1 1", "down"], ["2 1 1", "north"], ["3 1 1", "west"]] as const) {
    await player.use(place, { face })
    await step()
  }
})

test("door: no power check when a same-type door breaks beside it", async ({ scene, player, step }) => {
  await scene.place({
    "0 0 1": "stone",
    "1 0 1": "stone",
    "2 0 1": "stone",
    "0 1 1": "iron_door[half=lower]",
    "0 2 1": "iron_door[half=upper]",
    "1 1 1": "iron_door[half=lower]",
    "1 2 1": "iron_door[half=upper]",
    "2 1 1": "oak_door[half=lower]",
    "2 2 1": "oak_door[half=upper]",
    "0 3 1": "redstone_block",
    "1 3 1": "redstone_block",
  })
  await player.break("0 1 1")
  await step(2)
  await player.break("2 1 1")
  await step(2)
})

test("door: without neighbours, hinge on the clicked side", async ({ scene, player, step }) => {
  await scene.place({ "2 0 0": "stone", "2 0 1": "stone", "2 0 2": "stone", "1 1 1": "sea_lantern", "3 1 2": "stone" })
  await player.hold("oak_door")
  for (const [place, face] of [["2 0 0", "up"], ["1 1 1", "east"], ["3 1 2", "west"]] as const) {
    await player.use(place, { face })
    await step(2)
    await player.break(face === "up" ? "2 1 0" : face === "east" ? "2 1 1" : "2 1 2")
    await step()
  }
})

test("door: both halves open together, by click or button", async ({ scene, player, step }) => {
  await scene.place({
    "0 0 0": "stone",
    "0 1 0": "oak_door[half=lower]",
    "0 2 0": "oak_door[half=upper]",
    "1 0 0": "stone",
    "1 1 0": "stone_button[face=floor]",
  })
  await player.use("0 1 0")
  await step(3)
  await player.use("0 2 0")
  await step(3)
  await player.use("1 1 0")
  await step(30)
})
