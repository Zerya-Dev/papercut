import { type Context, test } from "mpt"
import { field, news } from "./data/creeper.ts"
import { CANNOT_WALK, night } from "./data/mobs.ts"
import { at } from "./data/spawning.ts"

async function ready(context: Context, blocks: Record<string, string> = {}): Promise<void> {
  const { player, server } = context
  await field(context, blocks)
  await night(context)
  await server.worldRandom("51")
  await player.command("gamemode survival")
  await player.command("gamerule natural_health_regeneration false")
  await player.moveTo("-5.5 1 0.5", { yaw: -90, pitch: 0, ground: true })
}

const mount = ({ player }: Context, rider: string, vehicle: string) =>
  player.command(`ride @e[type=${rider},limit=1] mount @e[type=${vehicle},limit=1]`)

/** Where the creeper and the other one are after each tick, how far it has swelled and by which goals. */
async function together(context: Context, other: string, ticks: number): Promise<string[]> {
  const { server, step } = context
  const seen: string[] = []
  for (let tick = 1; tick <= ticks; tick++) {
    await step(1)
    const [creeper] = await server.entities("creeper")
    const [second] = await server.entities(other)
    seen.push([
      `${tick}`,
      creeper ? `creeper ${creeper.pos.join(" ")} swell ${creeper.swell} ${creeper.goals!.includes("swell") ? "swelling" : ""}` : "creeper gone",
      second ? `${other} ${second.pos.join(" ")} health ${second.health}` : `${other} gone`,
    ].join(" | "))
  }
  return seen
}

const approach = ({ player }: Context) => player.moveTo("2.5 1 0.5", { ground: true })

for (const [name, when] of [["long before a player comes", -1], ["while it swells", 10]] as const) {
  test(`creeper: a zombie is put on it ${name}`, async (context) => {
    const { scene, check, step } = context
    await ready(context)
    await scene.spawn("creeper", "4.5 1 0.5", `{${CANNOT_WALK}}`, { seed: "1" })
    await scene.spawn("zombie", "6.5 1 0.5", `{${CANNOT_WALK}}`, { seed: "2" })
    await step(30)
    if (when <= 0) await mount(context, "zombie", "creeper")
    // A mob learns only every fifth tick that somebody steers it.
    if (when < 0) await step(6)
    await approach(context)
    const first = await together(context, "zombie", when > 0 ? when : 45)
    if (when > 0) await mount(context, "zombie", "creeper")
    check("together", [...first, ...(when > 0 ? await together(context, "zombie", 35) : [])])
    check("what the player is sent", news(context.player).filter((probe) => !JSON.stringify(probe).includes('"velocity"')))
  })
}

for (const [vehicle, name] of [["pig", "on a pig"], ["chicken", "on a chicken"]] as const) {
  test(`creeper: ${name}, a player comes`, async (context) => {
    const { scene, check, step } = context
    await ready(context)
    await scene.spawn(vehicle, "4.5 1 0.5", `{${CANNOT_WALK}}`, { seed: "2" })
    await scene.spawn("creeper", "4.5 1 0.5", `{${CANNOT_WALK}}`, { seed: "1" })
    await mount(context, "creeper", vehicle)
    await step(30)
    await approach(context)
    check("together", await together(context, vehicle, 45))
    check("what the player is sent", news(context.player).filter((probe) => !JSON.stringify(probe).includes('"velocity"')))
  })
}

for (const vehicle of ["pig"]) {
  test(`creeper: falls 10 on a ${vehicle}`, async (context) => {
    const { scene, check } = context
    await ready(context)
    await scene.spawn(vehicle, "4.5 11 0.5", `{${CANNOT_WALK}}`, { seed: "2" })
    await scene.spawn("creeper", "4.5 11 0.5", `{${CANNOT_WALK}}`, { seed: "1" })
    await mount(context, "creeper", vehicle)
    check("together", await together(context, vehicle, vehicle === "pig" ? 30 : 110))
  })
}

test("creeper: lit in a boat", async (context) => {
  const { player, scene, check, step } = context
  await ready(context)
  await player.command(`summon oak_boat ${at(4.5, 1, 0.5)}`)
  await scene.spawn("creeper", "4.5 1 0.5", `{${CANNOT_WALK}}`, { seed: "1" })
  await mount(context, "creeper", "oak_boat")
  await step(3)
  await player.command(`data merge entity @e[type=creeper,limit=1] {ignited:1b}`)
  check("together", await together(context, "oak_boat", 33))
})
