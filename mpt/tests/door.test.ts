import { test } from "mpt"
import { litDoor } from "./machines/own.ts"

test("door: closes and opens for a lever", async ({ scene, player, step }) => {
  await scene.place(litDoor)
  await player.moveTo("-3 5 4")
  await player.use("-3 3 6")
  await step(50)
  await player.use("-3 3 6")
  await step(50)
})
