import { type Context, test } from "mpt"
import { data, learned, source } from "./data/equipment.ts"
import { night } from "./data/mobs.ts"

interface Offer {
  item: string
  count?: number
  components?: string
}

const stack = ({ item, count = 1, components }: Offer) => `{id:"${item}",count:${count}${components ? `,components:{${components}}` : ""}}`

async function looter(context: Context, more = "CanPickUpLoot:1b", kind = "zombie"): Promise<string> {
  await context.scene.floor("stone", { size: 11 })
  await night(context)
  return context.scene.spawn(kind, "2.5 1 0.5", `{NoAI:1b${more && `,${more}`}}`, { seed: "1" })
}

const lying = ({ player }: Context) => player.entities("item").map(({ equipment, count }: any) => `${equipment.item}${count ? ` ${count}` : ""}`).sort()

/** Each item is thrown at its feet in turn. What it left lying is taken away before the next. */
async function offer(context: Context, offers: readonly Offer[], kind = "zombie"): Promise<void> {
  const { scene, player, step, check } = context
  for (const [index, given] of offers.entries()) {
    await scene.spawn("item", "2.5 1 0.5", `{Item:${stack(given)},PickupDelay:0}`)
    await step(2)
    check(`${index + 1}. ${given.item}${given.components ? " with components" : ""}`, [
      ...(await data(context, kind, ["equipment", "drop_chances", "PersistenceRequired"])),
      `lying: ${lying(context).join(", ")}`,
    ])
    await player.command("kill @e[type=item]")
    await step(1)
  }
  check("its source", await source(context, kind))
}

const protection = (level: number) => `"minecraft:enchantments":{"minecraft:protection":${level}}`
const damaged = (damage: number) => `"minecraft:damage":${damage}`

test("entity: a zombie without CanPickUpLoot picks up nothing", async (context) => {
  await looter(context, "")
  await offer(context, [{ item: "iron_helmet" }, { item: "iron_sword" }])
})

test("entity: a zombie picks up better and worse armor", async (context) => {
  await looter(context)
  await offer(context, [
    { item: "leather_helmet" },
    { item: "iron_helmet" },
    { item: "leather_helmet" },
    { item: "golden_helmet" },
    { item: "iron_helmet", components: damaged(5) },
    { item: "iron_helmet", components: protection(1) },
    { item: "diamond_helmet" },
    { item: "netherite_helmet" },
    { item: "carved_pumpkin" },
  ])
})

test("entity: a zombie picks up better and worse weapons", async (context) => {
  await looter(context)
  await offer(context, [
    { item: "stick" },
    { item: "wooden_sword" },
    { item: "stone" },
    { item: "stone_sword" },
    { item: "iron_axe" },
    { item: "iron_sword" },
    { item: "stone_shovel" },
    { item: "iron_sword", components: damaged(9) },
    { item: "iron_sword", components: '"minecraft:enchantments":{"minecraft:sharpness":1}' },
    { item: "iron_sword", components: '"minecraft:custom_name":"Bit"' },
    { item: "diamond_sword" },
    { item: "trident" },
    { item: "bow" },
  ])
})

test("entity: a zombie picks up stacks", async (context) => {
  await looter(context)
  await offer(context, [{ item: "iron_helmet", count: 1 }, { item: "stone", count: 40 }, { item: "stone", count: 20 }, { item: "arrow", count: 5 }])
})

test("entity: a zombie picks up one helmet of a stack", async (context) => {
  await looter(context)
  await offer(context, [{ item: "carved_pumpkin", count: 5 }, { item: "shield" }, { item: "elytra" }, { item: "saddle" }, { item: "wolf_armor" }])
})

test("entity: a zombie keeps what cannot be taken off", async (context) => {
  await looter(context, 'CanPickUpLoot:1b,equipment:{head:{id:"leather_helmet",components:{"minecraft:enchantments":{"minecraft:binding_curse":1}}}}')
  await offer(context, [{ item: "diamond_helmet" }])
})

test("entity: a zombie drops what it wore by chance", async (context) => {
  await looter(context, 'CanPickUpLoot:1b,equipment:{head:{id:"leather_helmet"},chest:{id:"leather_chestplate"},legs:{id:"leather_leggings"},feet:{id:"leather_boots"},mainhand:{id:"wooden_sword"}},drop_chances:{head:0.0f,chest:0.5f,legs:1.0f}')
  await offer(context, [{ item: "iron_helmet" }, { item: "iron_chestplate" }, { item: "iron_leggings" }, { item: "iron_boots" }, { item: "iron_sword" }])
})

test("entity: a baby zombie picks things up", async (context) => {
  await looter(context, "CanPickUpLoot:1b,IsBaby:1b")
  await offer(context, [{ item: "glow_ink_sac" }, { item: "ink_sac" }, { item: "egg", count: 3 }, { item: "iron_helmet" }, { item: "iron_sword" }])
})

test("entity: a zombie picks nothing up with mob_griefing off", async (context) => {
  await looter(context)
  await context.player.command("gamerule mob_griefing false")
  await offer(context, [{ item: "iron_helmet" }, { item: "iron_sword" }])
})

test("entity: a zombie waits for the pickup delay", async (context) => {
  const { scene, player, step, check } = context
  const zombie = await looter(context)
  await scene.spawn("item", "2.5 1 0.5", '{Item:{id:"iron_sword",count:1},PickupDelay:8}')
  await step(20)
  check("the item", learned(player, "item"))
  check("the zombie", learned(player, zombie))
})

for (const kind of ["cow", "sheep", "chicken", "pig"]) {
  test(`entity: a ${kind} with CanPickUpLoot picks things up`, async (context) => {
    await looter(context, "CanPickUpLoot:1b", kind)
    await offer(context, [{ item: "iron_helmet" }, { item: "iron_helmet" }, { item: "iron_sword" }, { item: "saddle" }, { item: "carved_pumpkin" }], kind)
  })
}

test("entity: what a zombie picked up is left when it dies", async (context) => {
  const { scene, player, step, check } = context
  await looter(context)
  await player.command("gamerule mob_drops true")
  await player.command("random reset minecraft:entities/zombie 1")
  await scene.spawn("item", "2.5 1 0.5", '{Item:{id:"iron_sword",count:1,components:{"minecraft:damage":20}},PickupDelay:0}')
  await scene.spawn("item", "2.5 1 0.5", '{Item:{id:"iron_helmet",count:1},PickupDelay:0}')
  await step(3)
  check("worn", await data(context, "zombie", ["equipment", "drop_chances", "PersistenceRequired"]))
  await player.command("kill @e[type=zombie]")
  await step(3)
  check("lying", lying(context))
})
