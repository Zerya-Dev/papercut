import { test } from "mpt"

// States that last for a tick or two while a piston extends or retracts.

for (const ticks of [1, 2]) {
  test(`piston: sticky head stays until it has retracted (${ticks} tick${ticks === 1 ? "" : "s"})`, async ({ scene, player, step }) => {
    await scene.place({ "0 0 0": "stone", "0 1 0": "lever[face=floor]", "1 1 0": "sticky_piston[facing=east]", "2 1 0": "stone" })
    await player.use("0 1 0")
    await step(ticks)
    await player.command("setblock 3 65 1 minecraft:piston_head[facing=east,type=sticky]")
    await player.use("0 1 0")
    await step(8)
  })
}

for (const kind of ["piston", "sticky_piston"]) {
  const variant = kind === "piston" ? "normal" : "sticky"
  for (const ticks of [1, 2, 3, 4]) {
    test(`piston: attaching torches while it retracts (${variant}, tick ${ticks})`, async ({ scene, player, step }) => {
      await scene.place({
        "0 1 1": "lever[face=wall,facing=west,powered=true]",
        "1 1 1": `${kind}[facing=east,extended=true]`,
        "2 1 1": `piston_head[facing=east,type=${variant}]`,
      })
      await player.use("0 1 1")
      await step(ticks)
      await player.hold("redstone_torch")
      await player.use("1 1 1", { face: "south" })
      await player.use("1 1 1", { face: "north" })
      await player.use("1 1 1", { face: "up" })
      await player.use("1 1 1", { face: "east" })
      await step(8)
    })
  }

  for (const ticks of [1, 2, 3, 4]) {
    test(`piston: wire on top while it retracts (${variant}, tick ${ticks})`, async ({ scene, player, step }) => {
      await scene.place({
        "1 0 1": "lever[face=ceiling,powered=true]",
        "1 1 1": `${kind}[facing=up,extended=true]`,
        "1 2 1": `piston_head[facing=up,type=${variant}]`,
      })
      await player.use("1 0 1")
      await step(ticks)
      await player.hold("redstone")
      await player.use("1 1 1", { face: "up" })
      await player.hold("lever")
      await player.use("1 1 1", { face: "west" })
      await step(8)
    })
  }
}
