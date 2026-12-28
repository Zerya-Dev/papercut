import { test, type Context } from "mpt"
import { answers } from "./data/answers.ts"

const COW = "2.5 1 0.5"
const CANNOT_WALK = "attributes:[{id:movement_speed,base:0}]"
const KILL = "kill @e[type=cow]"
const burning = (ticks: number) => `Fire:${ticks}s`

interface Death {
  blocks?: Record<string, string>
  data?: string[]
  at?: string
  hands?: Record<string, string>
  /** Commands before the cow appears. */
  before?: string[]
  /** What happens to it: a number steps, `hit` strikes it a tick later, anything else is a command. */
  then?: (string | number)[]
  watch?: number
}

/** Every cow draws the same numbers, so that only the kind of its meat can differ. */
async function begin({ scene, player, step }: Context, { blocks = {}, hands = {}, before = [] }: Death): Promise<void> {
  await scene.floor("stone", { size: 13, y: -1 })
  await scene.floor("stone", { size: 13 })
  await scene.place(blocks)
  for (const rule of ["mob_drops true", "fire_spread_radius_around_player 0", "natural_health_regeneration false"]) await player.command(`gamerule ${rule}`)
  await player.command("gamemode survival")
  await player.command("random reset minecraft:entities/cow 3")
  for (const [slot, item] of Object.entries(hands)) await player.command(`item replace entity @s weapon.${slot} with ${item}`)
  for (const command of before) await player.command(command)
  await player.moveTo("0.5 1 0.5", { yaw: -90, pitch: 0, ground: true })
  await step(15)
}

async function watch({ player, step, check }: Context, ticks: number): Promise<void> {
  const seen: Record<string, string> = {}
  for (let tick = 0; tick <= ticks; tick++) {
    for (const { name, equipment } of player.entities("item")) seen[name] ??= `${equipment.item} after ${tick}`
    if (tick < ticks) await step(1)
  }
  check("left", Object.values(seen))
}

async function die(context: Context, death: Death): Promise<void> {
  const { scene, player, step } = context
  await begin(context, death)
  const cow = await scene.spawn("cow", death.at ?? COW, `{${["Health:1f", CANNOT_WALK, ...death.data ?? []].join(",")}}`)
  for (const what of death.then ?? []) {
    if (typeof what === "number") await step(what)
    else if (what === "hit") {
      await step(1)
      await player.attack(cow)
    } else await player.command(what)
  }
  await watch(context, death.watch ?? 3)
}

const HARDY = "Health:10f"

const SWORD = "wooden_sword[enchantments={fire_aspect:1}]"
const BOTH = { "2 1 0": "water", "3 1 0": "fire" }

const DEATHS: Record<string, Death> = {
  "by a command": { then: [KILL] },
  "by a command, burning": { data: [burning(100)], then: [KILL] },
  "in the last tick of its flames": { data: [burning(1)], then: [KILL] },
  "a tick after its flames": { data: [burning(1)], then: [1, KILL] },
  "two ticks before its flames end": { data: [burning(3), HARDY], then: [2, KILL] },
  "by its flames": { data: [burning(20)] },
  "by its flames, a moment later": { data: [burning(21)] },
  "of damage by flames, not burning": { then: ["damage @e[type=cow,limit=1] 5 on_fire"] },
  "of damage by fire, not burning": { then: ["damage @e[type=cow,limit=1] 5 in_fire"] },
  "of damage by lava, not burning": { then: ["damage @e[type=cow,limit=1] 5 lava"] },
  "of magic, burning": { data: [burning(100)], then: ["damage @e[type=cow,limit=1] 5 magic"] },
  "of cold, burning": { data: [burning(100)], then: ["damage @e[type=cow,limit=1] 5 freeze"] },
  "of a fall": { at: "2.5 7 0.5", watch: 25 },
  "of a fall, burning": { at: "2.5 7 0.5", data: [burning(110)], watch: 25 },
  "of a fall, burnt out on the way": { at: "2.5 7 0.5", data: [burning(5)], watch: 25 },
  "in fire": { blocks: { "2 1 0": "fire" } },
  "in soul fire": { blocks: { "2 0 0": "soul_sand", "2 1 0": "soul_fire" } },
  "in lava": { blocks: { "2 1 0": "lava" } },
  "in a lava cauldron": { blocks: { "2 1 0": "lava_cauldron" }, at: "2.5 1.3 0.5", data: ["NoAI:1b"] },
  "of a fall into fire": { blocks: { "2 1 0": "fire" }, at: "2.5 8 0.5", watch: 25 },
  "of a fall into lava": { blocks: { "2 1 0": "lava" }, at: "2.5 5 0.5", watch: 25 },
  "on magma": { blocks: { "2 0 0": "magma_block" } },
  "on magma, burning": { blocks: { "2 0 0": "magma_block" }, data: [burning(100)] },
  "on a campfire": { blocks: { "2 1 0": "campfire" }, at: "2.5 1.4375 0.5" },
  "on a soul campfire": { blocks: { "2 1 0": "soul_campfire" }, at: "2.5 1.4375 0.5" },
  "on a campfire, burning": { blocks: { "2 1 0": "campfire" }, at: "2.5 1.4375 0.5", data: [burning(100)] },
  "between a campfire and fire": { blocks: { "2 1 0": "campfire", "3 1 0": "fire" }, at: "3 1.4375 0.5" },
  "between fire and a campfire": { blocks: { "3 1 0": "campfire", "2 1 0": "fire" }, at: "3 1.4375 0.5" },
  "between a campfire and water, burning": { blocks: { "2 1 0": "campfire", "3 1 0": "water" }, at: "3 1.4375 0.5", data: [burning(110)] },
  "between water and a campfire, burning": { blocks: { "3 1 0": "campfire", "2 1 0": "water" }, at: "3 1.4375 0.5", data: [burning(110)] },
  "between water and fire": { blocks: BOTH, at: "3 1 0.5" },
  "between fire and water": { blocks: { "2 1 0": "fire", "3 1 0": "water" }, at: "3 1 0.5" },
  "between lava and water": { blocks: { "2 1 0": "lava", "3 1 0": "water" }, at: "3 1 0.5" },
  "in water, burning until now": { blocks: { "2 1 0": "water" }, data: [burning(110)], then: [KILL] },
  "in water, burning before": { blocks: { "2 1 0": "water" }, data: [burning(110)], then: [1, KILL] },
  "of its flames in water": { blocks: { "2 1 0": "water" }, data: [burning(20)] },
  "in powder snow, burning before": { blocks: { "2 1 0": "powder_snow" }, data: [burning(110)], then: [1, KILL] },
  "on magma beside water, burning before": { blocks: { "2 0 0": "magma_block", "3 0 0": "magma_block", "3 1 0": "water" }, at: "3 1 0.5", data: [burning(110)] },
  "in a wall, burning": { blocks: { "2 2 0": "stone" }, data: [burning(110)] },
  "a calf, burning": { data: [burning(100), "Age:-6000"], then: [KILL] },
  "by a hand": { then: ["hit"] },
  "by a hand, burning": { data: [burning(115)], then: ["hit"] },
  "by a sword": { hands: { mainhand: "wooden_sword" }, then: ["hit"] },
  "by a sword with Fire Aspect": { hands: { mainhand: SWORD }, then: ["hit"] },
  "by a sword with Fire Aspect 2": { hands: { mainhand: "iron_sword[enchantments={fire_aspect:2}]" }, then: ["hit"] },
  "by a stick with Fire Aspect": { hands: { mainhand: "stick[enchantments={fire_aspect:1}]" }, then: ["hit"] },
  "by a book of Fire Aspect": { hands: { mainhand: "enchanted_book[stored_enchantments={fire_aspect:1}]" }, then: ["hit"] },
  "by a sword with Fire Aspect, in water": { blocks: { "2 1 0": "water" }, hands: { mainhand: SWORD }, then: [3, "hit"] },
  "by a sword with Fire Aspect in the other hand": { hands: { mainhand: "wooden_sword", offhand: SWORD }, then: ["hit"] },
  "by a sword with other enchantments": { hands: { mainhand: "wooden_sword[enchantments={sharpness:5,knockback:1,flame:1}]" }, then: ["hit"] },
  "by a sword with Looting": { hands: { mainhand: "wooden_sword[enchantments={looting:3}]" }, then: ["hit"] },
  "by a sword with Looting, burning": { data: [burning(115)], hands: { mainhand: "wooden_sword[enchantments={looting:3}]" }, then: ["hit"] },
  "by a sword with Looting and Fire Aspect": { hands: { mainhand: "wooden_sword[enchantments={looting:3,fire_aspect:1}]" }, then: ["hit"] },
  "after a blow with Fire Aspect": { data: [HARDY], hands: { mainhand: SWORD }, then: ["hit", 5, KILL] },
  "in water, after a blow with Fire Aspect": { blocks: { "2 1 0": "water" }, data: [HARDY], hands: { mainhand: SWORD }, then: ["hit", 5, KILL] },
  "on magma before somebody with Fire Aspect": { blocks: { "2 0 0": "magma_block" }, hands: { mainhand: SWORD } },
  "on magma, not standing": { blocks: { "2 0 0": "magma_block" }, at: "2.5 1.5 0.5", watch: 10 },
}

for (const [name, death] of Object.entries(DEATHS)) test(`drops: a cow dies (${name})`, (context) => die(context, death))

const smelt = (more = "") => `{type:furnace_smelt${more}}`
const only = (item: string, ...steps: string[]) => `loot give @s loot {pools:[{rolls:1,entries:[{type:item,name:${item},modifier:[${steps.join(",")}]}]}]}`
const count = (number: number, more = "") => `{type:set_count,count:${number}${more}}`
const chance = (share: number) => `,condition:{type:random_chance,chance:${share}}`

const COOKING = { cookingtime: 200, experience: 0.1 }

const SMELTING = {
  data: {
    "data/m/recipe/dirt.json": { ...COOKING, type: "smelting", ingredient: "minecraft:dirt", result: { id: "minecraft:clay_ball", count: 3 } },
    "data/m/recipe/coal.json": { ...COOKING, type: "smelting", ingredient: "minecraft:coal", result: { id: "minecraft:diamond", components: { "minecraft:custom_name": "Pressed" } } },
    "data/m/recipe/paper.json": { ...COOKING, type: "smelting", ingredient: "minecraft:paper", result: { id: "minecraft:iron_sword" } },
    "data/m/recipe/gravel.json": { ...COOKING, type: "blasting", ingredient: "minecraft:gravel", result: { id: "minecraft:flint" } },
    "data/m/recipe/egg.json": { ...COOKING, type: "smoking", ingredient: "minecraft:egg", result: { id: "minecraft:bone" } },
  },
  steps: [
    only("beef", count(70)), only("beef", smelt()), only("dirt", count(2), smelt(), smelt()), only("paper", count(3), smelt()), only("beef", count(5), smelt()), only("beef", smelt(), count(5)), only("beef", count(70), smelt()),
    only("raw_iron", smelt()), only("sand", smelt()), only("stick", count(3), smelt()), only("gravel", smelt()), only("egg", smelt()), only("cooked_beef", smelt()),
    only("dirt", smelt()), only("dirt", count(5), smelt()), only("dirt", smelt(), count(5)), only("dirt", count(30), smelt()),
    only("dirt", count(5), smelt(), "{type:limit_count,limit:{max:4}}"), only("dirt", count(5), "{type:limit_count,limit:{max:4}}", smelt()),
    only("dirt", smelt(), smelt()), only("coal", count(2), smelt()), only("coal", '{type:set_name,name:"Black"}', smelt()), only("beef", '{type:set_name,name:"Moo"}', smelt()),
    only("stick", '{type:set_name,name:"Wood"}', smelt()), only("coal", smelt(), '{type:set_name,name:"White"}'),
    only("beef", count(0), smelt(), count(2, ",add:true")), only("beef", count(-3), smelt(), count(5, ",add:true")),
    only("beef", smelt(chance(1))), only("beef", smelt(chance(0))), only("dirt", count(5), smelt(",use_input_count:false")),
    `loot give @s loot {pools:[{rolls:1,modifier:[${smelt()}],entries:[{type:item,name:beef}]},{rolls:1,entries:[{type:item,name:beef}]}],modifier:[${smelt()}]}`,
  ],
}

test("loot: a step that smelts", async (context) => {
  const { server, scene, player, step, check } = context
  await scene.floor("stone", { size: 5 })
  await server.addPack("smelting", SMELTING.data)
  await player.command("reload")
  await player.command("gamemode survival")
  await player.moveTo("0.5 1 0.5", { ground: true })
  await step(1)
  const found: Record<string, unknown> = {}
  for (const command of SMELTING.steps) {
    await player.command("clear @s")
    await step(1)
    await player.command(command)
    await step(1)
    found[command.replace("loot give @s loot ", "")] = Object.values(player.inventory).join(", ")
  }
  check("given", found)
})

const given = (name: string, condition: unknown) => ({ rolls: 1, condition, entries: [{ type: "item", name }] })
const about = (entity: string, predicate: unknown) => ({ type: "entity_properties", entity, predicate })
const not = (term: unknown) => ({ type: "inverted", term })
const weapon = (mainhand: unknown) => about("direct_attacker", { equipment: { mainhand } })
const enchanted = (...enchantments: unknown[]) => weapon({ predicates: { enchantments } })

const ASKING = {
  pools: [
    given("diamond", about("this", { flags: { is_on_fire: true } })),
    given("emerald", about("this", { flags: { is_on_fire: false } })),
    given("coal", not(about("this", { flags: { is_on_fire: true } }))),
    given("apple", about("this", { "minecraft:flags": {} })),
    given("bread", about("this", { entity_type: "cow", flags: { is_on_fire: true } })),
    given("cake", about("this", { entity_type: "zombie", flags: { is_on_fire: true } })),
    given("stick", enchanted({ enchantments: "#smelts_loot" })),
    given("bone", not(enchanted({ enchantments: "#smelts_loot" }))),
    given("string", enchanted({ enchantments: "fire_aspect" })),
    given("feather", enchanted({ enchantments: "fire_aspect", levels: { min: 2 } })),
    given("flint", enchanted({ enchantments: "fire_aspect" }, { enchantments: "sharpness" })),
    given("clay", enchanted({ enchantments: ["knockback", "sharpness"] })),
    given("egg", weapon({ items: ["wooden_sword", "stick"] })),
    given("dirt", weapon({ items: "wooden_sword", predicates: { enchantments: [{ enchantments: "sharpness" }] } })),
    given("sand", weapon({})),
  ],
}

test("loot: what the table of a cow asks about its death", async (context) => {
  const { server, scene, player, step, check } = context
  await scene.floor("stone", { size: 13 })
  await server.addPack("asking", {
    "data/minecraft/loot_table/entities/cow.json": ASKING,
    "data/minecraft/tags/enchantment/smelts_loot.json": { replace: true, values: ["minecraft:sharpness"] },
  })
  await player.command("reload")
  await player.command("gamemode survival")
  await player.command("gamerule mob_drops true")
  await player.moveTo("0.5 1 0.5", { yaw: -90, pitch: 0, ground: true })
  const found: Record<string, string> = {}
  const sword = (enchantments: string) => `wooden_sword[enchantments={${enchantments}}]`
  for (const item of ["", "air", "stick", "wooden_sword", sword("fire_aspect:1"), sword("fire_aspect:2,sharpness:1"), sword("sharpness:1")]) {
    for (const fire of [0, 110]) {
      if (item) await player.command(`item replace entity @s weapon.mainhand with ${item}`)
      await step(15)
      const cow = await scene.spawn("cow", COW, `{NoAI:1b,Health:1f,Fire:${fire}s}`)
      await step(1)
      if (item) await player.attack(cow)
      else await player.command(KILL)
      await step(1)
      found[`${item || "a command"}${fire ? ", burning" : ""}`] = player.entities("item").map(({ equipment }) => equipment.item).join(", ")
      await player.command("kill @e[type=item]")
    }
  }
  check("left", found)
})

test("loot: /loot kill of a cow", async (context) => {
  const { scene, player, step, check } = context
  await scene.floor("stone", { size: 13 })
  await player.command("gamemode survival")
  await player.moveTo("0.5 1 0.5", { yaw: -90, pitch: 0, ground: true })
  const found: Record<string, string> = {}
  for (const age of [0, -6000]) {
    for (const fire of [0, 1000]) {
      await scene.spawn("cow", COW, `{NoAI:1b,Age:${age},Fire:${fire}s,attributes:[{id:max_health,base:100}],Health:100f}`)
      for (const [name, item] of [["nothing", "air"], ["Fire Aspect", SWORD], ["Looting", "wooden_sword[enchantments={looting:3}]"]] as const) {
        await player.command("clear @s")
        await player.command(`item replace entity @s weapon.mainhand with ${item}`)
        await player.command("random reset minecraft:entities/cow 3")
        await player.command("loot give @s kill @e[type=cow,limit=1]")
        await step(1)
        found[`${age ? "calf" : "cow"}${fire ? ", burning" : ""}, ${name}`] = Object.values(player.inventory).filter((text) => !text.includes("sword")).join(", ")
      }
      await player.command("kill @e[type=cow]")
      await step(25)
      await player.command("kill @e[type=item]")
      await step(1)
    }
  }
  check("given", found)
})

test("loot: a table asks about a death, with /loot", async (context) => {
  await context.scene.floor("stone", { size: 5 })
  const table = (condition: string) => `loot give @s loot {pools:[{rolls:1,condition:${condition},entries:[{type:item,name:dirt}]}]}`
  const asks = (entity: string, predicate = "{}") => table(`{type:entity_properties,entity:${entity},predicate:${predicate}}`)
  const FLAMES = "{flags:{is_on_fire:true}}"
  context.check("answers", await answers(context, [
    asks("this", FLAMES), asks("this", "{flags:{is_on_fire:false}}"), asks("this", "{entity_type:player}"), asks("direct_attacker"), asks("direct_attacker", FLAMES),
  ], true))
})
