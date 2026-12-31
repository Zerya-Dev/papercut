import { type Context, test } from "mpt"
import { at, BOTTOM, box, midnight } from "./data/spawning.ts"

/** Eight chunks, so that "at least one" does not depend on luck. */
const field = (floor: string) => box(floor, [31, BOTTOM, -33], [62, BOTTOM, 30])
/** Where the player stands above the field, far enough that all of it is allowed. */
const [X, Z] = [46, -1]

const above = ({ player }: Context) => player.command(`tp @s ${at(X, BOTTOM + 40, Z)}`)

const MONSTERS = new Set(["zombie", "zombie_villager", "skeleton", "creeper", "spider", "enderman", "witch", "slime"])
const ANIMALS = new Set(["cow", "sheep", "pig", "chicken", "horse", "donkey"])

async function stage(context: Context, floor: string): Promise<void> {
  await context.scene.place(field(floor))
  await above(context)
}

/** Vanilla looks at `spawn_monsters` again only when that rule or the difficulty changes, not with `spawn_mobs`. */
async function rules({ player }: Context, monsters: boolean): Promise<void> {
  await player.command("gamerule spawn_mobs true")
  await player.command("gamerule spawn_monsters false")
  if (monsters) await player.command("gamerule spawn_monsters true")
}

test("entity: nothing spawns with spawn_mobs off", async (context) => {
  const { server, step, check } = context
  await stage(context, "stone")
  await midnight(context)
  await step(100)
  check("mobs", (await server.entities()).length)
})

test("entity: spawn_mobs turned on alone brings no monsters", async (context) => {
  const { server, player, step, check } = context
  await stage(context, "stone")
  await midnight(context)
  await player.command("gamerule spawn_mobs true")
  await step(100)
  check("mobs", (await server.entities()).length)
})

test("entity: monsters spawn farther than 24 from the player", async (context) => {
  const { scene, player, step, check } = context
  await scene.place(box("stone", [15, BOTTOM, -1], [62, BOTTOM, 14]))
  await player.command(`tp @s ${at(16, BOTTOM + 1, 6)}`)
  await midnight(context)
  await rules(context, true)
  await step(100)
  const places = player.saw("entity").flatMap((probe) => (probe.change === "appear" && probe.type !== "player" ? [probe.pos] : []))
  const distances = places.map(([x, y, z]) => Math.hypot(x - 16, y - (BOTTOM + 1), z - 6))
  check("some came", places.length > 0)
  check("one of them nearer than 24", distances.some((distance) => distance < 23.5))
})

test("entity: monsters stay away with spawn_monsters off, animals come", async (context) => {
  const { server, step, check } = context
  await stage(context, "grass_block")
  await rules(context, false)
  await step(1210)
  const kinds = (await server.entities()).map(({ type }) => type)
  check("monsters", kinds.filter((kind) => MONSTERS.has(kind)).length)
  check("some animals", kinds.some((kind) => ANIMALS.has(kind)))
})

test("entity: animals spawn only in ticks divisible by 400", async (context) => {
  const { player, step, check } = context
  await stage(context, "grass_block")
  await rules(context, false)
  await step(1210)
  const ticks = player.saw("entity").flatMap((probe) => (probe.change === "appear" && ANIMALS.has(probe.type) ? [probe.tick] : []))
  check("some came", ticks.length > 0)
  check("in other ticks", ticks.filter((tick) => tick % 400 !== 0).length)
})

for (const [variant, data] of [["ordinary", "{NoAI:1b}"], ["persistent", "{NoAI:1b,PersistenceRequired:1b}"]] as const) {
  test(`entity: 70 zombies near the player and the monster cap (${variant})`, async (context) => {
    const { scene, server, step, check } = context
    await stage(context, "stone")
    await midnight(context)
    for (let n = 0; n < 70; n++) await scene.spawn("zombie", `${32 + (n % 14) * 2} ${BOTTOM + 30} ${-20 + Math.floor(n / 14) * 3}`, data)
    await rules(context, true)
    await step(60)
    const monsters = (await server.entities()).filter(({ type }) => MONSTERS.has(type)).length
    check("monsters", monsters === 70 ? "still 70" : monsters > 70 ? "more than 70" : "fewer than 70")
  })
}
