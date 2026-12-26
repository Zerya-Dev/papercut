import { test, type Context, type Player } from "mpt"
import { bends, hits, sounds, survive } from "./data/condition.ts"

const START = "0.5 1 0.5"
const POOL = "3.5 1 0.5"

/** Over the glass: a way through it would be refused. */
async function go(player: Player, to: string): Promise<void> {
  await player.moveTo("0.5 4 0.5")
  await player.moveTo("3.5 4 0.5")
  await player.moveTo(to, { ground: true })
}

async function leave(player: Player): Promise<void> {
  await player.moveTo("3.5 4 0.5")
  await player.moveTo("0.5 4 0.5")
  await player.moveTo(START, { ground: true })
}

/** Three blocks deep, so that even the eyes of an iron golem are under water. */
const pool = (below = "stone") => ({
  "3 0 0": below, "3 1 0": "water", "3 2 0": "water", "3 3 0": "water",
  ...Object.fromEntries([1, 2, 3].flatMap((y) => ["2 Y 0", "4 Y 0", "3 Y 1", "3 Y -1"].map((pos) => [pos.replace("Y", String(y)), "glass"]))),
})

function report({ player, check }: Pick<Context, "player" | "check">, entity?: string): void {
  check("air", bends(player, "air", entity))
  check("hits", hits(player, entity))
  check("bubbles", player.saw("entity").flatMap((seen) => (seen.change === "event" && /drown|death/.test(seen.event) && seen.entity === (entity ?? player.name) ? [`${seen.tick} ${seen.event}`] : [])))
  check("sounds", sounds(player, /drown/))
}

for (const [name, ...before] of [
  ["survival", undefined], ["Water Breathing", "effect give @s water_breathing infinite"], ["Conduit Power", "effect give @s conduit_power infinite"],
  ["drowning_damage off", "gamerule drowning_damage false"], ["creative", "gamemode creative"],
] as const) {
  test(`player: air under water and back (${name})`, async (context) => {
    const { scene, player, step } = context
    await scene.floor("stone", { size: 11 })
    await scene.place(pool())
    await survive(player, step, START)
    if (before[0]) await player.command(before[0])
    await step(1)
    await go(player, POOL)
    await step(365)
    await leave(player)
    await step(85)
    report(context)
  })
}

test("player: air comes back while Water Breathing lasts", async (context) => {
  const { scene, player, step } = context
  await scene.floor("stone", { size: 11 })
  await scene.place(pool())
  await survive(player, step, START)
  await go(player, POOL)
  await step(50)
  await player.command("effect give @s water_breathing infinite")
  await step(25)
  report(context)
})

test("player: only the eyes count for air", async (context) => {
  const { scene, player, step } = context
  await scene.floor("stone", { size: 11 })
  await scene.place({ ...pool(), "3 2 0": "air", "3 3 0": "air" })
  await survive(player, step, START)
  await go(player, POOL)
  await step(30)
  report(context)
})

for (const [name, below] of [["up", "soul_sand"], ["down", "magma_block"]] as const) {
  test(`player: breathes in a bubble column (${name})`, async (context) => {
    const { scene, player, step } = context
    await scene.floor("stone", { size: 11 })
    await scene.place(pool())
    await survive(player, step, START)
    await go(player, POOL)
    await step(60)
    await player.command(`setblock 4 64 1 ${below}`)
    await step(60)
    context.check("air", bends(player, "air"))
  })
}

test("player: Respiration makes air last", { repeat: 20 }, async ({ scene, player, step, check }) => {
  await scene.floor("stone", { size: 11 })
  await scene.place(pool())
  await player.give("iron_helmet[enchantments={respiration:3}]", 1, { slot: "armor.head" })
  await survive(player, step, START)
  await go(player, POOL)
  await step(200)
  const air = bends(player, "air").at(-1)
  check("air lost in 200 ticks", 300 - Number(air?.split(" ")[1] ?? 300))
})

test("player: a turtle helmet gives 10 seconds under water", async (context) => {
  const { scene, player, step } = context
  await scene.floor("stone", { size: 11 })
  await scene.place(pool())
  await player.give("turtle_helmet", 1, { slot: "armor.head" })
  await survive(player, step, START)
  await go(player, POOL)
  await step(240)
  report(context)
})

for (const type of ["cow", "zombie", "iron_golem", "cod", "axolotl", "turtle"] as const) {
  test(`mob: air under water (${type})`, async (context) => {
    const { scene, step } = context
    await scene.floor("stone", { size: 11 })
    await scene.place(pool())
    const mob = await scene.spawn(type, "3.5 1 0.5", "{NoAI:1b,Air:40s}")
    await step(85)
    report(context, mob)
  })
}

for (const [type, air] of [["cod", 40], ["squid", 40], ["axolotl", 40], ["dolphin", 0], ["turtle", 300], ["cow", 40]] as const) {
  test(`mob: air on dry land (${type})`, async (context) => {
    const { scene, step } = context
    await scene.floor("stone", { size: 11 })
    const mob = await scene.spawn(type, "3.5 1 0.5", type === "dolphin" ? "{Moistness:20,attributes:[{id:movement_speed,base:0}]}" : `{NoAI:1b,Air:${air}s}`)
    await step(85)
    report(context, mob)
  })
}
