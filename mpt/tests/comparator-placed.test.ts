import { test } from "mpt"

const WIRE_14 = {
  behind: {
    "1 0 -1": "stone", "1 1 -2": "redstone_block", "1 1 -1": "redstone_wire[north=side,power=15,south=side]",
    "1 1 0": "redstone_wire[north=side,power=14,south=side]",
  },
  beside: {
    "3 0 1": "stone", "4 1 1": "redstone_block", "3 1 1": "redstone_wire[east=side,power=15,west=side]",
    "2 1 1": "redstone_wire[east=side,power=14,west=side]",
  },
}

const INPUTS: Record<string, Record<string, string>> = {
  "back stronger": { "1 1 0": "redstone_block", ...WIRE_14.beside },
  "back equal to side": { "1 1 0": "redstone_block", "2 1 1": "redstone_block" },
  "back weaker": { ...WIRE_14.behind, "2 1 1": "redstone_block" },
  "side only": { "2 1 1": "redstone_block" },
}

for (const [name, inputs] of Object.entries(INPUTS)) {
  test(`comparator: output when placed (${name})`, async ({ scene, player, step }) => {
    await scene.place({
      "1 0 0": "stone",
      "1 0 1": "stone",
      "2 0 1": "stone",
      ...inputs,
      "1 1 2": "piston[facing=down]",
      "2 3 2": "stone",
    })
    await player.hold("comparator")
    await player.use("1 0 1")
    // Powers the piston without a block update (quasi-connectivity). An update from the comparator would extend it.
    await player.hold("redstone_block")
    await player.use("2 3 2", { face: "west" })
    await step(6)
    await player.hold("stone")
    await player.use("1 1 2", { face: "south" })
    await step(4)
  })
}
