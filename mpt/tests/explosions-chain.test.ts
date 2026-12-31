import { type Context, test } from "mpt"
import { arena, blasts, follow, primed, summon, upTo } from "./data/explosions.ts"
import { at, box } from "./data/spawning.ts"

/** The fuses and tosses of TNT that an explosion lights hang on the world's source. */
async function set(context: Context, blocks: Record<string, string>, seed: string): Promise<void> {
  await arena(context, blocks)
  await context.step(2)
  await context.server.worldRandom(seed)
  await summon(context, 0.5, 1, 0.5, "{fuse:0}")
}

test("explosions: an explosion lights the TNT block beside it", async (context) => {
  await set(context, { "1 1 0": "tnt" }, "301")
  await follow(context, [1, 2, 3, 8])
})

test("explosions: the sound and the packets of TNT that an explosion lights", async (context) => {
  await set(context, { "3 1 0": "tnt" }, "302")
  await context.step(4)
  context.check("sounds", context.player.saw("sound").map(({ tick, sound }) => `${tick} ${sound}`))
  context.check("entity", context.player.saw("entity").filter((probe) => probe.entity.startsWith("tnt")))
})

test("explosions: an explosion lights a row of TNT blocks", async (context) => {
  await set(context, box("tnt", [1, 1, 0], [5, 1, 0]), "303")
  await follow(context, [1, 2, 3, 8])
})

test("explosions: an explosion lights a cube of TNT blocks", async (context) => {
  await set(context, box("tnt", [1, 1, -1], [3, 3, 1]), "304")
  await follow(context, [1, 2, 5])
})

test("explosions: a chain of TNT blocks until the last has exploded", async (context) => {
  await set(context, box("tnt", [2, 1, 0], [6, 1, 0]), "305")
  await follow(context, upTo(12).map((i) => i * 4))
  context.check("explosions", blasts(context.player, { cells: true }))
  context.check("source after", await context.server.worldRandom())
})

/** Whether a neighbour's update lights a block before the explosion's own turn for it hangs on the order of the cells. */
for (const seed of ["401", "402", "403", "404"]) {
  test(`explosions: a redstone block beside TNT goes in the same explosion, seed ${seed}`, async (context) => {
    await set(context, { "3 1 0": "tnt", "2 1 0": "redstone_block", "3 1 1": "redstone_block", "4 1 0": "stone", "3 2 0": "stone" }, seed)
    await follow(context, [1, 2, 5])
  })
}

for (const seed of ["405", "406"]) {
  test(`explosions: a lever that powers TNT goes in the same explosion, seed ${seed}`, async (context) => {
    await set(context, { "3 1 0": "tnt", "2 1 0": "lever[face=wall,facing=west,powered=true]", "3 1 1": "stone" }, seed)
    await follow(context, [1, 2, 5])
  })
}

test("explosions: the burning TNT of two explosions in one tick", async (context) => {
  await arena(context, { "3 1 0": "tnt", "-3 1 0": "tnt" })
  await context.step(2)
  await context.server.worldRandom("306")
  await summon(context, 0.5, 1, 0.5, "{fuse:0}")
  await context.step(1)
  context.check("tick 1", await primed(context))
  await context.player.command(`summon tnt ${at(0.5, 1, 4.5)} {fuse:0}`)
  await context.step(2)
  context.check("tick 3", await primed(context))
})
