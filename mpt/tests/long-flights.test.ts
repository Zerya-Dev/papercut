import { fromFile, machine } from "./machines/turned.ts"

machine("machine: submarine flies 100 blocks", { room: "large", blocks: fromFile("slimestone-ai/submarine.schem", [-28, 0, 0], "large"), isLarge: true }, async ({ go, use, break: dig, hold, step }) => {
  await go("14 9 -4")
  await go("16 7 -1")
  await hold("stone")
  await use("16 5 2", "west")
  await step(1)
  await dig("15 5 2")
  await step(1750)
})

machine("machine: computer part flies 50 blocks", { room: "large", blocks: fromFile("slimestone-ai/moving-computer-part.schem", [0, 0, 0], "large"), isLarge: true }, async ({ go, use, hold, step }) => {
  await go("8 10 -2")
  await go("16 10 12")
  await go("15 5 16")
  await hold("stone_button")
  await use("17 2 14", "south")
  await go("16 12 12")
  await step(1500)
})
