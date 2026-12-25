import { test } from "mpt"
import { answers } from "./data/answers.ts"

const SCENE = { "-6 1 0": "gold_block", "-5 1 0": "redstone_wire", "-4 1 0": "stone", "-4 2 0": "torch", "-6 2 0": "lever[face=floor]", "-3 1 0": "chest", "-3 2 0": "hopper[enabled=false]" }
const from = "-5 65 1 -2 66 1"

test("clone: what is copied where", async (context) => {
  const { scene, step, check } = context
  await scene.floor("stone", { size: 7 })
  await scene.place(SCENE)
  for (const [name, rest] of Object.entries({
    plain: "0 65 1", "masked over blocks": "0 65 1 masked", masked: "0 65 3 masked", filtered: "0 65 -1 filtered minecraft:stone", "filtered by tag": "0 65 -3 filtered #minecraft:wall_post_override", "the usual way": "0 65 5 replace normal",
    overlap: "-4 65 1", again: "0 65 1", "over itself": "-4 65 1 replace force", moved: "-5 65 -2 masked move", "moved over itself": "-4 65 -2 replace move", "nothing there": "0 75 1 masked",
  })) {
    check(name, await answers(context, [`clone ${from} ${rest}`]))
    await step()
  }
  check("wrong", await answers(context, ["clone 0 0 0 100 60 100 0 100 0", "clone 0 0 0 100 60 100 0 0 0", "clone 0 0 0 0 0 0 0 330 0", "clone 0 65 0 0 65 0 1 65 0 what", "clone 0 65 0 0 65 0 1 65 0 filtered", "clone 0 65 0 0 65 0", "clone 5 65 5 5 65 5 5 65 5 replace force", "clone 5 65 5 5 65 5 5 65 5"]))
})

test("clone: ticks that wait come along", async (context) => {
  const { scene, player, step, check } = context
  await scene.place({ "0 0 0": "stone", "0 1 0": "stone_button[face=floor,facing=north]", "4 0 0": "redstone_lamp" })
  await player.use("0 1 0")
  await step(3)
  check("answers", await answers(context, ["clone 1 65 1 1 65 1 5 65 1", "clone 1 65 1 1 65 1 3 65 1 replace move"]))
  await step(30)
})

test("clone: what the neighbours notice", async (context) => {
  const { scene, step, check } = context
  await scene.floor("stone", { size: 9 })
  await scene.place({
    "-4 1 -4": "redstone_block", "-3 1 -4": "oak_fence", "-2 1 -4": "sand", "-1 1 -4": "stone", "0 1 -4": "stone_stairs[facing=east]",
    "-5 1 0": "redstone_lamp", "-4 1 1": "redstone_wire", "-3 1 1": "oak_fence", "-2 0 0": "air", "-1 1 1": "torch", "1 1 0": "oak_fence", "0 1 1": "observer[facing=north]", "0 1 -1": "stone_stairs[facing=north]",
    "-1 1 -3": "wall_torch[facing=south]", "-3 1 -3": "oak_fence[north=true]",
  })
  check("answers", await answers(context, ["clone -3 65 -3 1 65 -3 -3 65 1"]))
  await step(5)
  check("moved", await answers(context, ["clone -3 65 -3 1 65 -3 -3 67 1 masked move"]))
  await step(30)
})

test("clone: blocks that hold each other", async (context) => {
  const { scene, step, check } = context
  await scene.place({ "0 0 0": "stone", "0 1 0": "oak_door[half=lower]", "0 2 0": "oak_door[half=upper]", "1 0 0": "stone", "1 1 0": "oak_fence", "2 0 0": "stone", "2 1 0": "rail", "3 1 0": "stone", "3 0 0": "stone", "3 1 1": "wall_torch[facing=south]", "6 0 0": "stone", "7 0 0": "stone" })
  check("answers", await answers(context, ["clone 1 64 1 4 66 2 6 64 1", "clone 1 64 1 4 66 2 1 70 1 replace move", "clone 1 71 1 4 72 2 1 75 1"]))
  await step(5)
})
