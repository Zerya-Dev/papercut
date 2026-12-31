import { type Context, test } from "mpt"
import { arena, blasts, follow, heard, primed, sent, stand, summon, upTo } from "./data/explosions.ts"
import { at } from "./data/spawning.ts"

/** Each way of lighting a TNT block at "0 1 0", with what it needs in the scene. */
interface Way {
  blocks: Record<string, string>
  ready?(context: Context): Promise<void>
  light(context: Context): Promise<void>
}

const TNT = { "0 1 0": "tnt" }

const near = async (context: Context, item?: string) => {
  await stand(context.player, -2.5)
  if (item) await context.player.hold(item)
}

const filled = (item: string) => async (context: Context) => {
  await context.player.command(`item replace block ${at(-1, 1, 0)} container.0 with ${item}`)
}

const redstone = (x: number, y: number, z: number) => (context: Context) =>
  context.player.command(`setblock ${at(x, y, z)} redstone_block`)

const WAYS: Record<string, Way> = {
  "a lever": {
    blocks: { ...TNT, "-1 1 0": "lever[face=floor,facing=east]" },
    ready: (context) => near(context),
    light: ({ player }) => player.use("-1 1 0"),
  },
  "flint and steel": { blocks: TNT, ready: (context) => near(context, "flint_and_steel"), light: ({ player }) => player.use("0 1 0") },
  "a fire charge": { blocks: TNT, ready: (context) => near(context, "fire_charge"), light: ({ player }) => player.use("0 1 0") },
  "a redstone block set beside it": { blocks: TNT, light: redstone(1, 1, 0) },
  "placing it beside a redstone block": {
    blocks: { "1 1 0": "redstone_block" },
    ready: (context) => near(context, "tnt"),
    light: ({ player }) => player.use("0 0 0"),
  },
  "a dispenser with flint and steel": {
    blocks: { ...TNT, "-1 1 0": "dispenser[facing=east]" },
    ready: filled("flint_and_steel"),
    light: redstone(-1, 2, 0),
  },
  "a dispenser with TNT": { blocks: { "-1 1 0": "dispenser[facing=east]" }, ready: filled("tnt"), light: redstone(-1, 2, 0) },
  "breaking it while unstable": {
    blocks: { "0 1 0": "tnt[unstable=true]" },
    ready: async (context) => {
      await context.player.command("gamemode survival")
      await near(context)
    },
    light: ({ player }) => player.break("0 1 0"),
  },
}

/** The angle of the toss hangs on the world's source. */
async function lit(context: Context, way: Way): Promise<void> {
  await arena(context, way.blocks)
  await context.step(2)
  await way.ready?.(context)
  await context.step(2)
  await context.server.worldRandom("71")
  await way.light(context)
}

for (const [name, way] of Object.entries(WAYS)) {
  test(`explosions: TNT lit by ${name}, where the server has it in its first ticks`, async (context) => {
    await lit(context, way)
    await follow(context, upTo(14))
  })
}

for (const name of ["a lever", "flint and steel", "a dispenser with TNT"]) {
  test(`explosions: TNT lit by ${name}, what the player is sent`, async (context) => {
    await lit(context, WAYS[name]!)
    await context.step(14)
    context.check("entity", sent(context.player))
    context.check("sounds", heard(context.player))
  })
}

for (const name of ["a lever", "flint and steel", "a redstone block set beside it", "a dispenser with TNT"]) {
  test(`explosions: the tick in which TNT lit by ${name} is gone`, async (context) => {
    await lit(context, WAYS[name]!)
    await follow(context, [78, 79, 80, 81, 82])
  })
}

test("explosions: a player breaks unstable TNT in creative mode", async (context) => {
  await lit(context, { blocks: WAYS["breaking it while unstable"]!.blocks, ready: (c) => near(c), light: WAYS["breaking it while unstable"]!.light })
  await follow(context, [1, 5])
})

async function summoned(context: Context, data = "", blocks: Record<string, string> = {}): Promise<void> {
  await arena(context, blocks)
  await context.step(2)
  await summon(context, 0.5, 1, 0.5, data)
}

test("explosions: a summoned TNT lies still", async (context) => {
  await summoned(context)
  await follow(context, [1, 2, 3, 10, 40, 79, 80, 81])
})

test("explosions: what the player is sent about TNT that lies still", async (context) => {
  await summoned(context)
  await context.step(20)
  const before = sent(context.player).length
  await context.step(5)
  context.check("five ticks at rest", sent(context.player).slice(before))
})

test("explosions: a summoned TNT with a motion flies and lands", async (context) => {
  await summoned(context, "{Motion:[0.3d,0.4d,0.1d]}")
  await follow(context, upTo(25))
})

test("explosions: what the player is sent about TNT that flies and lands", async (context) => {
  await summoned(context, "{Motion:[0.3d,0.4d,0.1d]}")
  await context.step(20)
  context.check("entity", sent(context.player))
})

for (const fuse of [0, 1, 2]) {
  test(`explosions: a summoned TNT with a fuse of ${fuse}`, async (context) => {
    await summoned(context, `{fuse:${fuse}}`)
    await follow(context, [1, 2, 3])
    context.check("explosion", blasts(context.player))
  })
}

test("explosions: TNT without gravity hangs in the air", async (context) => {
  await arena(context)
  await context.step(2)
  await summon(context, 0.5, 3, 0.5, "{NoGravity:1b,Motion:[0.1d,0.0d,0.0d]}")
  await follow(context, [1, 2, 5, 10, 20])
})

test("explosions: the kept data of primed TNT", async (context) => {
  await summoned(context, "{fuse:60,explosion_power:2.5f}")
  await context.step(5)
  const read: string[] = []
  for (const field of ["fuse", "explosion_power", "block_state"]) {
    const before = context.player.messages().length
    await context.player.command(`data get entity @e[type=tnt,limit=1] ${field}`)
    await context.step()
    read.push(context.player.messages().slice(before).join(" ").replace(/.*data: /, ""))
  }
  context.check("data", read)
  context.check("left", (await primed(context)).length)
})
