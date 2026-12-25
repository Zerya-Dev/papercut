import { test } from "mpt"

test("a player places a block and breaks it", async ({ scene, player, step }) => {
  await scene.place({ "0 0 0": "stone" })
  await player.hold("stone")
  await player.use("0 0 0", { face: "up" })
  await step(2)
  await player.break("0 1 0")
  await step(2)
})

test("two players see each other's blocks", { players: ["Alex", "Sam"] }, async ({ scene, players: { Alex, Sam }, step }) => {
  await scene.place({ "0 0 0": "stone" })
  await Alex.hold("stone")
  await Alex.use("0 0 0", { face: "up" })
  await step(2)
  await Sam.break("0 1 0")
  await step(2)
})
