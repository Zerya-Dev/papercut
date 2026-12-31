import { type Context, test } from "mpt"
import { arena, primed, summon } from "./data/explosions.ts"
import { at } from "./data/spawning.ts"

/** Stage 3. */
const items = async ({ server }: Context) => (await server.entities("item")).length

async function watch(context: Context, ticks: number): Promise<void> {
  for (let tick = 1; tick <= ticks; tick++) {
    await context.step()
    context.check(`tick ${tick}`, await primed(context))
  }
}

/** A piston east of "0 1 0" pushes a TNT block away from an explosion that comes while it moves, or before. */
for (const fuse of [1, 2, 3, 6]) {
  test(`explosions: TNT that a piston moves while TNT with a fuse of ${fuse} explodes beside it`, async (context) => {
    await arena(context, { "1 1 0": "piston[facing=east]", "2 1 0": "tnt" })
    await context.step(2)
    await context.server.worldRandom("601")
    await summon(context, 0.5, 1, 3.5, `{fuse:${fuse}}`)
    await context.player.command(`setblock ${at(1, 2, 0)} redstone_block`)
    await watch(context, 8)
    context.check("items", await items(context))
  })
}

/**
 * The stroke takes the slime that holds a coral fan before it takes the TNT beside the fan. The fan breaks, its
 * neighbours are told, and the TNT finds the redstone block over it.
 */
const DUPLICATOR = {
  "0 1 0": "piston[facing=east]",
  "1 1 0": "slime_block",
  "2 1 0": "slime_block",
  "2 1 1": "slime_block",
  "2 2 1": "slime_block",
  "1 2 0": "tnt",
  "1 3 0": "redstone_block",
  "1 2 1": "dead_brain_coral_wall_fan[facing=west]",
}

test("explosions: the usual duplicator, one stroke", async (context) => {
  await arena(context, DUPLICATOR)
  await context.step(2)
  await context.server.worldRandom("602")
  await context.player.command(`setblock ${at(-1, 1, 0)} redstone_block`)
  await watch(context, 6)
})

test("explosions: the usual duplicator, what the player is sent", async (context) => {
  await arena(context, DUPLICATOR)
  await context.step(2)
  await context.server.worldRandom("603")
  await context.player.command(`setblock ${at(-1, 1, 0)} redstone_block`)
  await context.step(6)
  context.check("entity", context.player.saw("entity").filter((probe) => probe.entity.startsWith("tnt")))
  context.check("sounds", context.player.saw("sound").map(({ tick, sound }) => `${tick} ${sound}`))
})

test("explosions: a stroke without the coral fan moves the TNT and lights nothing", async (context) => {
  const { "1 2 1": _fan, ...rest } = DUPLICATOR
  await arena(context, rest)
  await context.step(2)
  await context.player.command(`setblock ${at(-1, 1, 0)} redstone_block`)
  await watch(context, 6)
})

test("explosions: a piston that pushes TNT to a redstone block lights it where it lands", async (context) => {
  await arena(context, { "0 1 0": "piston[facing=east]", "1 1 0": "tnt", "3 1 0": "redstone_block" })
  await context.step(2)
  await context.server.worldRandom("604")
  await context.player.command(`setblock ${at(-1, 1, 0)} redstone_block`)
  await watch(context, 6)
})

/** Vanilla takes the pitch of a piston's sound from the world's source, so every stroke moves it on. */
for (const way of ["pushes out", "draws back"] as const) {
  test(`explosions: the world's source after a piston ${way}`, async (context) => {
    await arena(context, { "0 1 0": "piston[facing=east]" })
    await context.step(2)
    if (way === "draws back") {
      await context.player.command(`setblock ${at(-1, 1, 0)} redstone_block`)
      await context.step(6)
    }
    await context.server.worldRandom("605")
    await context.player.command(`setblock ${at(-1, 1, 0)} ${way === "pushes out" ? "redstone_block" : "air"}`)
    await context.step(6)
    context.check("source after", await context.server.worldRandom())
  })
}
