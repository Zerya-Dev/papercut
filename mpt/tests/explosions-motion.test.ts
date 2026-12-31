import { type Context, test } from "mpt"
import { arena, follow, primed, upTo } from "./data/explosions.ts"
import { at, box } from "./data/spawning.ts"

const TICKS = [...upTo(12), 16, 20, 30, 40]

async function dropped(context: Context, pos: string, motion: string, blocks: Record<string, string>): Promise<void> {
  await arena(context, blocks)
  await context.step(2)
  await context.scene.spawn("tnt", pos, `{fuse:200,Motion:${motion}}`)
  await follow(context, TICKS)
}

const SLIDE = "[0.35d,0.0d,0.05d]"
const FALL = "[0.0d,0.0d,0.0d]"

const strip = (state: string, y = 0) => box(state, [0, y, -1], [8, y, 1])

/** A pool of this, walled with obsidian, two blocks deep above the floor. */
const pool = (state: string) => ({
  ...box(OBSIDIAN_WALL, [-2, 1, -2], [2, 2, 2]),
  ...box(state, [-1, 1, -1], [1, 2, 1]),
})
const OBSIDIAN_WALL = "obsidian"

const SURFACES: Record<string, [pos: string, motion: string, blocks: Record<string, string>]> = {
  "slides over obsidian": ["0.5 1 0.5", SLIDE, {}],
  "slides over ice": ["0.5 1 0.5", SLIDE, strip("blue_ice")],
  "slides over soul sand": ["0.5 1 0.5", SLIDE, strip("soul_sand")],
  "slides over honey": ["0.5 1 0.5", SLIDE, strip("honey_block")],
  "slides over slime": ["0.5 1 0.5", SLIDE, strip("slime_block")],
  "falls on slime": ["0.5 7 0.5", FALL, strip("slime_block")],
  "falls on honey": ["0.5 7 0.5", FALL, strip("honey_block")],
  "falls on soul sand": ["0.5 7 0.5", FALL, strip("soul_sand")],
  "falls on a bottom slab": ["0.5 5 0.5", FALL, { "0 1 0": "stone_slab" }],
  "falls on the edge of a block": ["1.2 5 0.5", FALL, { "0 1 0": "obsidian" }],
  "flies against a wall": ["0.5 1 0.5", "[0.7d,0.3d,0.2d]", box("obsidian", [2, 1, -2], [2, 4, 2])],
  "sinks in still water": ["0.5 4 0.5", FALL, pool("water")],
  "slides through still water": ["-0.5 1 0.5", "[0.4d,0.0d,0.0d]", pool("water")],
  "falls through cobweb": ["0.5 5 0.5", FALL, { "0 2 0": "cobweb", "0 3 0": "cobweb" }],
  "is lifted by a column of bubbles": [
    "0.5 2 0.5",
    FALL,
    { ...pool("bubble_column[drag=false]"), ...box("soul_sand", [-1, 0, -1], [1, 0, 1]) },
  ],
  "is drawn down by a column of bubbles": [
    "0.5 4 0.5",
    FALL,
    { ...pool("bubble_column[drag=true]"), ...box("magma_block", [-1, 0, -1], [1, 0, 1]) },
  ],
}

for (const [name, [pos, motion, blocks]] of Object.entries(SURFACES)) {
  test(`explosions: primed TNT ${name}`, (context) => dropped(context, pos, motion, blocks))
}

test("explosions: flowing water carries primed TNT", async (context) => {
  await arena(context, { ...box("obsidian", [-3, 1, -1], [6, 1, -1]), ...box("obsidian", [-3, 1, 1], [6, 1, 1]), "-3 1 0": "obsidian" })
  await context.step(2)
  await context.player.command(`setblock ${at(-2, 1, 0)} water`)
  await context.step(40)
  await context.scene.spawn("tnt", "0.5 1 0.5", "{fuse:200}")
  await follow(context, TICKS)
})

interface Push {
  blocks: Record<string, string>
  /** Where the TNT starts and where the redstone block goes. */
  tnt: string
  power: [number, number, number]
}

const PUSHES: Record<string, Push> = {
  "a piston": { blocks: { "-1 1 0": "piston[facing=east]" }, tnt: "0.5 1 0.5", power: [-1, 2, 0] },
  "a stone block that a piston moves": { blocks: { "-2 1 0": "piston[facing=east]", "-1 1 0": "stone" }, tnt: "0.5 1 0.5", power: [-2, 2, 0] },
  "a slime block that a piston moves": { blocks: { "-2 1 0": "piston[facing=east]", "-1 1 0": "slime_block" }, tnt: "0.5 1 0.5", power: [-2, 2, 0] },
  "a slime block that a piston moves up from below": { blocks: { "0 1 0": "piston[facing=up]", "0 2 0": "slime_block" }, tnt: "0.5 3 0.5", power: [-1, 1, 0] },
  "a honey block that a piston moves under it": { blocks: { "-1 1 0": "piston[facing=east]", "0 1 0": "honey_block" }, tnt: "0.5 2 0.5", power: [-1, 2, 0] },
}

for (const [name, { blocks, tnt, power }] of Object.entries(PUSHES)) {
  test(`explosions: primed TNT pushed by ${name}`, async (context) => {
    await arena(context, blocks)
    await context.step(2)
    await context.scene.spawn("tnt", tnt, "{fuse:200}")
    await context.step(3)
    context.check("at rest", await primed(context))
    await context.player.command(`setblock ${at(...power)} redstone_block`)
    await follow(context, [...upTo(8), 12, 20])
  })
}
