import { test, type Context } from "mpt"
import { answers } from "./data/answers.ts"

const SIGNAL = "data get block 4 65 1 OutputSignal"

/** What the comparator east of (2, 1, 0) gives after each of these commands, 4 ticks later. */
async function strengths(context: Context, commands: readonly string[]): Promise<string[]> {
  const read: string[] = []
  for (const command of commands) {
    await context.player.command(command)
    await context.step(4)
    const [answer] = await answers(context, [SIGNAL])
    read.push(`${command} -> ${answer!.replace(/^.*-> /, "")}`)
  }
  return read
}

test("comparator: strength of a block by its state", async (context) => {
  await context.scene.floor("stone", { size: 9 })
  await context.scene.place({ "3 1 0": "comparator[facing=west]" })
  const states = [
    ...[0, 1, 4, 7, 8].map((level) => `composter[level=${level}]`), ...[0, 1, 6].map((bites) => `cake[bites=${bites}]`), "candle_cake", "red_candle_cake", "cauldron", ...[1, 2, 3].map((level) => `water_cauldron[level=${level}]`), "lava_cauldron",
    "powder_snow_cauldron[level=2]", ...[0, 1, 2, 3, 4].map((charges) => `respawn_anchor[charges=${charges}]`), "end_portal_frame", "end_portal_frame[eye=true]", "copper_bulb", "copper_bulb[lit=true]", "waxed_copper_bulb[lit=true]", "bee_nest", "beehive[honey_level=3]",
    ...["standing", "sitting", "running", "star"].map((pose) => `copper_golem_statue[copper_golem_pose=${pose}]`), "bookshelf", "ender_chest", "sculk_sensor", "creaking_heart", "command_block{SuccessCount:5}", "detector_rail",
  ]
  context.check("answers", await strengths(context, states.flatMap((state) => ["setblock 3 65 1 air", `setblock 3 65 1 ${state}`])))
})

test("comparator: reads through one full block", async (context) => {
  const { scene, check } = context
  await scene.floor("stone", { size: 9 })
  await scene.place({ "3 1 0": "comparator[facing=west]", "2 1 0": "stone" })
  const half = "barrel{Items:[{Slot:0b,id:stone,count:64},{Slot:1b,id:stone,count:64},{Slot:2b,id:stone,count:64},{Slot:3b,id:stone,count:64},{Slot:4b,id:stone,count:64}]}"
  check("answers", await strengths(context, [
    `setblock 2 65 1 ${half}`, "data modify block 2 65 1 Items set value []", "data modify block 2 65 1 Items append value {Slot:3b,id:stone,count:1}", "setblock 2 65 1 composter[level=5]", "setblock 2 65 1 composter[level=6]", "setblock 2 65 1 air",
    `setblock 2 65 1 ${half}`, "setblock 3 66 1 redstone_block", "setblock 3 66 1 redstone_torch", "setblock 3 66 1 air", "setblock 3 65 0 lever[face=wall,facing=north,powered=true]", "setblock 3 65 0 air",
    "setblock 3 65 3 redstone_wire", "setblock 3 65 2 redstone_wire", "setblock 3 65 4 redstone_block", "setblock 2 65 1 air", `setblock 2 65 1 ${half}`, "setblock 3 65 4 air",
    "setblock 3 65 1 glass", "setblock 3 65 1 slime_block", `setblock 3 65 1 ${half}`, "setblock 2 65 1 redstone_block", "setblock 2 65 1 composter[level=6]", "setblock 3 65 1 composter[level=1]", "setblock 3 66 1 redstone_block",
    "setblock 4 65 0 redstone_block", "setblock 4 65 0 air", "setblock 3 66 1 air", "setblock 3 65 1 air", "setblock 3 65 1 redstone_block",
  ]))
})

test("comparator: hears of contents around the corner", async (context) => {
  const { scene, player, step } = context
  await scene.floor("stone", { size: 9 })
  await scene.place({
    "0 1 0": "barrel", "1 1 0": "comparator[facing=west]", "2 1 0": "redstone_wire", "-1 1 0": "stone", "-2 1 0": "comparator[facing=east]", "-3 1 0": "redstone_wire", "0 1 1": "glass", "0 1 2": "comparator[facing=north]", "0 1 -1": "comparator[facing=north]",
    "0 0 -2": "stone", "0 2 0": "stone",
  })
  for (const items of ["[{Slot:0b,id:stone,count:64},{Slot:1b,id:stone,count:64}]", "[]"]) {
    await player.command(`data modify block 1 65 1 Items set value ${items}`)
    await step(6)
  }
})
