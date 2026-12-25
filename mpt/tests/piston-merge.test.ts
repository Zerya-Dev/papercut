import { test } from "mpt"

// Slime pulls along a row of blocks that runs into a row already in the push. The merged row keeps the earlier row's
// place in the push order. The watchers end up different if it moved first, or if only its new blocks kept that place.

type Scene = Record<string, string>

const pushes: { lever: string; blocks: Scene; watchers: Scene[] }[] = [
  {
    lever: "-1 2 1",
    blocks: {
      "-1 1 1": "stone", "-1 2 1": "lever[face=floor]", "0 1 1": "sticky_piston[facing=east]", "1 1 1": "stone",
      "1 1 2": "slime_block", "1 2 1": "slime_block", "1 2 2": "slime_block", "2 1 1": "slime_block",
      "2 1 2": "oak_planks", "2 2 1": "slime_block",
    },
    watchers: [
      {
        "2 0 2": "sticky_piston[facing=up]", "2 1 2": "redstone_block",
      },
      {
        "2 2 3": "observer[facing=north]", "2 2 4": "stone", "3 1 3": "observer[facing=north]",
        "3 1 4": "sticky_piston[facing=east]",
      },
    ],
  },
  {
    lever: "-1 2 1",
    blocks: {
      "-1 1 1": "stone", "-1 2 1": "lever[face=floor]", "0 1 1": "sticky_piston[facing=east]", "1 1 1": "stone",
      "1 2 1": "slime_block", "1 2 2": "slime_block", "2 1 1": "slime_block", "2 1 2": "slime_block",
      "2 2 1": "oak_planks", "2 2 2": "slime_block",
    },
    watchers: [
      {
        "2 1 0": "obsidian", "2 2 0": "sticky_piston[facing=south]", "3 1 0": "redstone_wall_torch[facing=east]",
        "3 2 0": "slime_block",
      },
    ],
  },
  {
    lever: "-1 2 1",
    blocks: {
      "-1 1 1": "stone", "-1 2 1": "lever[face=floor]", "0 1 1": "sticky_piston[facing=east]", "1 1 0": "slime_block",
      "1 1 1": "slime_block", "1 2 0": "slime_block", "1 2 1": "stone", "2 2 0": "oak_planks", "2 2 1": "slime_block",
      "2 2 2": "slime_block",
    },
    watchers: [
      {
        "3 0 0": "sticky_piston[facing=south]", "3 0 2": "sticky_piston[facing=north]", "3 1 0": "observer[facing=up]",
        "3 1 2": "observer[facing=up]",
      },
      {
        "2 3 0": "observer[facing=down]", "2 4 0": "stone", "3 3 2": "observer[facing=down]",
        "3 4 0": "piston[facing=south]", "3 4 1": "observer[facing=up]", "3 4 2": "stone",
        "3 4 3": "piston[facing=west]",
      },
    ],
  },
]

for (const [i, { lever, blocks, watchers }] of pushes.entries()) {
  for (const [j, around] of watchers.entries()) {
    test(`push order: merged row keeps the earlier row's place (${i + 1}.${j + 1})`, async ({ scene, player, step }) => {
      await scene.place({ ...blocks, ...around })
      await player.use(lever)
      await step(10)
    })
  }
}
