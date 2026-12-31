import { type Context, test } from "mpt"
import { dropped, source } from "./data/equipment.ts"
import { night } from "./data/mobs.ts"

const WORN = [
  'mainhand:{id:"iron_sword",components:{"minecraft:damage":10}}',
  'offhand:{id:"stone",count:5}',
  'head:{id:"iron_helmet",components:{"minecraft:enchantments":{"minecraft:protection":2}}}',
  'chest:{id:"diamond_chestplate"}',
  'legs:{id:"golden_leggings"}',
  'feet:{id:"leather_boots"}',
  'body:{id:"iron_horse_armor"}',
  'saddle:{id:"saddle"}',
]
const PLACES = ["mainhand", "offhand", "head", "chest", "legs", "feet", "body", "saddle"]

const everywhere = (chance: string) => `drop_chances:{${PLACES.map((place) => `${place}:${chance}f`).join(",")}}`

const VANISHING = ["mainhand:{id:\"iron_sword\",components:{\"minecraft:enchantments\":{\"minecraft:vanishing_curse\":1}}}",
  'head:{id:"iron_helmet",components:{"minecraft:enchantments":{"minecraft:vanishing_curse":1}}}', 'feet:{id:"iron_boots"}']

interface Death {
  chances?: string
  worn?: readonly string[]
  by?: "a player" | "nobody"
  looting?: true
  more?: string
  drops?: false
}

/** Three zombies with seeds 1 to 3, so that several draws of the same kind are compared. */
async function die(context: Context, { chances = "", worn = WORN, by = "a player", looting, more = "", drops }: Death): Promise<void> {
  const { scene, player, step, check } = context
  await scene.floor("stone", { size: 17 })
  await night(context)
  await player.command(`gamerule mob_drops ${drops ?? true}`)
  await player.command("random reset minecraft:entities/zombie 1")
  await player.command("gamemode survival")
  await player.moveTo("0.5 1 0.5", { yaw: 0, pitch: 0, ground: true })
  if (looting) await player.give("iron_sword[enchantments={looting:3}]", 1, { slot: "hotbar.0" })
  await step(1)
  for (const [index, x] of [-2.5, 0.5, 3.5].entries()) {
    const data = `{NoAI:1b,equipment:{${worn.join(",")}}${chances && `,${chances}`}${more && `,${more}`}}`
    await scene.spawn("zombie", `${x} 1 2.5`, data, { seed: String(index + 1) })
  }
  await step(1)
  // Where the three stand in the world, which is what a selector counts.
  for (const x of [-1.5, 1.5, 4.5]) {
    const blow = by === "a player" ? "minecraft:player_attack by @s" : "minecraft:generic"
    await player.command(`damage @e[type=zombie,x=${x},y=65,z=3.5,distance=..1,limit=1] 100 ${blow}`)
  }
  await step(1)
  check("their sources", await source(context, "zombie"))
  await step(2)
  check("left", dropped(player))
  await step(160)
  check("experience", player.saw("experience").at(-1)?.points ?? 0)
}

const DEATHS: Record<string, Death> = {
  "never dropping": { chances: everywhere("0.0") },
  "the usual chances": {},
  "half chances": { chances: everywhere("0.5") },
  "sure chances": { chances: everywhere("1.0") },
  "kept whole": { chances: everywhere("2.0") },
  "the usual chances, by nobody": { by: "nobody" },
  "sure chances, by nobody": { chances: everywhere("1.0"), by: "nobody" },
  "kept whole, by nobody": { chances: everywhere("2.0"), by: "nobody" },
  "the usual chances, with Looting": { looting: true },
  "half chances, with Looting": { chances: everywhere("0.5"), looting: true },
  "a curse of vanishing": { worn: VANISHING, chances: everywhere("1.0") },
  "a curse of vanishing, kept whole": { worn: VANISHING, chances: everywhere("2.0") },
  "sure chances, as babies": { chances: everywhere("1.0"), more: "IsBaby:1b" },
  "sure chances, mob_drops off": { chances: everywhere("1.0"), drops: false },
}

for (const [name, death] of Object.entries(DEATHS)) {
  test(`drops: zombies die wearing things, ${name}`, (context) => die(context, death))
}
