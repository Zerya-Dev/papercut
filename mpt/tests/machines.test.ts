import { EAST, ELSEWHERE, fromFile, machine, NORTH, SOUTH, WEST } from "./machines/turned.ts"
import { door, fader, shuttle, walker } from "./machines/own.ts"

const EVERYWHERE = [EAST, SOUTH, WEST, NORTH, ELSEWHERE]

machine("machine: submarine, ten engines move in step", { blocks: fromFile("slimestone-ai/submarine.schem", [-28, 0, 0]), isLarge: true }, async ({ go, use, break: dig, hold, step }) => {
  await go("14 9 -4")
  await go("16 7 -1")
  await hold("stone")
  await use("16 5 2", "west")
  await step(1)
  await dig("15 5 2")
  await go("30 6 6")
  await step(157)
  await hold("obsidian")
  await use("29 4 4", "east")
  await step(70)
  await dig("30 4 4")
  await go("26 9 -3")
  await go("26 7 -1")
  await hold("stone")
  await use("26 5 2", "west")
  await step(1)
  await dig("25 5 2")
  await step(120)
})

// The same machine, short enough to read when it fails.
machine("machine: submarine launch, first 40 ticks", { blocks: fromFile("slimestone-ai/submarine.schem", [-28, 0, 0]) }, async ({ go, use, break: dig, hold, step }) => {
  await go("14 9 -4")
  await go("16 7 -1")
  await hold("stone")
  await use("16 5 2", "west")
  await step(1)
  await dig("15 5 2")
  await step(40)
})

machine("machine: computer part flies while it counts", { blocks: fromFile("slimestone-ai/moving-computer-part.schem"), isLarge: true }, async ({ go, use, break: dig, hold, step }) => {
  await go("8 10 -2")
  await go("16 10 12")
  await go("15 5 16")
  await hold("stone_button")
  await use("17 2 14", "south")
  await go("16 10 12")
  await go("30 5 11")
  await step(160)
  await hold("obsidian")
  await use("29 2 13", "east")
  await step(70)
  await dig("30 2 13")
  await step(45)
  await go("30 5 17")
  await hold("stone_button")
  await use("28 3 15", "south")
  await step(120)
})

machine("machine: walker kicks 5 blocks, stops at the 6th", { stands: EVERYWHERE, blocks: walker }, async ({ go, use, break: dig, hold, step }) => {
  await go("-1 5 -2")
  await hold("stone")
  await use("0 3 0", "west")
  await step(1)
  await dig("-1 3 0")
  await step(70)
  await go("9 4 -2")
  await dig("12 1 0")
  await go("2 5 -2")
  await use("3 3 0", "west")
  await step(1)
  await dig("2 3 0")
  await step(11)
  await use("6 3 0", "up")
  await step(70)
})

machine("machine: 3x3 piston door, one piston moves another", { stands: EVERYWHERE, blocks: door }, async ({ go, use, step }) => {
  await go("-3 5 4")
  for (const ticks of [50, 50, 50, 50, 50, 9, 50, 25, 50]) {
    await use("-3 3 6")
    await step(ticks)
  }
})

machine("machine: shuttle changes lane at both ends", { stands: EVERYWHERE, blocks: shuttle }, async ({ go, use, break: dig, hold, step }) => {
  await go("-1 4 -2")
  await hold("stone")
  await use("-1 1 0", "west")
  await step(1)
  await dig("-2 1 0")
  await step(270)
  await go("3 4 -2")
  await hold("obsidian")
  await use("5 1 -1", "south")
  await step(60)
  await dig("5 1 0")
  await go("-1 4 -2")
  await hold("stone")
  await use("1 1 0", "west")
  await step(1)
  await dig("0 1 0")
  await step(100)
})

machine("machine: comparator ring lets a signal fade", { stands: EVERYWHERE, blocks: fader }, async ({ go, use, step }) => {
  await go("-2 5 -1")
  await use("-2 3 1")
  await step(150)
  await use("-2 3 1")
  await step(45)
  await use("-2 3 1")
  await step(150)
})

machine("machine: full adder, all inputs of a, b and carry", { stands: EVERYWHERE, blocks: fromFile("redstone-cpu/full-adder.schem") }, async ({ go, use, step }) => {
  const levers = { a: ["-1 3 0", "0 0 2"], b: ["5 0 4", "6 0 2"], carry: ["-1 3 0", "0 3 2"] } as const
  for (const name of ["a", "b", "a", "carry", "a", "b", "a", "carry"] as const) {
    const [place, lever] = levers[name]
    await go("-1 3 4")
    await go(place)
    await use(lever, "west")
    await step(24)
  }
})

machine("machine: flying dog, long flight", { blocks: fromFile("slimestone-ai/flying-dog.schem"), isLarge: true }, async ({ go, use, break: dig, hold, step }) => {
  for (const place of ["-3 10 5", "-3 10 22", "5 9 24"]) await go(place)
  await dig("6 6 26")
  await step(1)
  await hold("redstone_block")
  await use("5 6 26", "east")
  await step(1000)
  await go("-2 10 24")
  await go("-2 6 19")
  await hold("stone")
  await use("2 6 18", "west")
  await step(450)
})

machine("machine: complex machine launches a part of itself", { blocks: fromFile("slimestone-ai/complex-machine.schem"), isLarge: true }, async ({ go, use, break: dig, hold, step }) => {
  for (const place of ["-3 10 0", "-3 28 0", "5 37 0", "17 37 8", "17 27 9"]) await go(place)
  await hold("stone")
  await use("19 25 10", "west")
  await step(1)
  await dig("18 25 10")
  await step(40)
  await use("19 25 10", "west")
  await step(260)
})

machine("machine: tank moves 1410 blocks in one tick", { blocks: fromFile("slimestone-ai/tank.schem", [-28, 0, -12]), isLarge: true }, async ({ go, use, break: dig, hold, step }) => {
  for (const place of ["-1 2 2", "-1 0 2", "7 0 2", "7 3 2", "7 3 3", "7 5 3", "7 5 6", "7 6 6", "12 6 6", "12 8 6", "21 8 6", "21 10 6"]) await go(place)
  await hold("stone")
  for (const x of [20, 18, 16]) {
    await go(`${x + 1} 10 6`)
    await use(`${x} 10 6`, "up")
    await step(1)
    await dig(`${x} 11 6`)
    await step(150)
  }
})
