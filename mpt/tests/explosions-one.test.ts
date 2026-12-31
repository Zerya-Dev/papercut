import { type Context, test } from "mpt"
import { arena, blasts, slab, summon } from "./data/explosions.ts"
import { box } from "./data/spawning.ts"

/**
 * One explosion of TNT from a seeded source. The blocks that go, the count in the packet and the state of the source all
 * hang on the world's source.
 */
async function explode(context: Context, seed: string, blocks: Record<string, string>, data = "", height = 1): Promise<void> {
  await arena(context, blocks, "air")
  await context.step(2)
  await context.server.worldRandom(seed)
  await summon(context, 0.5, height, 0.5, data || "{fuse:0}")
  await context.step(1)
  context.check("source after", await context.server.worldRandom())
  await context.step(2)
  context.check("packet", blasts(context.player, { cells: true }))
}

const player = { "-9 0 0": "obsidian" }

const SCENES: Record<string, [seed: string, blocks: Record<string, string>, data?: string, height?: number]> = {
  "in the air, far from every block": ["101", player, "", 20],
  "in the air, another seed": ["-5238", player, "", 20],
  "on stone": ["102", slab("stone")],
  "on stone, another seed": ["88172645", slab("stone")],
  "on dirt": ["103", slab("dirt")],
  "on obsidian": ["104", slab("obsidian")],
  "in water": ["105", { ...box("water", [-4, 1, -4], [4, 3, 4]), ...slab("stone") }],
  "inside stone": ["106", box("stone", [-6, -4, -6], [6, 6, 6])],
  "beside waterlogged stairs and a waterlogged fence": [
    "107",
    { ...slab("obsidian"), "1 1 0": "oak_stairs[waterlogged=true]", "-1 1 0": "oak_fence[waterlogged=true]", "0 1 1": "oak_stairs", "0 1 -1": "oak_fence" },
  ],
  "far above the upper half of a door": [
    "108",
    { ...slab("obsidian"), "0 1 0": "oak_door[half=lower,facing=east]", "0 2 0": "oak_door[half=upper,facing=east]" },
    "",
    5,
  ],
  "on stone with a power of 1": ["109", slab("stone"), "{fuse:0,explosion_power:1.0f}"],
  "on stone with a power of 0": ["110", slab("stone"), "{fuse:0,explosion_power:0.0f}"],
  "on stone with a power of 2.5": ["111", slab("stone"), "{fuse:0,explosion_power:2.5f}"],
  "on a floor of glass, which leaves nothing": ["112", slab("glass")],
}

for (const [name, [seed, blocks, data, height]] of Object.entries(SCENES)) {
  test(`explosions: one TNT explodes ${name}`, (context) => explode(context, seed, blocks, data, height))
}
