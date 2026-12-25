import { test } from "mpt"

test("note block: powered and note change independently", async ({ scene, player, step }) => {
  await scene.place({ "0 0 0": "stone", "0 1 0": "lever[face=floor]", "1 0 0": "note_block[note=24,instrument=harp]" })
  await player.use("0 1 0")
  await step(2)
  await player.use("1 0 0")
  await step(1)
  await player.use("1 0 0")
  await step(1)
  await player.use("0 1 0")
  await step(2)
})

for (const block of [
  "stone",
  "oak_planks",
  "gold_block",
  "white_wool",
  "glass",
  "dirt",
  "iron_block",
  "emerald_block",
  "glowstone",
  "redstone_lamp",
  "note_block",
] as const) {
  test(`note block: instrument follows the block below (${block})`, async ({ scene, player, step }) => {
    await scene.place({ "0 0 0": block, "2 1 0": "note_block[instrument=flute]", "3 0 0": "stone" })
    await player.hold("note_block")
    await player.use("0 0 0")
    await step(1)
    await player.hold(block)
    await player.use("3 0 0", { face: "west" })
    await step(1)
    await player.break("2 0 0")
    await step(1)
  })
}

test("note block: conducts power, ignores the block above", async ({ scene, player, step }) => {
  await scene.place({
    "0 0 0": "note_block[instrument=harp]",
    "0 1 0": "lever[face=floor]",
    "1 0 0": "redstone_lamp",
    "2 0 0": "note_block[instrument=harp]",
  })
  await player.use("0 1 0")
  await step(2)
  await player.break("0 1 0")
  await step(1)
  await player.hold("stone")
  await player.use("0 0 0")
  await step(6)
})

test("note block: tuned by clicks, played by redstone", async ({ scene, player, step }) => {
  await scene.place({ "0 0 0": "gold_block", "0 1 0": "note_block", "1 0 0": "stone", "1 1 0": "lever[face=floor]" })
  await player.use("0 1 0", { face: "north" })
  await player.use("0 1 0", { face: "north" })
  await step(2)
  await player.use("1 1 0")
  await step(3)
})
