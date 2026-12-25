import { test } from "mpt"

test("block: honey block supports what a full block supports", async ({ scene, player, step }) => {
  await scene.place({ "1 1 1": "honey_block", "3 1 1": "stone" })
  await player.hold("repeater")
  await player.use("1 1 1")
  await step()
  await player.hold("lever")
  await player.use("1 1 1", { face: "south" })
  await step()
  await player.use("1 1 2")
  await step(3)
  await player.break("1 1 1")
  await step(2)
})
