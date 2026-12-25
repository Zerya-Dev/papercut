import { test } from "mpt"

for (const kind of ["piston", "sticky_piston"]) {
  const variant = kind === "piston" ? "normal" : "sticky"
  test(`piston: pushes a block, then retracts (${variant})`, async ({ scene, player, step }) => {
    await scene.place({ "0 0 0": "stone", "0 1 0": "lever[face=floor]", "1 1 0": `${kind}[facing=east]`, "2 1 0": "oak_planks" })
    await player.use("0 1 0")
    await step(6)
    await player.use("0 1 0")
    await step(6)
  })

  for (const ticks of [1, 2, 3]) {
    test(`piston: ${ticks}-tick pulse (${variant})`, async ({ scene, player, step }) => {
      await scene.place({ "0 0 0": "stone", "0 1 0": "lever[face=floor]", "1 1 0": `${kind}[facing=east]`, "2 1 0": "oak_planks" })
      await player.use("0 1 0")
      await step(ticks)
      await player.use("0 1 0")
      await step(8)
    })
  }

  test(`piston: breaking the base or the head removes both (${variant})`, async ({ scene, player, step }) => {
    await scene.place({
      "0 0 0": "redstone_block",
      "0 1 0": `${kind}[facing=east,extended=true]`,
      "1 1 0": `piston_head[facing=east,type=${variant}]`,
      "0 0 2": "redstone_block",
      "0 1 2": `${kind}[facing=east,extended=true]`,
      "1 1 2": `piston_head[facing=east,type=${variant}]`,
    })
    await player.break("0 1 0")
    await step(3)
    await player.break("1 1 2")
    await step(3)
  })
}

for (const [direction, piston, block, holder, lever] of [
  ["up", "1 1 1", "1 2 1", "1 0 1", "0 0 1"],
  ["down", "1 4 1", "1 3 1", "1 5 1", "0 5 1"],
  ["north", "1 1 3", "1 1 2", "1 1 4", "0 1 4"],
] as const) {
  test(`piston: sticky one pushes and pulls a block (${direction})`, async ({ scene, player, step }) => {
    await scene.place({
      [piston]: `sticky_piston[facing=${direction}]`,
      [block]: "oak_planks",
      [holder]: "stone",
      [lever]: "lever[face=wall,facing=west]",
    })
    await player.use(lever)
    await step(5)
    await player.use(lever)
    await step(5)
  })
}

for (const blocks of [12, 13]) {
  test(`piston: push limit (row of ${blocks} blocks)`, async ({ scene, player, step }) => {
    const row = Object.fromEntries(Array.from({ length: blocks }, (_, i) => [`${i + 2} 1 0`, i % 2 ? "stone" : "glass"]))
    await scene.place({ "0 0 0": "stone", "0 1 0": "lever[face=floor]", "1 1 0": "piston[facing=east]", "0 1 1": "redstone_lamp", ...row })
    await player.use("0 1 0")
    await step(5)
  })
}

test("piston: which blocks move: obsidian, bedrock, other pistons", async ({ scene, player, step }) => {
  await scene.place({
    "0 0 0": "stone",
    "0 1 0": "lever[face=floor]",
    "1 1 0": "piston[facing=east]",
    "2 1 0": "stone",
    "3 1 0": "obsidian",
    "0 1 1": "piston[facing=south]",
    "0 1 2": "piston[facing=north]",
    "-1 1 0": "piston[facing=west]",
    "-2 1 0": "bedrock",
    "0 1 -1": "piston[facing=north]",
    "0 1 -2": "piston[facing=west,extended=true]",
    "-1 1 -2": "piston_head[facing=west]",
  })
  await player.use("0 1 0")
  await step(6)
})

test("piston: breaks fragile blocks ahead and on moved blocks", async ({ scene, player, step }) => {
  await scene.place({
    "0 0 0": "stone",
    "0 1 0": "lever[face=floor]",
    "1 1 0": "piston[facing=east]",
    "2 1 0": "stone",
    "2 2 0": "redstone_torch",
    "2 1 1": "lever[face=wall,facing=south]",
    "3 0 0": "stone",
    "3 1 0": "repeater",
    "0 1 1": "piston[facing=south]",
    "0 0 2": "stone",
    "0 1 2": "redstone_wire[north=side,south=side]",
  })
  await player.use("0 1 0")
  await step(6)
  await player.use("0 1 0")
  await step(6)
})

test("piston: quasi-connectivity, noticed only on a block update", async ({ scene, player, step }) => {
  await scene.place({ "1 1 1": "piston[facing=east]", "0 3 1": "stone", "1 0 1": "stone" })
  await player.hold("redstone_block")
  await player.use("0 3 1", { face: "down" })
  await step(5)
  await player.hold("stone")
  await player.use("1 1 1", { face: "north" })
  await step(5)
  await player.break("0 2 1")
  await step(5)
  await player.break("1 1 0")
  await step(5)
})

test("piston: moved redstone block powers, moved observer pulses", async ({ scene, player, step }) => {
  await scene.place({
    "0 0 0": "stone",
    "0 1 0": "lever[face=floor]",
    "1 1 0": "sticky_piston[facing=east]",
    "2 1 0": "redstone_block",
    "3 2 0": "redstone_lamp",
    "2 2 0": "redstone_lamp[lit=true]",
    "0 1 1": "sticky_piston[facing=south]",
    "0 1 2": "observer[facing=up]",
    "0 0 3": "redstone_lamp",
    "0 0 2": "redstone_lamp",
  })
  await player.use("0 1 0")
  await step(12)
  await player.use("0 1 0")
  await step(12)
})

test("piston: placed facing the player, extends if powered", async ({ scene, player, step }) => {
  await scene.place({ "1 0 1": "redstone_block", "3 0 1": "stone" })
  await player.moveTo("1.5 1 4.5", { yaw: 180, pitch: 10 })
  await step(1)
  await player.hold("piston")
  await player.use("1 0 1")
  await player.hold("sticky_piston")
  await player.use("3 0 1")
  await step(5)
  await player.break("1 0 1")
  await step(5)
})

test("piston: slime block pulls its neighbours along, but not honey", async ({ scene, player, step }) => {
  await scene.place({
    "0 0 1": "stone",
    "0 1 1": "lever[face=floor]",
    "1 1 1": "sticky_piston[facing=east]",
    "2 1 1": "slime_block",
    "2 2 1": "stone",
    "2 1 2": "honey_block",
    "2 1 0": "glass",
    "2 0 1": "obsidian",
    "3 2 1": "oak_planks",
    "3 1 0": "redstone_torch",
    "3 0 0": "stone",
  })
  await player.use("0 1 1")
  await step(6)
  await player.use("0 1 1")
  await step(6)
})

test("piston: two slime layers move 12 blocks but not 13", async ({ scene, player, step }) => {
  const layer = Object.fromEntries(["2 1 1", "3 1 1", "2 1 2", "3 1 2", "2 2 1", "3 2 1", "2 2 2", "3 2 2"].map((pos) => [pos, "slime_block"]))
  await scene.place({
    "0 0 1": "stone",
    "0 1 1": "lever[face=floor]",
    "1 1 1": "sticky_piston[facing=east]",
    ...layer,
    "2 3 1": "stone",
    "3 3 1": "stone",
    "2 3 2": "stone",
    "3 3 2": "stone",
  })
  await player.use("0 1 1")
  await step(6)
  await player.use("0 1 1")
  await step(6)
  await player.hold("stone")
  await player.moveTo("0.5 3 -1.5")
  await player.use("2 1 1", { face: "north" })
  await step(1)
  await player.use("0 1 1")
  await step(6)
})

test("piston: keeps cycling when it moves its own power source", async ({ scene, player, step }) => {
  await scene.place({ "1 1 1": "sticky_piston[facing=east]", "2 1 1": "slime_block", "2 0 1": "slime_block" })
  await player.hold("redstone_block")
  await player.use("2 0 1", { face: "west" })
  await step(30)
})

test("piston: destroys a torch, the wire beside it changes shape", async ({ scene, player, step }) => {
  await scene.place({
    "0 0 2": "stone",
    "0 1 2": "redstone_wire[north=side,power=15,south=side]",
    "0 0 1": "stone",
    "0 1 1": "redstone_torch",
    "1 1 1": "piston[facing=west]",
    "1 0 2": "stone",
    "2 0 1": "stone",
    "2 1 1": "lever[face=floor]",
  })
  await player.use("2 1 1")
  await step(6)
  await player.hold("redstone_block")
  await player.use("0 0 2", { face: "south" })
  await step(3)
  await player.use("1 0 2")
  await step(3)
})

test("piston: failed sticky pull leaves a ghost piston head", async ({ scene, player, step }) => {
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
  await player.use("2 0 1")
  await step(3)
})

test("piston: blocks attached to its back stay while it moves", async ({ scene, player, step }) => {
  await scene.place({
    "1 2 0": "piston[facing=down]",
    "1 3 0": "redstone_wire[east=side,west=side]",
    "0 2 0": "stone",
    "0 3 0": "lever[face=floor]",
    "1 2 3": "piston[facing=up]",
    "1 1 3": "lever[face=ceiling]",
    "0 1 3": "stone",
    "0 2 3": "lever[face=floor]",
    "3 0 3": "stone",
    "3 1 3": "piston[facing=west]",
    "3 0 2": "stone",
    "3 1 2": "lever[face=floor]",
  })
  await player.use("3 1 2")
  await step(4)
  await player.hold("redstone_torch")
  await player.use("3 1 3")
  await step(4)
  await player.use("3 1 2")
  await step(5)
  for (const lever of ["0 2 3", "0 3 0"]) {
    await player.use(lever)
    await step(4)
    await player.use(lever)
    await step(5)
  }
})
