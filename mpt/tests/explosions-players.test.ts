import { type Context, test } from "mpt"
import { arena, stand, summon } from "./data/explosions.ts"

/** A TNT explodes at "0.5 1 0.5", six blocks from the player unless a scene moves them. */
async function hit(context: Context, before: string[] = [], x = -5.5, prepare?: (context: Context) => Promise<void>): Promise<void> {
  await arena(context)
  await context.step(2)
  for (const command of before) {
    await context.player.command(command)
    await context.step()
  }
  await stand(context.player, x)
  await context.step(2)
  await prepare?.(context)
  await summon(context, 0.5, 1, 0.5, "{fuse:0}")
  await context.step(3)
}

const pushes = ({ player }: Context) =>
  player.saw("entity").flatMap((probe) => (probe.entity === player.name && probe.change === "push" ? [probe.impulse] : []))

/** Whether a player is told of full health again is no rule. */
const health = ({ player }: Context) =>
  player.saw("health").flatMap(({ health, food }) => (health === 20 ? [] : [`${health} ${food}`]))

function seen(context: Context): void {
  context.check("pushes", pushes(context))
  context.check("health", health(context))
}

const SURVIVAL = "gamemode survival"

for (const difficulty of ["peaceful", "easy", "normal", "hard"]) {
  test(`explosions: a player in survival mode, ${difficulty}`, async (context) => {
    await hit(context, [`difficulty ${difficulty}`, SURVIVAL])
    seen(context)
  })
}

test("explosions: a player nearer to the TNT", async (context) => {
  await hit(context, [SURVIVAL], -3.2)
  seen(context)
})

test("explosions: a creative player on the ground", async (context) => {
  await hit(context, [], -5.5, async ({ player, step }) => {
    await player.fly(false)
    await step(2)
  })
  seen(context)
})

test("explosions: a creative player who flies", async (context) => {
  await hit(context, [], -5.5, async ({ player, step }) => {
    await player.fly()
    await step(2)
  })
  seen(context)
})

test("explosions: a spectator", async (context) => {
  await hit(context, ["gamemode spectator"])
  seen(context)
})

test("explosions: a player in adventure mode", async (context) => {
  await hit(context, ["gamemode adventure"])
  seen(context)
})

const worn = (slot: string, piece: string, level: number) =>
  `item replace entity @s armor.${slot} with leather_${piece}[enchantments={blast_protection:${level}}]`

const PROTECTION: Record<number, string[]> = {
  1: [worn("chest", "chestplate", 1)],
  4: [worn("chest", "chestplate", 4)],
  7: [worn("chest", "chestplate", 4), worn("legs", "leggings", 3)],
  16: [worn("head", "helmet", 4), worn("chest", "chestplate", 4), worn("legs", "leggings", 4), worn("feet", "boots", 4)],
}

for (const [levels, commands] of Object.entries(PROTECTION)) {
  test(`explosions: a player with ${levels} levels of blast protection`, async (context) => {
    await hit(context, [SURVIVAL, ...commands])
    seen(context)
  })
}

test("explosions: the order in which a player learns of an explosion, the push and the harm", async (context) => {
  await hit(context, [SURVIVAL])
  const told = context.player.saw("effect", "health", "entity").flatMap((probe: any) => {
    if (probe.kind === "effect") return [`${probe.tick} ${probe.effect}`]
    if (probe.kind === "health") return probe.health === 20 ? [] : [`${probe.tick} health`]
    return probe.entity === context.player.name && ["push", "hurt"].includes(probe.change) ? [`${probe.tick} ${probe.change}`] : []
  })
  context.check("order", told)
})

test("explosions: who is said to have hurt a player", async (context) => {
  await hit(context, [SURVIVAL])
  context.check(
    "hurt",
    context.player.saw("entity").flatMap((probe) => (probe.change === "hurt" ? [`${probe.entity} ${probe.damage} ${probe.by ?? "nobody"}`] : [])),
  )
})

test("explosions: the death of a player by TNT", async (context) => {
  await hit(context, [SURVIVAL, "difficulty hard"], -1.5)
  context.check("messages", context.player.messageKeys())
  context.check("pushes", pushes(context))
  await context.player.respawn()
  await context.step(3)
})
