import { type Context, test } from "mpt"
import { type Kind, night } from "./data/mobs.ts"

interface Death {
  data?: string
  /** Loot tables whose sequences start again, so that they give the same every time. */
  tables?: string[]
  by?: "a hand" | "a command"
  /** The player puts a saddle on it first. */
  saddle?: true
}

/** The seed of the mob decides how much experience it is worth. */
async function die(context: Context, kind: Kind, { data, tables = [], by = "a hand", saddle }: Death): Promise<void> {
  const { scene, player, step, check } = context
  await scene.floor("stone", { size: 13 })
  await night(context)
  await player.command("gamerule mob_drops true")
  await player.command("gamerule natural_health_regeneration false")
  await player.command("gamemode survival")
  for (const table of [kind, ...tables]) await player.command(`random reset minecraft:entities/${table} ${kind === "zombie" ? 1 : 3}`)
  await player.moveTo("0.5 1 0.5", { yaw: -90, pitch: 0, ground: true })
  await step(15)
  const mob = await scene.spawn(kind, "2.5 1 0.5", `{NoAI:1b,Health:0.5f${data ? `,${data}` : ""}}`, { seed: "1" })
  await step(1)
  if (saddle) {
    await player.give("saddle")
    await step(1)
    await player.interact(mob)
    await step(15)
    check("held", player.inventory)
  }
  if (by === "a hand") await player.attack(mob)
  else await player.command(`kill @e[type=${kind}]`)
  const items: Record<string, string> = {}
  for (let tick = 0; tick < 3; tick++) {
    await step(1)
    for (const { name, equipment } of player.entities("item")) items[name] ??= equipment.item!
  }
  check("left", Object.values(items))
  // The orbs come to the player. How many there are depends on chance, what they are worth together does not.
  await step(60)
  check("experience", player.saw("experience").at(-1)?.points ?? 0)
}

const BABY: Record<Kind, string> = { sheep: "Age:-24000", chicken: "Age:-24000", pig: "Age:-24000", zombie: "IsBaby:1b" }
const TABLES: Record<Kind, string[]> = { sheep: ["sheep/white"], chicken: [], pig: [], zombie: [] }

for (const kind of Object.keys(BABY) as Kind[]) {
  const tables = TABLES[kind]
  const deaths: Record<string, Death> = {
    "by a hand": {},
    "by a hand, burning": { data: "Fire:115s" },
    "by a command": { by: "a command" },
    "a baby, by a hand": { data: BABY[kind] },
    "a baby, by a command": { data: BABY[kind], by: "a command" },
  }
  for (const [name, death] of Object.entries(deaths)) {
    test(`drops: a ${kind} dies (${name})`, (context) => die(context, kind, { tables, ...death }))
  }
}

test("drops: a sheep dies (red)", (context) => die(context, "sheep", { data: "Color:14b", tables: ["sheep/red"] }))
test("drops: a sheep dies (shorn)", (context) => die(context, "sheep", { data: "Sheared:1b", tables: ["sheep/white"] }))
test("drops: a pig dies (with a saddle)", (context) => die(context, "pig", { saddle: true }))
test("drops: a chicken dies (a jockey's mount)", (context) => die(context, "chicken", { data: "IsChickenJockey:1b" }))
