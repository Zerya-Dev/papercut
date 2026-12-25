import { test } from "mpt"

test("observer: turned and placed in the same tick", async ({ scene, player, step }) => {
  await scene.place({ "2 0 0": "stone" })
  await player.hold("observer")
  await player.moveTo("-0.5 2 -0.5", { yaw: 180 })
  await player.use("2 0 0")
  await step(3)
})

test("repeater: turned and placed in the same tick", async ({ scene, player, step }) => {
  await scene.place({ "2 0 0": "stone" })
  await player.hold("repeater")
  await player.moveTo("-0.5 2 -0.5", { yaw: 180 })
  await player.use("2 0 0")
  await step(3)
})
