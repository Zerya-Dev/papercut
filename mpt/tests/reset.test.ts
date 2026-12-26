import { test } from "mpt"

// The order matters: the first scene leaves a ghost block, which only clients see, where the second one starts.
test("reset: sticky piston leaves a ghost piston head", async ({ scene, player, step }) => {
  await scene.place({
    "0 0 1": "stone",
    "0 1 1": "lever[face=floor]",
    "1 1 1": "sticky_piston[facing=east]",
    "2 0 1": "stone",
    "2 1 1": "slime_block",
    "2 2 1": "stone",
    "2 2 0": "stone",
  })
  await player.use("0 1 1")
  await step(5)
  await player.hold("obsidian")
  await player.use("2 2 0", { face: "south" })
  await step(3)
  await player.use("0 1 1")
  await step(6)
})

test("reset: the next scene starts without the ghost head", async ({ scene, player, step }) => {
  await scene.place({ "0 0 1": "stone", "0 1 1": "lever[face=floor]", "1 1 1": "redstone_lamp" })
  await player.use("0 1 1")
  await step(2)
})

// The first one leaves the world at the top, where no block can be.
test("reset: a copy that reaches over the top of the world", async ({ scene, player, step, check }) => {
  await scene.place({ "0 0 0": "stone", "0 1 0": "stone", "0 2 0": "stone" })
  await player.command("clone 1 64 1 1 66 1 1 318 1")
  await step()
  check("answer", player.messageKeys())
})

test("reset: the next scene starts after that copy", async ({ scene, player, step }) => {
  await scene.place({ "0 0 1": "stone", "0 1 1": "lever[face=floor]", "1 1 1": "redstone_lamp" })
  await player.use("0 1 1")
  await step(2)
})

test("reset: a biome and a burning player are left behind", async ({ scene, player, step, check }) => {
  await scene.floor("stone", { size: 5 })
  await scene.place({ "1 1 0": "lava" })
  await player.command("gamemode survival")
  await player.command("fillbiome ~-10 60 ~-10 ~10 80 ~10 desert")
  await player.moveTo("0.8 1 0.5", { ground: true })
  await step(3)
  check("answers", player.messageKeys())
  check("flags", player.saw("entity").filter((probe) => probe.change === "flags"))
})

test("reset: the next scene has neither", async ({ scene, player, step, check }) => {
  await scene.floor("stone", { size: 5 })
  await scene.place({ "1 1 0": "lava" })
  await player.command("gamemode survival")
  check("biomes", (await player.received()).biomes)
  await player.moveTo("0.8 1 0.5", { ground: true })
  await step(3)
  check("flags", player.saw("entity").filter((probe) => probe.change === "flags"))
})
