import { type Context, test } from "mpt"
import { arena, summon } from "./data/explosions.ts"
import { box } from "./data/spawning.ts"

const KINDS = ["cow", "sheep", "chicken", "pig", "zombie"]

/** It stands, and lives through any one explosion, so that the damage shows. */
const TOUGH = `{attributes:[{id:movement_speed,base:0},{id:max_health,base:100}],Health:100f}`

async function mobs({ server }: Context): Promise<string[]> {
  const all = await server.entities()
  return all
    .filter((entity) => KINDS.includes(entity.type))
    .map((mob) => `${mob.type} health ${mob.health} at ${mob.pos.join(" ")} going ${mob.velocity?.join(" ")}`)
    .sort()
}

/** A TNT explodes at "0.5 1 0.5" beside a mob that cannot walk. */
async function beside(context: Context, kind: string, pos: string, blocks: Record<string, string> = {}, seed?: string): Promise<void> {
  await arena(context, blocks)
  await context.scene.spawn(kind, pos, TOUGH, { seed: "5" })
  await context.step(2)
  if (seed) await context.server.worldRandom(seed)
  await summon(context, 0.5, 1, 0.5, "{fuse:0}")
  await context.step(1)
  context.check("at once", await mobs(context))
  await context.step(1)
  context.check("a tick later", await mobs(context))
  await context.step(5)
  context.check("five ticks later", await mobs(context))
}

test("explosions: a cow that TNT kills is thrown all the same", async (context) => {
  await arena(context)
  await context.scene.spawn("cow", "2.5 1 0.5", "{attributes:[{id:movement_speed,base:0}]}", { seed: "5" })
  await context.step(2)
  await summon(context, 0.5, 1, 0.5, "{fuse:0}")
  await context.step(2)
  context.check("cow", await mobs(context))
})

for (let distance = 0; distance <= 8; distance++) {
  test(`explosions: a cow ${distance} blocks from TNT`, (context) => beside(context, "cow", `${distance}.5 1 0.5`))
}

for (const kind of ["sheep", "chicken", "pig", "zombie"]) {
  test(`explosions: a ${kind} 3 blocks from TNT`, (context) => beside(context, kind, "3.5 1 0.5"))
}

test("explosions: a cow off to the side and above", (context) => beside(context, "cow", "2.3 3 -1.8", { "2 2 -2": "obsidian" }))

test("explosions: a cow behind a wall", (context) => beside(context, "cow", "3.5 1 0.5", box("obsidian", [2, 1, -2], [2, 3, 2])))

test("explosions: a cow behind a low wall", (context) => beside(context, "cow", "3.5 1 0.5", box("obsidian", [2, 1, -2], [2, 1, 2])))

/** The slab, the fence and the door can be taken, which hangs on the world's source. */
const COVERS: Record<string, Record<string, string>> = {
  "a row of bottom slabs": box("stone_slab", [2, 1, -2], [2, 1, 2]),
  "a row of top slabs": box("stone_slab[type=top]", [2, 1, -2], [2, 1, 2]),
  "a fence": { "2 1 -1": "oak_fence[south=true]", "2 1 0": "oak_fence[north=true,south=true]", "2 1 1": "oak_fence[north=true]" },
  "an open door": { "2 1 0": "oak_door[half=lower,facing=east,open=true]", "2 2 0": "oak_door[half=upper,facing=east,open=true]" },
}

for (const [name, blocks] of Object.entries(COVERS)) {
  test(`explosions: a cow behind ${name}`, (context) => beside(context, "cow", "3.5 1 0.5", blocks, "201"))
}

test("explosions: a cow that nothing of the TNT can see", (context) =>
  beside(context, "cow", "3.5 1 0.5", {
    ...box("obsidian", [2, 1, -1], [2, 3, 1]),
    ...box("obsidian", [5, 1, -1], [5, 3, 1]),
    ...box("obsidian", [3, 1, -1], [4, 3, -1]),
    ...box("obsidian", [3, 1, 1], [4, 3, 1]),
    ...box("obsidian", [3, 3, 0], [4, 3, 0]),
  }))

test("explosions: two cows, one behind the other", async (context) => {
  await arena(context)
  await context.scene.spawn("cow", "2.5 1 0.5", TOUGH, { seed: "5" })
  await context.scene.spawn("cow", "4.5 1 0.5", TOUGH, { seed: "6" })
  await context.step(2)
  await summon(context, 0.5, 1, 0.5, "{fuse:0}")
  await context.step(2)
  context.check("cows", await mobs(context))
})
