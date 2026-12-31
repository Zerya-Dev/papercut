import { type Context, test } from "mpt"
import { news, swelling, where, field } from "./data/creeper.ts"
import { CANNOT_WALK, night } from "./data/mobs.ts"
import { box } from "./data/spawning.ts"

/** A creeper at 4.5 and a player in survival who does not heal, far enough that it does not swell yet. */
async function meet(context: Context, from = "-1.5 1 0.5", { blocks = {}, data = `{${CANNOT_WALK}}`, difficulty = "easy" } = {}): Promise<void> {
  const { scene, player, step } = context
  await field(context, blocks)
  await night(context)
  await context.server.worldRandom("11")
  await player.command(`difficulty ${difficulty}`)
  await player.command("gamemode survival")
  await player.command("gamerule natural_health_regeneration false")
  await player.moveTo(from, { yaw: -90, pitch: 0, ground: true })
  await scene.spawn("creeper", "4.5 1 0.5", data, { seed: "1" })
  await step(30)
}

const report = ({ player, check }: Context, swell: string[]) => {
  check("swelling", swell)
  check("what the player is sent", news(player))
}

const go = ({ player }: Context, to: string) => player.moveTo(to, { ground: true })

for (const difficulty of ["easy", "hard"]) {
  test(`creeper: a player walks up to it and stands, ${difficulty}`, async (context) => {
    await meet(context, undefined, { difficulty })
    await go(context, "2.5 1 0.5")
    report(context, await swelling(context, 36))
    context.check("message", context.player.messageKeys().filter((key) => key.startsWith("death")))
    if (context.player.health === 0) await context.player.respawn()
  })
}

test("creeper: it walks to a player who stands, and swells", async (context) => {
  await meet(context, "-4.5 1 0.5", { data: "{}" })
  report(context, await swelling(context, 90, () => where(context)))
})

for (const [name, to] of [["to 5 blocks", "-0.5 1 0.5"], ["to 7.1 blocks", "-2.6 1 0.5"], ["to 8 blocks", "-3.5 1 0.5"]] as const) {
  test(`creeper: the player goes back ${name} while it swells`, async (context) => {
    await meet(context)
    await go(context, "2.5 1 0.5")
    const first = await swelling(context, 10)
    await go(context, to)
    report(context, [...first, ...(await swelling(context, 36))])
  })
}

test("creeper: the player comes near again after it has gone back to nothing", async (context) => {
  await meet(context)
  await go(context, "2.5 1 0.5")
  const first = await swelling(context, 8)
  await go(context, "-3.5 1 0.5")
  const back = await swelling(context, 14)
  await go(context, "2.5 1 0.5")
  report(context, [...first, ...back, ...(await swelling(context, 36))])
})

/** A wall that hides the player at 2.5 1 4.5 from the creeper, and not the straight way between them. */
const SIDE = box("obsidian", [3, 1, 3], [3, 3, 6])

for (const [name, hidden] of [["for a short while", 8], ["until it is calm", 30]] as const) {
  test(`creeper: the player hides behind a wall ${name}`, async (context) => {
    await meet(context, undefined, { blocks: SIDE })
    await go(context, "2.5 1 0.5")
    const first = await swelling(context, 12)
    await go(context, "2.5 1 4.5")
    const behind = await swelling(context, hidden)
    await go(context, "2.5 1 0.5")
    report(context, [...first, ...behind, ...(await swelling(context, 36))])
  })
}

test("creeper: the player changes to creative while it swells", async (context) => {
  await meet(context)
  await go(context, "2.5 1 0.5")
  const first = await swelling(context, 10)
  await context.player.command("gamemode creative")
  report(context, [...first, ...(await swelling(context, 25))])
})

test("creeper: with NoAI a player beside it changes nothing", async (context) => {
  await meet(context, undefined, { data: "{NoAI:1b}" })
  await go(context, "2.5 1 0.5")
  report(context, await swelling(context, 12))
})
