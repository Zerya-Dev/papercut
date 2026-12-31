import { type Context, test } from "mpt"
import { answers } from "./data/answers.ts"
import { one, places, rides, sounds, sources } from "./data/riding.ts"
import { CANNOT_WALK, night } from "./data/mobs.ts"

const still = (kind: string, more = "") => `id:${kind},${CANNOT_WALK}${more && `,${more}`}`
const carrying = (rider: string, more = "") => `{${CANNOT_WALK}${more && `,${more}`},Passengers:[{${still(rider)}}]}`

async function arena(context: Context, blocks: Record<string, string> = {}): Promise<void> {
  await context.scene.floor("stone", { size: 17 })
  await context.scene.place(blocks)
  await night(context)
}

const vitals = (context: Context, kinds: readonly string[]) =>
  answers(context, kinds.flatMap((kind) => ["Health", "Air", "Fire"].map((field) => `data get entity ${one(kind)} ${field}`)))

async function after(context: Context, moments: readonly number[], kinds: readonly string[]): Promise<void> {
  for (const wait of moments) {
    await context.step(wait)
    context.check(`${wait} ticks on`, [...(await places(context)), ...(await vitals(context, kinds))])
  }
}

async function end(context: Context): Promise<void> {
  context.check("seen", rides(context.player))
  context.check("sounds", sounds(context.player))
  context.check("their sources", await sources(context))
}

/** A player strikes the one or the other. */
for (const [name, target] of [["the rider", "chicken"], ["the vehicle", "pig"]] as const) {
  test(`riding: a player strikes ${name}`, async (context) => {
    const { scene, player, step } = context
    await arena(context)
    await player.command("gamemode survival")
    await player.moveTo("0.5 1 0.5", { yaw: 0, pitch: 0, ground: true })
    const pig = await scene.spawn("pig", "0.5 1 2.5", carrying("chicken"), { seed: "1" })
    await step(2)
    await player.attack(target === "pig" ? pig : "chicken")
    await after(context, [1, 3, 20], ["pig", "chicken"])
    await end(context)
  })
}

const BLOWS: Record<string, [kind: string, command: string]> = {
  "a blow that kills the rider": ["chicken", "100 minecraft:generic"],
  "a fall of the vehicle": ["pig", "4 minecraft:fall"],
  "an explosion beside the rider": ["chicken", "2 minecraft:explosion at 1.5 66 4.5"],
}

for (const [name, [kind, command]] of Object.entries(BLOWS)) {
  test(`riding: ${name}`, async (context) => {
    const { scene, player, step } = context
    await arena(context)
    await scene.spawn("pig", "0.5 1 2.5", carrying("chicken"), { seed: "1" })
    await step(2)
    await player.command(`damage ${one(kind)} ${command}`)
    await after(context, [1, 3, 25], ["pig", "chicken"])
    await end(context)
  })
}

const ARROWS: Record<string, string> = {
  "at the rider": "-5.5 2.9 2.5",
  "at the vehicle": "-5.5 1.45 2.5",
}

for (const [name, from] of Object.entries(ARROWS)) {
  test(`riding: an arrow ${name}`, async (context) => {
    const { scene, step } = context
    await arena(context)
    await scene.spawn("cow", "0.5 1 2.5", carrying("chicken"), { seed: "1" })
    await step(2)
    await scene.spawn("arrow", from, "{Motion:[1.6d,0.05d,0.0d]}", { seed: "1" })
    await after(context, [2, 4, 20], ["cow", "chicken"])
    await end(context)
  })
}

const BURNS: Record<string, Record<string, string>> = {
  "in fire": { "0 0 2": "netherrack", "0 1 2": "fire" },
  "in lava": { "0 0 2": "lava", "0 -1 2": "stone" },
}

for (const [name, blocks] of Object.entries(BURNS)) {
  test(`riding: a pig with a cow on it stands ${name}`, async (context) => {
    await arena(context, blocks)
    await context.scene.spawn("pig", "0.5 1 2.5", carrying("cow"), { seed: "1" })
    await after(context, [2, 20, 60], ["pig", "cow"])
    await end(context)
  })
}

test("riding: a zombie in the sun on a chicken", async (context) => {
  const { scene, player } = context
  await scene.floor("stone", { size: 17 })
  await player.command("time set noon")
  await scene.spawn("chicken", "0.5 1 2.5", carrying("zombie"), { seed: "1" })
  await after(context, [1, 40, 120], ["chicken", "zombie"])
  await end(context)
})

/** A pool that is `depth` blocks deep, around the column at "0 0 2". */
function pool(depth: number): Record<string, string> {
  const blocks: Record<string, string> = {}
  for (let y = 1; y <= depth; y++) {
    for (let x = -2; x <= 2; x++) for (let z = 0; z <= 4; z++) blocks[`${x} ${y} ${z}`] = x === -2 || x === 2 || z === 0 || z === 4 ? "glass" : "air"
  }
  return blocks
}

const DROWNINGS: [vehicle: string, rider: string, depth: number][] = [
  ["pig", "chicken", 2],
  ["pig", "chicken", 4],
  ["chicken", "zombie", 4],
  ["cow", "sheep", 4],
  ["zombie", "pig", 4],
  ["sheep", "zombie", 4],
]

for (const [vehicle, rider, depth] of DROWNINGS) {
  test(`riding: a ${vehicle} with a ${rider} on it in water ${depth} deep`, async (context) => {
    await arena(context, pool(depth))
    await context.scene.spawn(vehicle, "0.5 1 2.5", carrying(rider), { seed: "1" })
    // The water comes when they sit and are seen.
    await context.step(1)
    await context.player.command(`fill 0 65 2 2 ${64 + depth} 4 water`)
    await after(context, [1, 5, 20, 60], [vehicle, rider])
    await end(context)
  })
}

const WALLS: Record<string, number> = {
  "the head of the rider": 3,
  "the head of the vehicle": 2,
  "the legs of the vehicle": 1,
}

for (const [name, height] of Object.entries(WALLS)) {
  test(`riding: stone comes around ${name}`, async (context) => {
    const { scene, player, step } = context
    await arena(context)
    await scene.spawn("cow", "0.5 1 2.5", carrying("chicken"), { seed: "1" })
    await step(2)
    await player.command(`setblock 1 ${64 + height} 3 stone`)
    await after(context, [1, 20, 40], ["cow", "chicken"])
    await end(context)
  })
}
