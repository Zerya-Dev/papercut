import { type Context, test } from "mpt"
import { field, news, swelling, where } from "./data/creeper.ts"
import { CANNOT_WALK, night } from "./data/mobs.ts"
import { at } from "./data/spawning.ts"

const SURFACES: Record<string, Record<string, string>> = {
  stone: { "4 0 0": "stone" },
  "a slime block": { "4 0 0": "slime_block" },
  "a hay bale": { "4 0 0": "hay_block" },
  water: { "4 0 0": "water", "4 -1 0": "obsidian" },
}

interface Fall {
  height: number
  surface?: string
  near?: boolean
  data?: string
  ticks?: number
}

/** A creeper that cannot walk drops onto the block at 4 0 0. A player beside it in survival is what it swells for. */
async function fall(context: Context, { height, surface = "stone", near = false, data = "", ticks }: Fall): Promise<void> {
  const { scene, player, check } = context
  await field(context, SURFACES[surface])
  await night(context)
  await context.server.worldRandom("61")
  if (near) {
    await player.command("gamemode survival")
    await player.command("gamerule natural_health_regeneration false")
  }
  await player.moveTo(near ? "2.5 1 0.5" : "-4.5 1 0.5", { yaw: -90, pitch: 0, ground: true })
  await scene.spawn("creeper", `4.5 ${1 + height} 0.5`, `{${CANNOT_WALK}${data}}`, { seed: "1" })
  check("swelling", await swelling(context, ticks ?? 12 + height, () => where(context)))
  check("what the player is sent", news(player))
}

for (const [height, surface] of [
  [1, "stone"], [1, "a slime block"], [1, "water"], [2, "stone"], [2, "a slime block"], [2, "a hay bale"], [2, "water"], [10, "stone"], [10, "a slime block"], [10, "a hay bale"], [10, "water"], [20, "stone"], [20, "a slime block"], [20, "a hay bale"],
] as const) {
  test(`creeper: falls ${height} onto ${surface}`, (context) => fall(context, { height, surface }))
}

for (const height of [2]) {
  test(`creeper: falls ${height} beside a player`, (context) => fall(context, { height, near: true, ticks: 45 }))
}

test("creeper: falls 10 onto a slime block and a high Health", (context) =>
  fall(context, { height: 10, surface: "a slime block", data: ",Fuse:30s", ticks: 30 }))

/** It stands on a block that goes away when its counter is high, so the landing has to take some of it back. */
test("creeper: lit, it lands one block lower just before it would explode", async (context) => {
  const { scene, player, check } = context
  await field(context, { "4 1 0": "obsidian" })
  await night(context)
  await context.server.worldRandom("62")
  await player.moveTo("-4.5 1 0.5", { yaw: -90, pitch: 0, ground: true })
  await scene.spawn("creeper", "4.5 2 0.5", `{${CANNOT_WALK},ignited:1b}`, { seed: "1" })
  const first = await swelling(context, 23, () => where(context))
  await player.command(`setblock ${at(4, 1, 0)} air`)
  check("swelling", [...first, ...(await swelling(context, 16, () => where(context)))])
  check("what the player is sent", news(player))
})
