import { test } from "mpt"

// A piston moves the blocks of a push one after another within one tick. The watchers around each push end up different
// when two neighbours in that order are swapped. Not covered: the 4th and 5th block of push 5, the 3rd and 4th of push 9.

type Scene = Record<string, string>

// With connected wires the scenes 5.6, 9.2 and 13.5 no longer notice when two blocks swap their turn.
const OPEN_WIRE = "redstone_wire[east=none,north=none,south=none,west=none]"

interface Push {
  name: string
  lever: string
  blocks: Scene
  /** One scene each: how long it takes, and what notices the order. */
  watchers: [ticks: number, blocks: Scene][]
}

const pushes: Push[] = [
  {
    name: "line of three",
    lever: "-1 2 1",
    blocks: {
      "-1 1 1": "stone", "-1 2 1": "lever[face=floor]", "0 1 1": "sticky_piston[facing=east]", "1 1 1": "stone",
      "2 1 1": "oak_planks", "3 1 1": "glass",
    },
    watchers: [
      [4, {
        "1 1 2": "piston[facing=down]", "2 2 1": "piston[facing=south]", "2 2 2": "redstone_block",
        "2 3 2": "redstone_torch", "3 1 2": "piston[facing=south]",
      }],
    ],
  },
  {
    name: "slime block, stone on every free side",
    lever: "-1 2 1",
    blocks: {
      "-1 1 1": "stone", "-1 2 1": "lever[face=floor]", "0 1 1": "sticky_piston[facing=east]", "1 0 1": "glass",
      "1 1 0": "iron_block", "1 1 1": "slime_block", "1 1 2": "gold_block", "1 2 1": "oak_planks", "2 1 1": "stone",
    },
    watchers: [
      [6, {
        "-1 0 1": "piston[facing=up]", "2 1 -1": "piston[facing=south]", "2 2 0": "sticky_piston[facing=south]",
        "2 3 1": "piston[facing=down]", "2 4 0": "redstone_block", "3 2 -1": "redstone_block",
      }],
      [5, {
        "2 0 2": "observer[facing=north]", "2 0 3": "sticky_piston[facing=east]", "3 1 2": "observer[facing=north]",
        "3 1 3": "sticky_piston[facing=down]",
      }],
      [5, {
        "1 0 1": "note_block", "3 -2 0": "stone", "3 -1 0": "redstone_torch", "3 -1 1": "obsidian", "3 0 0": "stone",
        "3 0 1": "redstone_wire[north=side,south=up]", "3 0 2": "obsidian",
        "3 1 2": "redstone_wire[north=side,south=side]",
      }],
    ],
  },
  {
    name: "three slime blocks stacked",
    lever: "-1 2 1",
    blocks: {
      "-1 1 1": "stone", "-1 2 1": "lever[face=floor]", "0 1 1": "sticky_piston[facing=east]", "1 1 1": "slime_block",
      "1 2 1": "slime_block", "1 3 1": "slime_block",
    },
    watchers: [
      [6, {
        "2 2 2": "sticky_piston[facing=east]", "3 1 1": "piston[facing=north]", "3 1 2": "slime_block",
        "3 2 2": "redstone_torch", "3 3 1": "sticky_piston[facing=north]", "3 3 2": "redstone_lamp",
      }],
    ],
  },
  {
    name: "square of slime blocks",
    lever: "-1 2 1",
    blocks: {
      "-1 1 1": "stone", "-1 2 1": "lever[face=floor]", "0 1 1": "sticky_piston[facing=east]", "1 1 1": "slime_block",
      "1 2 1": "slime_block", "2 1 1": "slime_block", "2 2 1": "slime_block",
    },
    watchers: [
      [6, {
        "-1 1 0": "sticky_piston[facing=south]", "3 0 1": "piston[facing=up]", "4 1 1": "redstone_block",
        "4 2 1": "piston[facing=west]",
      }],
      [6, {
        "2 -1 1": "stone", "2 0 1": "redstone_torch", "3 0 1": "piston[facing=west]",
      }],
    ],
  },
  {
    name: "cube of slime blocks",
    lever: "-1 2 1",
    blocks: {
      "-1 1 1": "stone", "-1 2 1": "lever[face=floor]", "0 1 1": "sticky_piston[facing=east]", "1 1 1": "slime_block",
      "1 1 2": "slime_block", "1 2 1": "slime_block", "1 2 2": "slime_block", "2 1 1": "slime_block",
      "2 1 2": "slime_block", "2 2 1": "slime_block", "2 2 2": "slime_block",
    },
    watchers: [
      [4, {
        "1 0 2": "obsidian", "1 0 3": "redstone_wall_torch[facing=south]", "1 1 3": "obsidian",
        "1 2 3": "redstone_wall_torch[facing=west]", "2 1 3": "redstone_wall_torch[facing=east]", "2 2 3": "obsidian",
      }],
      [6, {
        "2 0 2": "redstone_wall_torch[facing=north]", "2 0 3": "stone", "3 0 2": "piston[facing=west]",
      }],
      [6, {
        "2 -1 1": "obsidian", "2 0 1": "redstone_torch", "3 0 1": "sticky_piston[facing=west]",
      }],
      [7, {
        "2 3 2": "repeater[facing=north]", "3 3 2": "observer[facing=west]", "4 2 2": "observer[facing=west]",
        "4 3 2": "stone", "5 2 2": "sticky_piston[facing=south]",
      }],
      [5, {
        "2 2 -1": "piston[facing=east]", "2 3 0": "observer[facing=south]", "2 3 1": "repeater[facing=south]",
        "3 2 -1": "piston[facing=up]", "3 2 0": "observer[facing=south]",
      }],
      [4, {
        "2 0 0": "obsidian", "2 1 0": OPEN_WIRE, "2 2 0": "redstone_wall_torch[facing=north]",
        "3 -1 1": "obsidian", "3 0 0": "stone", "3 0 1": OPEN_WIRE, "3 1 0": OPEN_WIRE,
      }],
    ],
  },
  {
    name: "two branches from one slime block",
    lever: "-1 2 1",
    blocks: {
      "-1 1 1": "stone", "-1 2 1": "lever[face=floor]", "0 1 1": "sticky_piston[facing=east]", "1 1 1": "slime_block",
      "1 1 2": "slime_block", "1 1 3": "oak_planks", "1 2 1": "slime_block", "1 3 1": "stone",
    },
    watchers: [
      [6, {
        "2 -1 1": "redstone_block", "2 0 1": "piston[facing=east]", "2 0 2": "sticky_piston[facing=up]",
        "2 2 2": "stone", "2 3 2": "redstone_wire[east=side,west=side]", "3 0 2": "redstone_block",
        "3 2 1": "piston[facing=south]", "3 2 2": "observer[facing=up]", "3 3 1": "observer[facing=north]", "3 3 2": "redstone_torch",
        "3 4 2": "piston[facing=north]",
      }],
      [6, {
        "2 2 3": "piston[facing=north]", "2 3 2": "piston[facing=down]", "2 4 3": "redstone_block",
      }],
    ],
  },
  {
    name: "2 slime blocks, stones above, beside, below",
    lever: "-1 2 1",
    blocks: {
      "-1 1 1": "stone", "-1 2 1": "lever[face=floor]", "0 1 1": "sticky_piston[facing=east]", "1 0 1": "gold_block",
      "1 1 1": "slime_block", "1 1 2": "glass", "1 2 1": "stone", "2 1 1": "slime_block", "2 1 2": "iron_block",
      "2 2 1": "oak_planks",
    },
    watchers: [
      [6, {
        "2 -1 0": "redstone_block", "2 0 0": "sticky_piston[facing=south]", "3 0 1": "observer[facing=north]",
        "3 0 2": "piston[facing=west]", "3 1 0": "piston[facing=south]", "3 1 3": "observer[facing=north]",
        "4 1 1": "piston[facing=west]", "4 1 2": "observer[facing=down]", "4 1 3": "observer[facing=up]",
        "4 2 0": "redstone_block", "4 2 1": "piston[facing=west]",
      }],
      [7, {
        "2 0 -1": "sticky_piston[facing=east]", "2 0 0": "observer[facing=south]", "2 2 -1": "stone",
        "2 2 0": "observer[facing=south]",
      }],
      [6, {
        "3 1 3": "piston[facing=north]", "3 3 1": "redstone_block", "4 1 2": "piston[facing=west]",
        "4 1 3": "redstone_block", "4 2 1": "piston[facing=west]",
      }],
      [5, {
        "2 1 3": "observer[facing=north]", "2 1 4": "sticky_piston[facing=south]",
        "2 2 3": "sticky_piston[facing=down]", "3 2 2": "observer[facing=north]", "3 2 3": "stone",
      }],
    ],
  },
  {
    name: "stairs of slime blocks pushing stones",
    lever: "-1 2 1",
    blocks: {
      "-1 1 1": "stone", "-1 2 1": "lever[face=floor]", "0 1 1": "sticky_piston[facing=east]", "1 1 1": "slime_block",
      "1 2 1": "slime_block", "2 2 1": "slime_block", "2 3 1": "slime_block", "3 2 1": "oak_planks", "3 3 1": "stone",
    },
    watchers: [
      [6, {
        "3 3 0": "piston[facing=south]", "4 2 0": "piston[facing=south]", "4 3 0": "sticky_piston[facing=south]",
        "4 4 0": "redstone_block",
      }],
      [6, {
        "2 0 1": "piston[facing=up]", "3 0 1": "redstone_block",
      }],
      [5, {
        "3 2 2": "observer[facing=north]", "3 2 3": "sticky_piston[facing=down]", "4 2 2": "observer[facing=north]",
        "4 2 3": "sticky_piston[facing=west]",
      }],
      [4, {
        "2 2 0": "redstone_wall_torch[facing=north]", "3 1 2": "obsidian", "3 2 1": "note_block",
        "3 2 2": "redstone_torch",
      }],
    ],
  },
  {
    name: "slime behind a stone drags the row above",
    lever: "-1 2 1",
    blocks: {
      "-1 1 1": "stone", "-1 2 1": "lever[face=floor]", "0 1 1": "sticky_piston[facing=east]", "1 1 1": "stone",
      "1 2 1": "slime_block", "2 1 1": "slime_block", "2 2 1": "slime_block", "3 1 1": "oak_planks", "3 2 1": "glass",
    },
    watchers: [
      [6, {
        "3 0 1": "observer[facing=west]", "3 1 -1": "observer[facing=south]", "3 1 0": "sticky_piston[facing=north]",
        "3 1 2": "piston[facing=north]", "3 2 0": "observer[facing=up]", "3 2 2": "piston[facing=south]",
        "4 0 1": "piston[facing=up]", "4 0 2": "observer[facing=south]", "4 1 0": "sticky_piston[facing=west]",
        "4 1 2": "redstone_torch", "4 2 0": "slime_block",
      }],
      [5, {
        "2 1 -1": "piston[facing=east]", "2 3 1": OPEN_WIRE, "3 0 0": "glass", "3 1 -1": "stone",
        "3 1 0": "redstone_wire", "3 2 -1": "redstone_block", "3 2 0": "observer[facing=up]", "3 3 0": OPEN_WIRE,
        "3 3 1": OPEN_WIRE, "4 1 -1": "piston[facing=north]", "4 2 0": "observer[facing=south]",
        "4 3 0": "redstone_block",
      }],
      [6, {
        "-1 1 2": "sticky_piston[facing=north]", "3 0 1": "piston[facing=up]", "3 0 2": "redstone_block",
      }],
    ],
  },
  {
    name: "square of slime blocks across the push",
    lever: "-1 2 1",
    blocks: {
      "-1 1 1": "stone", "-1 2 1": "lever[face=floor]", "0 1 1": "sticky_piston[facing=east]", "1 1 1": "slime_block",
      "1 1 2": "slime_block", "1 2 1": "slime_block", "1 2 2": "slime_block",
    },
    watchers: [
      [6, {
        "2 0 2": "piston[facing=up]", "2 0 3": "redstone_block", "2 3 0": "observer[facing=west]",
        "2 3 1": "piston[facing=up]", "2 4 0": "redstone_torch",
      }],
      [6, {
        "1 4 1": "redstone_block", "2 3 1": "piston[facing=down]",
      }],
    ],
  },
  {
    name: "stone between slime, blocks above/below last",
    lever: "-1 2 1",
    blocks: {
      "-1 1 1": "stone", "-1 2 1": "lever[face=floor]", "0 1 1": "sticky_piston[facing=east]", "1 1 1": "slime_block",
      "1 2 1": "slime_block", "2 2 1": "stone", "3 1 1": "glass", "3 2 1": "slime_block", "3 3 1": "oak_planks",
    },
    watchers: [
      [6, {
        "2 0 1": "sticky_piston[facing=up]", "3 0 1": "redstone_block", "4 -1 1": "sticky_piston[facing=up]",
        "4 0 1": "note_block",
      }],
      [6, {
        "4 3 2": "sticky_piston[facing=down]", "5 1 1": "sticky_piston[facing=south]", "5 1 2": "redstone_block",
        "5 2 1": "piston[facing=north]", "5 2 2": "redstone_torch", "5 3 2": "stone",
      }],
      [4, {
        "1 1 2": "obsidian", "1 2 2": "redstone_wire[east=side,west=side]", "2 1 2": "stone", "2 2 1": "redstone_block",
        "2 2 2": "redstone_wire[east=side,north=side,west=side]", "3 2 2": "redstone_wall_torch[facing=south]",
      }],
      [8, {
        "2 2 1": "redstone_block", "2 2 2": "redstone_wall_torch[facing=north]", "2 2 3": "stone", "3 1 2": "obsidian",
        "3 2 2": "redstone_wire[east=side,west=side]", "4 2 2": "redstone_lamp",
      }],
    ],
  },
  {
    name: "slime bending around a gap",
    lever: "-1 2 1",
    blocks: {
      "-1 1 1": "stone", "-1 2 1": "lever[face=floor]", "0 1 1": "sticky_piston[facing=east]", "1 1 1": "slime_block",
      "1 2 1": "slime_block", "2 2 1": "slime_block", "3 1 1": "slime_block", "3 2 1": "slime_block", "4 1 1": "stone",
    },
    watchers: [
      [6, {
        "4 1 0": "sticky_piston[facing=south]", "4 2 0": "sticky_piston[facing=down]", "5 1 0": "glass",
        "5 2 0": "redstone_torch", "5 2 1": "sticky_piston[facing=down]",
      }],
      [6, {
        "1 0 1": "redstone_wall_torch[facing=north]", "1 0 2": "obsidian", "2 0 1": "piston[facing=up]",
      }],
      [5, {
        "3 3 1": "comparator[facing=east]", "4 3 1": "observer[facing=west]", "5 2 1": "observer[facing=west]",
        "5 3 1": "sticky_piston[facing=east]", "6 2 1": "piston[facing=up]",
      }],
      [4, {
        "2 3 1": "redstone_torch", "2 3 2": "piston[facing=east]", "2 3 3": "observer[facing=south]",
        "2 4 3": "redstone_torch", "3 3 1": "redstone_torch", "3 3 2": "note_block",
      }],
    ],
  },
  {
    name: "two rows joined by slime at both ends",
    lever: "-1 2 1",
    blocks: {
      "-1 1 1": "stone", "-1 2 1": "lever[face=floor]", "0 1 1": "sticky_piston[facing=east]", "1 1 1": "slime_block",
      "1 2 1": "slime_block", "2 1 1": "oak_planks", "2 2 1": "stone", "3 1 1": "slime_block", "3 2 1": "glass",
    },
    watchers: [
      [5, {
        "2 1 -1": "piston[facing=east]", "2 2 0": "observer[facing=south]", "4 1 -1": "sticky_piston[facing=west]",
        "4 1 0": "observer[facing=south]",
      }],
      [4, {
        "2 2 1": "redstone_block", "2 3 1": "redstone_lamp", "3 3 1": "redstone_wire",
      }],
      [4, {
        "2 0 0": "obsidian", "2 0 1": "redstone_wall_torch[facing=south]", "2 1 1": "note_block",
        "3 1 2": "redstone_wall_torch[facing=south]",
      }],
      [7, {
        "2 3 1": "piston[facing=east]", "3 2 -1": "stone", "3 2 0": "observer[facing=south]",
        "3 3 1": "sticky_piston[facing=east]", "3 4 1": "redstone_block", "4 1 -1": "sticky_piston[facing=north]",
        "4 1 0": "observer[facing=south]",
      }],
      [5, {
        "2 1 1": "redstone_block", "3 -1 1": "stone", "3 0 1": OPEN_WIRE, "4 -1 1": "stone",
        "4 0 1": OPEN_WIRE, "5 0 1": "stone", "5 1 1": OPEN_WIRE, "6 -1 1": "stone",
        "6 0 1": OPEN_WIRE,
      }],
    ],
  },
  {
    name: "push up",
    lever: "0 -1 1",
    blocks: {
      "0 -1 1": "lever[face=wall,facing=west]", "0 1 1": "gold_block", "1 -1 1": "stone",
      "1 0 1": "sticky_piston[facing=up]", "1 1 1": "slime_block", "1 1 2": "glass", "1 2 1": "slime_block",
      "1 2 2": "iron_block", "2 1 1": "stone", "2 2 1": "oak_planks",
    },
    watchers: [
      [4, {
        "-1 1 1": "piston[facing=east]", "-1 1 2": "sticky_piston[facing=north]", "-1 2 1": "redstone_block",
        "0 1 2": "glass", "0 1 3": "piston[facing=west]", "0 2 2": "redstone_wire[north=side,south=side]", "0 2 3": "redstone_block",
        "1 1 3": "sticky_piston[facing=west]",
      }],
      [10, {
        "2 -1 1": "piston[facing=west]", "2 1 1": "redstone_block", "3 1 1": "observer[facing=west]",
        "3 2 1": "observer[facing=west]", "4 2 1": "stone", "5 1 1": "piston[facing=south]",
      }],
      [6, {
        "2 2 0": "piston[facing=west]", "2 2 1": "redstone_block",
      }],
      [7, {
        "-1 2 2": "piston[facing=down]", "-1 3 1": "stone", "0 2 2": "observer[facing=east]",
        "0 3 1": "observer[facing=east]",
      }],
    ],
  },
  {
    name: "push north",
    lever: "1 2 4",
    blocks: {
      "0 1 2": "gold_block", "1 1 1": "slime_block", "1 1 2": "slime_block", "1 1 3": "sticky_piston[facing=north]",
      "1 1 4": "stone", "1 2 1": "oak_planks", "1 2 2": "stone", "1 2 4": "lever[face=floor]", "2 1 1": "iron_block",
      "2 1 2": "glass",
    },
    watchers: [
      [6, {
        "0 0 1": "piston[facing=up]", "0 2 0": "piston[facing=north]", "0 2 1": "redstone_block",
        "1 -1 1": "observer[facing=east]", "1 0 0": "sticky_piston[facing=south]", "1 0 1": "redstone_torch",
        "2 0 -1": "redstone_block", "2 1 -1": "piston[facing=south]",
      }],
      [6, {
        "0 0 0": "sticky_piston[facing=up]", "0 1 0": "note_block", "0 2 0": "redstone_block",
        "0 2 1": "sticky_piston[facing=south]", "0 2 2": "observer[facing=south]", "0 3 2": "redstone_torch",
        "1 3 2": "piston[facing=north]", "2 -1 0": "observer[facing=north]", "2 0 0": "redstone_torch",
        "2 0 1": "sticky_piston[facing=north]",
      }],
      [7, {
        "-1 1 0": "sticky_piston[facing=north]", "-1 2 1": "stone", "0 1 0": "observer[facing=east]",
        "0 2 1": "observer[facing=east]",
      }],
    ],
  },
  {
    name: "pull",
    lever: "-1 2 1",
    blocks: {
      "-1 1 1": "stone", "-1 2 1": "lever[face=floor,powered=true]",
      "0 1 1": "sticky_piston[facing=east,extended=true]", "1 1 1": "piston_head[facing=east,type=sticky]",
      "2 1 1": "slime_block", "2 2 1": "slime_block", "3 1 1": "slime_block", "3 2 1": "slime_block",
    },
    watchers: [
      [15, {
        "0 2 0": "piston[facing=north]", "0 2 1": "observer[facing=south]", "1 1 2": "observer[facing=south]",
        "1 1 3": "piston[facing=east]", "1 2 0": "observer[facing=north]", "1 2 2": "redstone_wire[north=side,south=side]",
        "1 2 3": "redstone_block",
      }],
    ],
  },
]

for (const [i, push] of pushes.entries()) {
  for (const [j, [ticks, watchers]] of push.watchers.entries()) {
    test(`push order: ${push.name} (${i + 1}.${j + 1})`, async ({ scene, player, step }) => {
      await scene.place({ ...push.blocks, ...watchers })
      await player.use(push.lever)
      await step(ticks)
    })
  }
}

test("push order: found by fuzzing (139)", async ({ scene, player, step }) => {
  await scene.place({
    "1 0 3": "stone",
    "1 1 3": "stone_button[face=floor]",
    "2 1 3": "piston[facing=south]",
    "2 1 4": "slime_block",
    "2 2 4": "redstone_block",
    "3 1 4": "sticky_piston[facing=west]",
  })
  await player.use("1 1 3")
  await step(5)
})

test("push order: found by fuzzing (163)", async ({ scene, player, step }) => {
  await scene.place({
    "3 1 3": "sticky_piston[facing=up]",
    "3 3 3": "slime_block",
    "4 0 3": "stone",
    "4 1 3": "stone_button[face=floor]",
    "4 3 3": "sticky_piston[facing=east]",
  })
  await player.use("4 1 3")
  await step(20)
  await player.use("4 1 3")
  await step(4)
})

test("push order: found by fuzzing (359)", async ({ scene, player, step }) => {
  await scene.place({
    "0 0 3": "stone",
    "0 1 1": "sticky_piston[facing=south]",
    "0 1 2": "slime_block",
    "0 1 3": "redstone_wire[east=side,west=side]",
    "0 1 4": "piston[facing=east]",
    "0 2 2": "redstone_block",
    "1 0 3": "stone",
    "1 1 3": "lever[face=floor]",
  })
  await player.use("1 1 3")
  await step(5)
})

test("push order: found by fuzzing (471)", async ({ scene, player, step }) => {
  await scene.place({
    "2 0 2": "stone",
    "2 1 2": "lever[face=floor]",
    "2 1 3": "observer[facing=north]",
    "2 1 4": "sticky_piston[facing=west]",
    "3 1 2": "sticky_piston[facing=south]",
    "3 1 4": "slime_block",
    "4 1 3": "stone",
    "4 1 4": "observer[facing=south]",
  })
  await player.use("2 1 2")
  await step(6)
  await player.use("2 1 2")
  await step(6)
})

test("push order: found by fuzzing (876)", async ({ scene, player, step }) => {
  await scene.place({
    "0 0 3": "stone",
    "0 1 1": "slime_block",
    "0 1 2": "piston[facing=north]",
    "0 1 3": "stone_button[face=floor]",
    "0 2 1": "slime_block",
    "1 1 0": "redstone_lamp",
    "1 1 1": "redstone_block",
    "1 2 0": "stone",
    "1 2 1": "stone",
    "1 3 0": "redstone_torch",
  })
  await player.use("0 1 3")
  await step(2)
})
