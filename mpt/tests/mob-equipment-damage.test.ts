import { type Context, test } from "mpt"
import { answers } from "./data/answers.ts"
import { data, learned, one, sounds, source } from "./data/equipment.ts"
import { night } from "./data/mobs.ts"

const PIECES = { head: "helmet", chest: "chestplate", legs: "leggings", feet: "boots" }

const suit = (material: string, components = "") =>
  Object.entries(PIECES).map(([slot, piece]) => `${slot}:{id:"${material}_${piece}"${components}}`).join(",")

const SUITS: Record<string, string> = {
  "nothing": "",
  "leather": suit("leather"),
  "iron": suit("iron"),
  "diamond": suit("diamond"),
  "iron, protection 4": suit("iron", ',components:{"minecraft:enchantments":{"minecraft:protection":4}}'),
  "a saddle and horse armor": 'saddle:{id:"saddle"},body:{id:"diamond_horse_armor"}',
  "pieces about to break": 'head:{id:"iron_helmet",components:{"minecraft:damage":164}},chest:{id:"iron_chestplate",components:{"minecraft:damage":239}}',
}

const BLOWS = ["4 minecraft:player_attack", "10 minecraft:mob_attack", "10 minecraft:mob_attack", "6 minecraft:falling_anvil", "8 minecraft:on_fire", "10 minecraft:magic", "18 minecraft:explosion"]

async function struck(context: Context, equipment: string): Promise<void> {
  const { scene, player, step, check } = context
  await scene.floor("stone", { size: 9 })
  await night(context)
  const zombie = await scene.spawn("zombie", "2.5 1 0.5", `{NoAI:1b,attributes:[{id:max_health,base:1000}],Health:1000f,equipment:{${equipment}}}`, { seed: "1" })
  await step(1)
  const health: string[] = []
  for (const blow of BLOWS) {
    await player.command(`damage ${one("zombie")} ${blow}`)
    await step(11)
    health.push(...(await answers(context, [`data get entity ${one("zombie")} Health`])))
  }
  check("health", health)
  check("what it wears", await data(context, "zombie", ["equipment"]))
  check("what changed for the client", learned(player, zombie).filter((probe) => probe.change === "equip" && probe.tick > 2))
  check("its source", await source(context, "zombie"))
}

for (const [name, equipment] of Object.entries(SUITS)) {
  test(`entity: blows on a zombie that wears ${name}`, (context) => struck(context, equipment))
}

interface Sunbath {
  head: string
  ticks: number
  baby?: true
}

async function sunbath(context: Context, { head, ticks, baby }: Sunbath): Promise<void> {
  const { scene, player, step, check } = context
  await scene.floor("stone", { size: 9 })
  const equipment = head && `,equipment:{head:${head}}`
  const zombie = await scene.spawn("zombie", "2.5 1 0.5", `{NoAI:1b${baby ? ",IsBaby:1b" : ""}${equipment}}`, { seed: "1" })
  await step(ticks)
  check("seen", learned(player, zombie))
  check("sounds", sounds(player).map(({ tick, sound }) => `${tick} ${sound}`))
  check("what it wears", await data(context, "zombie", ["equipment", "drop_chances"]))
  check("its source", await source(context, "zombie"))
}

const HEADS: Record<string, Sunbath> = {
  "a golden helmet until it breaks": { head: '{id:"golden_helmet",components:{"minecraft:damage":74}}', ticks: 300 },
  "an iron helmet": { head: '{id:"iron_helmet"}', ticks: 300 },
  "an unbreakable helmet": { head: '{id:"golden_helmet",components:{"minecraft:unbreakable":{}}}', ticks: 200 },
  "a carved pumpkin": { head: '{id:"carved_pumpkin"}', ticks: 200 },
  "a stone": { head: '{id:"stone",count:1}', ticks: 200 },
  "a zombie head": { head: '{id:"zombie_head"}', ticks: 200 },
  "a golden helmet as a baby": { head: '{id:"golden_helmet",components:{"minecraft:damage":74}}', ticks: 300, baby: true },
}

for (const [name, sun] of Object.entries(HEADS)) {
  test(`entity: a zombie in the sun with ${name}`, (context) => sunbath(context, sun))
}
