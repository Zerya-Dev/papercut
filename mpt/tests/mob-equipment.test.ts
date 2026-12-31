import { type Context, test } from "mpt"
import { answers } from "./data/answers.ts"
import { data, learned, one, SLOTS, sounds } from "./data/equipment.ts"
import { at } from "./data/spawning.ts"
import { night } from "./data/mobs.ts"

const KINDS = ["zombie", "cow", "sheep", "chicken", "pig"] as const
type Kind = (typeof KINDS)[number]

const WORN: Record<(typeof SLOTS)[number], string> = {
  "weapon.mainhand": "iron_sword",
  "weapon.offhand": "shield",
  "armor.head": "iron_helmet",
  "armor.chest": "diamond_chestplate",
  "armor.legs": "golden_leggings",
  "armor.feet": "leather_boots",
  "armor.body": "wolf_armor",
  "saddle": "saddle",
}

const ALL =
  'equipment:{mainhand:{id:"iron_sword",components:{"minecraft:enchantments":{"minecraft:sharpness":2},"minecraft:damage":5}},offhand:{id:"stone",count:5},' +
  'head:{id:"iron_helmet",components:{"minecraft:custom_name":"Pot"}},chest:{id:"diamond_chestplate"},legs:{id:"golden_leggings"},' +
  'feet:{id:"leather_boots"},body:{id:"iron_horse_armor"},saddle:{id:"saddle"}},' +
  "drop_chances:{mainhand:0.0f,offhand:1.0f,head:2.0f,chest:0.085f,legs:0.5f,saddle:2.0f}"

const ATTRIBUTES = ["armor", "armor_toughness", "attack_damage"]

const attributes = (context: Context, kind: Kind) =>
  answers(context, ATTRIBUTES.map((name) => `attribute ${one(kind)} ${name} get`))

async function meet(context: Context, kind: Kind, more = ""): Promise<string> {
  await context.scene.floor("stone", { size: 9 })
  await night(context)
  const mob = await context.scene.spawn(kind, "2.5 1 0.5", `{NoAI:1b,Rotation:[90f,0f]${more && `,${more}`}}`)
  await context.step(1)
  return mob
}

for (const kind of KINDS) {
  test(`entity: a ${kind} is summoned wearing something everywhere`, async (context) => {
    const { player, step, check } = context
    const mob = await meet(context, kind, ALL)
    await step(1)
    check("its data", await data(context, kind))
    check("its attributes", await attributes(context, kind))
    check("seen", learned(player, mob))
  })

  test(`entity: /item fills each place of a ${kind}`, async (context) => {
    const { player, step, check } = context
    const mob = await meet(context, kind)
    const answered: string[] = []
    for (const slot of SLOTS) {
      answered.push(...(await answers(context, [`item replace entity ${one(kind)} ${slot} with ${WORN[slot]}`])))
    }
    await step(1)
    check("answers", answered)
    check("its data", await data(context, kind))
    check("its attributes", await attributes(context, kind))
    check("seen", learned(player, mob))
    check("sounds", sounds(player).map(({ sound }) => sound))
  })
}

test("entity: /data merge changes what a zombie wears", async (context) => {
  const { player, step, check } = context
  const mob = await meet(context, "zombie", 'equipment:{head:{id:"iron_helmet"},mainhand:{id:"iron_sword"}}')
  const merge = (nbt: string) => answers(context, [`data merge entity ${one("zombie")} ${nbt}`])
  const steps: [string, string][] = [
    ["a damaged helmet", '{equipment:{head:{id:"iron_helmet",components:{"minecraft:damage":7}},mainhand:{id:"iron_sword"}}}'],
    ["only boots", '{equipment:{feet:{id:"iron_boots"}}}'],
    ["nothing", "{equipment:{}}"],
    ["chances", "{drop_chances:{head:1.5f,feet:0.0f}}"],
    ["a chance below nothing", "{drop_chances:{head:-1.0f}}"],
    ["an unknown place", '{equipment:{tail:{id:"stone"}}}'],
    ["air", '{equipment:{head:{id:"air"}}}'],
    ["too many", '{equipment:{head:{id:"iron_helmet",count:3},mainhand:{id:"stone",count:99}}}'],
  ]
  for (const [name, nbt] of steps) {
    const answer = await merge(nbt)
    await step(1)
    check(name, [...answer, ...(await data(context, "zombie"))])
  }
  check("seen", learned(player, mob))
})

test("entity: a client that comes later sees what a zombie wears", async (context) => {
  const { player, step, check } = context
  await meet(context, "zombie", 'equipment:{head:{id:"iron_helmet",components:{"minecraft:damage":3}},offhand:{id:"stone",count:5},feet:{id:"iron_boots"}}')
  await player.leave()
  await step(1)
  await player.join()
  await step(2)
  check("worn", player.entities("zombie").map(({ equipment }) => equipment))
})

test("entity: a saddle on a pig, by hand and off with shears", async (context) => {
  const { player, step, check } = context
  const pig = await meet(context, "pig")
  const baby = await context.scene.spawn("pig", "2.5 1 2.5", "{NoAI:1b,Age:-24000}")
  await player.command("gamemode survival")
  await player.moveTo("0.5 1 0.5")
  await player.give("saddle", 1, { slot: "hotbar.0" })
  await step(1)
  await player.interact(baby)
  await step(1)
  check("on the baby", player.inventory)
  await player.interact(pig)
  await step(2)
  check("on the pig", [player.inventory, ...(await data(context, "pig", ["equipment", "drop_chances", "PersistenceRequired"]))])
  await player.give("shears", 1, { slot: "hotbar.1" })
  await player.select(1)
  await step(1)
  await player.interact(pig)
  await step(3)
  check("shorn", [player.inventory, ...(await data(context, "pig", ["equipment", "drop_chances"]))])
  check("lying", player.entities("item").map(({ equipment }) => equipment.item))
  check("seen", learned(player, pig))
  check("sounds", sounds(player).map(({ sound }) => sound))
})

test("entity: shears on a zombie, and a hand with armor", async (context) => {
  const { player, step, check } = context
  const zombie = await meet(context, "zombie", 'equipment:{head:{id:"iron_helmet"},saddle:{id:"saddle"}}')
  await player.command("gamemode survival")
  await player.moveTo("0.5 1 0.5")
  await player.give("iron_chestplate", 1, { slot: "hotbar.0" })
  await step(1)
  await player.interact(zombie)
  await step(1)
  check("after the chestplate", [player.inventory, ...(await data(context, "zombie"))])
  await player.give("shears", 1, { slot: "hotbar.1" })
  await player.select(1)
  await step(1)
  await player.interact(zombie)
  await step(2)
  check("after the shears", [player.inventory, ...(await data(context, "zombie"))])
})

const DISPENSED: [Kind, string, string][] = [
  ["pig", "saddle", "{NoAI:1b}"],
  ["cow", "saddle", "{NoAI:1b}"],
  ["zombie", "iron_helmet", "{NoAI:1b}"],
  ["zombie", "iron_helmet", "{NoAI:1b,CanPickUpLoot:1b}"],
  ["zombie", "iron_sword", "{NoAI:1b,CanPickUpLoot:1b}"],
]

for (const [index, [kind, item, nbt]] of DISPENSED.entries()) {
  const can = nbt.includes("CanPickUpLoot") ? "can" : "cannot"
  test(`entity: a dispenser gives ${item.replaceAll("_", " ")} to a ${kind} that ${can} loot`, async (context) => {
    const { player, scene, step, check } = context
    await scene.floor("stone", { size: 9 })
    await scene.place({ "0 1 2": "dispenser[facing=east]" })
    await night(context)
    await player.command(`data merge block ${at(0, 1, 2)} {Items:[{Slot:0b,id:"${item}",count:1}]}`)
    const mob = await scene.spawn(kind, "1.5 1 2.5", nbt)
    await step(2)
    await player.command(`setblock ${at(0, 2, 2)} redstone_block`)
    await step(8)
    check(`${index}: its data`, await data(context, kind, ["equipment", "drop_chances", "PersistenceRequired"]))
    check("in the dispenser", await answers(context, [`data get block ${at(0, 1, 2)} Items`]))
    check("lying", player.entities("item").map(({ equipment }) => equipment.item))
    check("seen", learned(player, mob))
    if (kind !== "pig") return
    await player.command("gamerule mob_drops true")
    await player.command(`kill ${one(kind)}`)
    await step(3)
    check("left by the dead pig", player.entities("item").map(({ equipment }) => equipment.item).sort())
  })
}
