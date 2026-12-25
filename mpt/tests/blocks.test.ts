import { test } from "mpt"

const floor = (block: string, from: [number, number], to: [number, number]): Record<string, string> => {
  const blocks: Record<string, string> = {}
  for (let x = from[0]; x <= to[0]; x++) for (let z = from[1]; z <= to[1]; z++) blocks[`${x} 0 ${z}`] = block
  return blocks
}

test("block: placed and broken by one player", async ({ scene, player, step }) => {
  await scene.place({ "0 0 0": "stone" })
  await player.hold("stone")
  await player.use("0 0 0", { face: "up" })
  await step(2)
  await player.break("0 1 0")
  await step(2)
})

test("block: placed by one player, broken by another, both see it", { players: ["Alex", "Sam"] }, async ({ scene, players: { Alex, Sam }, step }) => {
  await scene.place({ "0 0 0": "stone" })
  await Alex.hold("stone")
  await Alex.use("0 0 0", { face: "up" })
  await step(2)
  await Sam.break("0 1 0")
  await step(2)
})

test("block: hopper moves items down until a lever locks it", async ({ scene, player, step }) => {
  await scene.place({
    "0 0 0": "barrel",
    "0 1 0": "hopper[facing=down]",
    "1 0 0": "comparator[facing=west]",
    "1 -1 0": "stone",
    "2 0 0": "redstone_lamp",
    "0 1 1": "stone",
    "0 2 1": "lever[face=floor]",
  })
  await player.command("item replace block 1 65 1 container.0 with stone 3")
  await step(20)
  await player.use("0 2 1")
  await step(10)
})

test("water: flowing into a lava source makes obsidian", async ({ scene, player, step }) => {
  await scene.place({
    ...floor("stone", [0, 0], [6, 0]),
    ...Object.fromEntries([0, 1, 2, 3, 4, 5, 6].flatMap((x) => [[`${x} 1 -1`, "glass"], [`${x} 1 1`, "glass"]])),
    "-1 1 0": "glass",
    "0 1 0": "water",
    "1 1 0": "glass",
    "6 1 0": "lava",
    "7 1 0": "glass",
  })
  await player.break("1 1 0")
  await step(60)
})

test("block: sponge soaks up the water around it", async ({ scene, player, step }) => {
  await scene.place({
    ...floor("glass", [-1, -1], [3, 1]),
    ...Object.fromEntries([-1, 0, 1, 2, 3].flatMap((x) => [[`${x} 1 -1`, "glass"], [`${x} 1 1`, "glass"]])),
    "-1 1 0": "glass",
    "0 1 0": "water",
    "1 1 0": "water",
    "2 1 0": "stone",
    "3 1 0": "glass",
  })
  await player.hold("sponge")
  await player.break("2 1 0")
  await player.use("2 0 0")
  await step(15)
})

test("block: attached blocks break when their support is broken", async ({ scene, player, step }) => {
  await scene.place({
    "0 0 0": "stone",
    "0 1 0": "stone",
    "0 2 0": "oak_pressure_plate",
    "1 1 0": "ladder[facing=east]",
    "0 1 1": "wall_torch[facing=south]",
    "0 1 -1": "lever[face=wall,facing=north]",
  })
  await player.break("0 1 0")
  await step(5)
})

test("block: sugar cane breaks from the bottom up", async ({ scene, player, step }) => {
  await scene.place({
    "0 0 0": "sand",
    "1 0 0": "water",
    "0 -1 0": "stone",
    "1 -1 0": "stone",
    "2 0 0": "stone",
    "1 0 1": "stone",
    "1 0 -1": "stone",
    "0 1 0": "sugar_cane",
    "0 2 0": "sugar_cane",
    "0 3 0": "sugar_cane",
  })
  await player.break("0 1 0")
  await step(8)
})

test("block: powered rail carries power for eight blocks", async ({ scene, player, step }) => {
  await scene.place({
    ...floor("stone", [-1, 0], [10, 0]),
    ...Object.fromEntries(Array.from({ length: 11 }, (_, x) => [`${x} 1 0`, "powered_rail[shape=east_west]"])),
    "-1 1 0": "lever[face=floor]",
  })
  await player.use("-1 1 0")
  await step(3)
  await player.use("-1 1 0")
  await step(3)
})

test("block: copper bulb toggles each time it gets power", async ({ scene, player, step }) => {
  await scene.place({ "0 0 0": "stone", "0 1 0": "lever[face=floor]", "1 0 0": "copper_bulb" })
  for (let click = 0; click < 4; click++) {
    await player.use("0 1 0")
    await step(2)
  }
})

test("block: concrete powder hardens when water reaches it", async ({ scene, player, step }) => {
  await scene.place({
    ...floor("stone", [0, 0], [3, 0]),
    ...Object.fromEntries([0, 1, 2, 3].flatMap((x) => [[`${x} 1 -1`, "stone"], [`${x} 1 1`, "stone"]])),
    "-1 1 0": "stone",
    "0 1 0": "water",
    "1 1 0": "stone",
    "3 1 0": "white_concrete_powder",
    "4 1 0": "stone",
  })
  await player.break("1 1 0")
  await step(20)
})

test("block: fence, wall and pane connect to neighbours and let go", async ({ scene, player, step }) => {
  await scene.place({ "0 0 0": "stone", "1 0 0": "oak_fence", "-1 0 0": "cobblestone_wall", "0 0 1": "glass_pane", "0 1 0": "stone" })
  await player.hold("stone")
  await player.use("1 0 0", { face: "east" })
  await player.use("0 0 1", { face: "south" })
  await step(3)
  await player.break("0 0 0")
  await step(3)
})
