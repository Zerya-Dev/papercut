import { test } from "mpt"
import { answers } from "./data/answers.ts"
import { build, world } from "./data/containers.ts"
import { dropped } from "./data/windows.ts"

const CASES = {
  "a time that is text": "{Items:[{Slot:0b,id:beef}],CookingTotalTimes:\"x\"}",
  "a list of plain numbers": "{Items:[{Slot:0b,id:beef}],CookingTotalTimes:[600,600,600,600]}",
  "times too few": "{Items:[{Slot:0b,id:beef},{Slot:1b,id:beef}],CookingTotalTimes:[I;600]}",
  "an unknown item": "{Items:[{Slot:0b,id:nope},{Slot:1b,id:stone}],CookingTotalTimes:[I;600,600,600,600]}",
  "an unknown item first, no times": "{Items:[{Slot:0b,id:nope},{Slot:1b,id:stone}]}",
  "a stone": "{Items:[{Slot:1b,id:stone}],CookingTimes:[I;0,5,0,0],CookingTotalTimes:[I;0,8,0,0]}",
}
for (const [name, data] of Object.entries(CASES)) {
  for (const lit of [true, false]) {
    test(`campfire: badly written (${name}${lit ? "" : ", not lit"})`, async (context) => {
      await build(context, { "2 1 0": `campfire[lit=${lit}]` })
      await context.player.command(`setblock 3 65 1 campfire[lit=${lit}]${data}`)
      for (const wait of [1, 1, 5]) {
        await context.step(wait)
        context.check(`${wait}`, { data: await answers(context, [`data get block ${world("2 1 0")}`]), dropped: dropped(context.player) })
      }
    })
  }
}
