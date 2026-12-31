import { type Context, test } from "mpt"
import { field, news, swelling } from "./data/creeper.ts"
import { CANNOT_WALK, night } from "./data/mobs.ts"
import { box } from "./data/spawning.ts"

/** A lit creeper at 4.5, a zombie that stands 5 blocks from it, and a player in creative who looks on. */
async function lit(context: Context, data: string, { blocks = {}, ticks = 8, floor = "obsidian", rules = [] as readonly string[], seed = "13", light = ",ignited:1b" } = {}): Promise<void> {
  const { scene, player, check, server } = context
  if (floor === "obsidian") await field(context, blocks)
  else {
    await scene.floor("obsidian", { size: 25, y: -3 })
    await scene.place({ ...box(floor, [1, -2, -3], [7, 0, 3]), ...blocks })
  }
  await night(context)
  for (const rule of rules) await player.command(`gamerule ${rule}`)
  await player.moveTo("-7.5 1 0.5", { yaw: -90, pitch: 0, ground: true })
  await scene.spawn("zombie", "4.5 1 5.5", "{NoAI:1b}", { seed: "2" })
  await context.step(3)
  await server.worldRandom(seed)
  await scene.spawn("creeper", "4.5 1 0.5", `{${CANNOT_WALK}${light}${data}}`, { seed: "1" })
  check("swelling", await swelling(context, ticks, async () => `zombie ${(await server.entities("zombie"))[0]?.health ?? "gone"}`))
  check("what the player is sent", news(player))
  check("the source after", await server.worldRandom())
}

for (const fuse of [0, 5]) {
  test(`creeper: explodes with a Fuse of ${fuse}`, (context) => lit(context, `,Fuse:${fuse}s`))
}

test("creeper: nobody has lit it and its Fuse is 0", (context) => lit(context, ",Fuse:0s", { light: "" }))

for (const radius of [0, 10]) {
  test(`creeper: explodes with an ExplosionRadius of ${radius}`, (context) => lit(context, `,Fuse:2s,ExplosionRadius:${radius}b`))
}

test("creeper: explodes charged", (context) => lit(context, ",Fuse:2s,powered:1b"))

test("creeper: a charged one is asked what it saves", async (context) => {
  const { scene, player, step, check } = context
  await field(context)
  await player.moveTo("-4.5 1 0.5", { yaw: -90, pitch: 0, ground: true })
  await scene.spawn("creeper", "4.5 1 0.5", "{NoAI:1b,powered:1b,Fuse:7s,ExplosionRadius:5b}", { seed: "1" })
  await step(3)
  for (const name of ["powered", "Fuse", "ExplosionRadius", "ignited"]) {
    await player.command(`data get entity @e[type=creeper,limit=1] ${name}`)
    await step(1)
  }
  check("what the player is sent", news(player))
  check("answers", player.messageKeys().slice(-4))
})

/** What has dropped by the tick of the explosion, before anything lands on anything. */
const dropped = (context: Context) => {
  const counts: Record<string, number> = {}
  for (const { equipment } of context.player.entities("item")) {
    const [item, count] = equipment.item!.split(" ")
    counts[item!] = (counts[item!] ?? 0) + Number(count ?? 1)
  }
  return Object.entries(counts).sort()
}

for (const [name, rules, data] of [
  ["", [], ""],
  [" without mob_griefing", ["mob_griefing false"], ""],
  [" charged", [], ",powered:1b"],
  [" charged without drop decay", ["mob_explosion_drop_decay false"], ",powered:1b"],
] as const) {
  test(`creeper: a crater in dirt and stone${name}`, async (context) => {
    await lit(context, `,Fuse:1s${data}`, { floor: "stone", ticks: 1, rules: ["block_drops true", ...rules] })
    context.check("dropped", dropped(context))
  })
}
