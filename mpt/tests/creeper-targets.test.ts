import { type Context, test } from "mpt"
import { type Attacked, changes, field, still, WALL } from "./data/creeper.ts"
import { CANNOT_WALK, night } from "./data/mobs.ts"

const RANGE_16 = `attributes:[{id:movement_speed,base:0},{id:follow_range,base:16}]`

interface Attack {
  /** Where the one that is hurt stands, east of the player, who is at 0.5. */
  x?: number
  wall?: boolean
  by?: "player" | "skeleton" | "goat" | null
  ticks?: number
  /** How long it has the player before its eyes first. */
  hunting?: number
}

/**
 * Two of a kind side by side, the first is hurt. The scene says for both whom they fight and by which of their ways of
 * looking: an empty list is one that was told.
 */
async function attacked(context: Context, mob: Attacked, { x = 7.5, wall = false, by = "player", ticks = 12, hunting }: Attack): Promise<void> {
  const { player, step, check } = context
  await field(context, wall ? WALL : {})
  await night(context)
  await player.command("gamemode survival")
  await player.command("gamerule natural_health_regeneration false")
  await player.moveTo(`${x > 12 ? -7.5 : 0.5} 1 0.5`, { yaw: -90, pitch: 0, ground: true })
  const from = x > 12 ? x - 8 : x
  const data = x > 12 && mob === "zombie" ? RANGE_16 : CANNOT_WALK
  await still(context, mob, from, 0.5, data)
  await still(context, mob, from, 3.5, data)
  if (by === "skeleton" || by === "goat") await still(context, by, -0.5, -2.5, "NoAI:1b")
  await step(4)
  check("before", await changes(context, hunting ?? 1))
  if (by) await player.command(`damage @e[type=${mob},limit=1,sort=nearest,x=${from + 1},y=65,z=1.5] 1 mob_attack by ${by === "player" ? "@s" : `@e[type=${by},limit=1]`}`)
  check("who fights whom", await changes(context, ticks))
}

for (const [name, attack] of [
  ["behind a wall, nobody hurt", { wall: true, by: null, ticks: 40 }],
  ["hurt behind a wall by a player", { wall: true, ticks: 320 }],
  ["beyond its range, nobody hurt", { x: 20.5, by: null, ticks: 40 }],
  ["hurt from beyond its range", { x: 20.5 }],
  ["hurt from beyond its range and behind a wall", { x: 20.5, wall: true }],
  ["hurt by a goat", { wall: true, by: "goat" }],
  ["hurt by a skeleton while it hunts a player", { by: "skeleton", hunting: 40 }],
] as const) {
  test(`entity: a creeper ${name}`, (context) => attacked(context, "creeper", attack))
}

for (const [name, attack] of [
  ["behind a wall, nobody hurt", { wall: true, by: null, ticks: 40 }],
  ["hurt behind a wall by a player", { wall: true, ticks: 320 }],
  ["hurt behind a wall by a skeleton", { wall: true, by: "skeleton" }],
  ["beyond its range, nobody hurt", { x: 20.5, by: null, ticks: 40 }],
  ["hurt from beyond its range", { x: 20.5 }],
  ["hurt by a goat", { wall: true, by: "goat" }],
  ["hurt by a skeleton while it hunts a player", { by: "skeleton", hunting: 40 }],
] as const) {
  test(`entity: a zombie ${name}`, (context) => attacked(context, "zombie", attack))
}
