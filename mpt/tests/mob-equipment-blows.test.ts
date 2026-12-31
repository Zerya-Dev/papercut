import { type Context, test } from "mpt"
import { data, learned, sounds, source } from "./data/equipment.ts"
import { night } from "./data/mobs.ts"

const enchanted = (enchantments: string) => `mainhand:{id:"iron_sword",components:{"minecraft:enchantments":{${enchantments}}}}`

const WEAPONS: Record<string, { equipment: string; more?: string }> = {
  "a sword": { equipment: 'mainhand:{id:"iron_sword"}' },
  "a sword about to break": { equipment: 'mainhand:{id:"iron_sword",components:{"minecraft:damage":249}}' },
  "fire and knockback": { equipment: enchanted('"minecraft:fire_aspect":2,"minecraft:knockback":2') },
  "sharpness 5": { equipment: enchanted('"minecraft:sharpness":5') },
  "burning bare hands": { equipment: "", more: "Fire:2000s," },
  "an off hand sword": { equipment: 'offhand:{id:"diamond_sword"}' },
}

async function fight(context: Context, difficulty: string, { equipment, more = "" }: (typeof WEAPONS)[string]): Promise<void> {
  const { scene, player, step, check } = context
  await scene.floor("stone", { size: 25 })
  await night(context)
  await player.command(`difficulty ${difficulty}`)
  await player.command("gamemode survival")
  await player.command("gamerule natural_health_regeneration false")
  // Nobody may die: a dead player's world is not emptied completely for the next test.
  await player.command("attribute @s max_health base set 200")
  await player.command("effect give @s instant_health 1 10")
  await player.moveTo("2.5 1 0.5", { yaw: 90, pitch: 0, ground: true })
  await step(2)
  const zombie = await scene.spawn("zombie", "0.5 1 0.5", `{${more}equipment:{${equipment}}}`, { seed: "1" })
  await step(70)
  check("health", player.saw("health").flatMap(({ tick, health }) => (health < 200 && tick > 3 ? [`${tick} ${health}`] : [])))
  // A client says nothing twice, so what it is told while joining depends on the test before.
  check("the player", learned(player, player.name).filter((probe) => probe.tick > 3))
  const knocks = player.saw("entity").flatMap((probe) => (probe.entity === player.name && probe.change === "velocity" ? [String(probe.velocity)] : []))
  check("knocked", [...new Set(knocks)].sort())
  check("the zombie", learned(player, zombie))
  check("sounds", sounds(player).map(({ tick, sound }) => `${tick} ${sound}`))
  check("what it wears", await data(context, "zombie", ["equipment"]))
  check("its source", await source(context, "zombie"))
}

for (const difficulty of ["easy", "normal", "hard"]) {
  for (const [name, weapon] of Object.entries(WEAPONS)) {
    // No blow wears a mob's sword, so one difficulty shows it.
    if (name === "a sword about to break" && difficulty !== "normal") continue
    test(`entity: a zombie strikes with ${name} (${difficulty})`, (context) => fight(context, difficulty, weapon))
  }
}
