import { test, type Context } from "mpt"
import { COMPONENTS } from "./data/components.ts"

const players = ["Alice", "Bob"] as const

/** What the player reads after each command. Every command has a tick of its own. */
async function answers({ player, step }: Context, commands: readonly string[]): Promise<Record<string, string>> {
  const read: Record<string, string> = {}
  for (const command of commands) {
    const before = player.messageKeys().length
    await player.command(command, { mayBeUnknown: true })
    await step()
    read[command] = player.messageKeys().slice(before).join(" | ") || "nothing"
  }
  return read
}

for (const [group, components] of Object.entries(COMPONENTS)) {
  test(`item: components reach the client (${group})`, async ({ player, step, check }) => {
    const seen: Record<string, string | undefined> = {}
    for (const text of components) {
      await player.command(`item replace entity @s hotbar.0 with stick[${text}]`)
      await step()
      seen[text] = player.inventory["hotbar.0"]
    }
    check("in the hand", seen)
  })
}

test("item: components that belong to the item are not sent", async ({ player, step, check }) => {
  const seen: Record<string, string | undefined> = {}
  for (const item of ["stone[rarity=common,repair_cost=0,lore=[]]", "stone[!damage]", "stone[!rarity]", "diamond_sword[damage=0]", "diamond_sword[!damage]", "diamond_sword[max_damage=1561,!enchantments]"]) {
    await player.command(`item replace entity @s hotbar.0 with ${item}`)
    await step()
    seen[item] = player.inventory["hotbar.0"]
  }
  check("in the hand", seen)
})

test("command: ways to write an item", async (context) => {
  const items = ["stone[]", "stone[ ]", "stone[ damage = 3 , max_damage = 9 , max_stack_size = 1 ]", "minecraft:stone[minecraft:rarity=epic]", "stone[!rarity]", "stone[ !rarity , !lore ]", "stone[! rarity]", "stone[!damage]", "stone[rarity=common]", "stone[repair_cost=0,max_stack_size=64]", "stone[rarity=epic,]", "stone[rarity=epic, ]", "diamond_sword[damage=0]", "diamond_sword[!damage]", "diamond_sword[!max_damage]", "stone[custom_name='\"a\"']", "stone[repair_cost=5b]", "stone[repair_cost=5.0]", "stone[repair_cost=1e0]", "stone[enchantment_glint_override=1b]", "stone[max_stack_size=99] 99"]
  context.check("answers", await answers(context, items.map((item) => `give @s ${item}`)))
  context.check("the bag", context.player.inventory)
})

const WRONG = ["", " ", "nothing", "Stone", "a:b", "#planks", "*", "air", "stone[", "stone[x", "stone[x]", "stone[x=1]", "stone[rarity", "stone[rarity]", "stone[rarity=", "stone[rarity=]", "stone[rarity=wrong]", "stone[rarity=epic", "stone[rarity=epic,", "stone[rarity=epic;", "stone[rarity=epic,rarity=epic]", "stone[!rarity,rarity=epic]", "stone[!", "stone[!]", "stone[!x]", "stone[!rarity=epic]", "stone[,]", "stone[rarity=epic,,]", "stone[rarity=epic]x", "stone[creative_slot_lock={}]", "stone[!creative_slot_lock]", "stone[max_stack_size=0]", "stone[max_stack_size=100]", "stone[max_damage=5]", "diamond_sword[max_stack_size=2]", "diamond_sword[damage=1561]", "diamond_sword[damage=1560]", "diamond_sword[damage=-1]", "stone[damage=5]", "stone[enchantments={nothing:1}]", "stone[enchantments={sharpness:0}]", "stone[enchantments={sharpness:255}]", "stone[enchantments={sharpness:256}]", "stone[lore={}]", "stone[unbreakable=1]", "stone[container=[{slot:0,item:{id:diamond,count:65}}]]", "stone[container=[{slot:256,item:stone}]]", "stone[container=[{slot:0,item:air}]]", "stone[container=[{slot:0,item:{id:diamond_sword,components:{x:1}}}]]", "bundle[bundle_contents=[{id:diamond,count:64},{id:diamond,count:1}]]", "stone[can_break=[]]", "stone 0", "stone -1", "stone 6400", "stone 6401", "diamond_sword 101", "stone 1 1", "stone[max_stack_size=1] 101"]
for (const [part, from] of [["first half", 0], ["second half", 30]] as const) {
  test(`command: what is wrong in an item (${part})`, async (context) => {
    const texts = WRONG.filter((text) => text.trim()).slice(from, from + 30)
    context.check("answers", await answers(context, texts.map((text) => `give @s ${text}`)))
  })
}

/** 10+7+3+2 diamonds, 5 with a name, 64 stone, a helmet with damage 4 and a sword with sharpness 2. */
async function fill({ player, step }: Context): Promise<void> {
  for (const [slot, item, count] of [
    ["hotbar.0", "diamond", 10], ["hotbar.3", "diamond[custom_name=Gem]", 5], ["inventory.4", "stone", 64], ["armor.head", "diamond_helmet[damage=4]", 1],
    ["weapon.offhand", "diamond", 7], ["player.cursor", "diamond", 3], ["player.crafting.1", "diamond", 2], ["inventory.8", "diamond_sword[enchantments={sharpness:2}]", 1],
  ] as const) await player.command(`item replace entity @s ${slot} with ${item} ${count}`)
  await step(2)
}

const FILTERS = ["*", "*[]", "*[ ]", "diamond", "minecraft:diamond", "#swords", "#minecraft:swords", "#nothing", "nothing", "", "[", "*[", "diamond[", "diamond[x]", "diamond[x=1]", "diamond[x~1]", "diamond[custom_name]", "diamond[!custom_name]", "diamond[ ! custom_name ]", "diamond[custom_name=Gem]", "diamond[custom_name=\"Gem\"]", "diamond[custom_name={text:Gem}]", "diamond[custom_name=Other]", "*[damage]", "*[damage=4]", "*[damage=4|damage=0]", "*[damage~{damage:4}]", "*[damage~{damage:{min:1}}]", "*[damage~{durability:{max:400}}]", "*[count=7]", "*[count~{min:5,max:7}]", "*[count={min:5,max:7}]", "*[count]", "*[count~]", "*[!count=7]", "*[enchantments]", "*[!enchantments]", "*[enchantments={sharpness:2}]", "*[enchantments~[{enchantments:sharpness}]]", "*[enchantments~[{enchantments:sharpness,levels:{min:3}}]]", "*[enchantments~[{levels:2}]]", "*[enchantments~[]]", "*[max_damage,damage=0]", "*[max_damage|custom_name]", "*[custom_name|max_damage,damage]", "*[custom_name~{}]", "*[custom_name~5]", "*[custom_name,]", "*[custom_name|]", "*[creative_slot_lock]", "*[rarity=common]", "*[rarity=wrong]", "*[max_stack_size=64]", "*[lore=[]]", "*[attribute_modifiers~{modifiers:{contains:[{attribute:attack_damage}]}}]", "*[repair_cost=0b]", "stone[]x"]
for (const [part, from] of [["first half", 0], ["second half", 29]] as const) {
  test(`command: what an item filter finds (${part})`, async (context) => {
    await fill(context)
    context.check("answers", await answers(context, FILTERS.slice(from, from + 29).map((filter) => `clear @s ${filter} 0`)))
  })
}

test("command: clear takes from slots in order", async (context) => {
  await fill(context)
  const { check, player } = context
  check("answers", await answers(context, ["clear @s diamond 12"]))
  check("without 12 diamonds", player.inventory)
  check("the rest", await answers(context, ["clear @s diamond_helmet", "clear @s diamond_helmet[damage=4]", "clear", "clear @s", "clear @a", "clear @a * 0", "clear @s diamond -1"]))
  check("empty", player.inventory)
})

test("command: item replace, fill and override a chest", async (context) => {
  const { check, player, scene } = context
  await scene.place({ "1 0 0": "chest[facing=west]", "3 0 0": "barrel", "5 0 0": "furnace" })
  check("answers", await answers(context, [
    "item replace block 2 64 1 container.0 with diamond 5", "item fill block 2 64 1 container.* with stick 2", "item replace block 2 64 1 container.27 with diamond", "item replace block 2 64 1 hotbar.3 with diamond", "item replace block 2 64 1 inventory.3 with diamond", "item replace block 3 64 1 container.0 with diamond", "item replace block 6 64 1 container.2 with diamond_sword",
    "item override block 4 64 1 container.* from block 2 64 1 container.*", "item replace block 4 64 1 container.* from block 2 64 1 container.3", "item replace entity @s hotbar.0 from block 6 64 1 container.2", "item replace entity @s hotbar.0 from block 6 64 1 container.27",
  ]))
  check("the hand", player.inventory)
  check("the barrel", await player.open("3 0 0"))
})

test("command: give fills stacks and drops the rest", async (context) => {
  const { check, player, scene } = context
  await scene.floor("stone", { size: 9 })
  await player.command("gamemode survival")
  await context.step()
  check("answers", await answers(context, ["give @s diamond 130", "give @s diamond_sword 2", "give @s diamond_sword[enchantments={sharpness:1}]", "give @s diamond[custom_name=Gem] 2", "give @s potion[potion_contents=swiftness]", "give @a stick 2", "give @e stick", "give Nobody stick", "give @s stone 6400"]))
  check("the bag", player.inventory)
  check("on the ground", new Set(player.entities("item").map(({ equipment }) => equipment.item)).size)
})

test("command: item replace, fill, override and modify a player", async (context) => {
  const { check, player } = context
  const seen: Record<string, unknown> = {}
  for (const command of [
    "replace entity @s hotbar.0 with stone", "replace entity @s hotbar.1 with stone 64", "replace entity @s hotbar.1 with stone 65", "replace entity @s hotbar.1 with stone 100", "replace entity @s hotbar.1 with air", "replace entity @s hotbar.9 with stone", "replace entity @s 5 with stone",
    "replace entity @s hotbar.* with diamond 2", "fill entity @s hotbar.* with diamond 2", "override entity @s hotbar.* with stick 3", "fill entity @s armor.* with stick", "replace entity @s armor.head with stick 5", "replace entity @s weapon.* with diamond 2", "replace entity @s saddle with stick", "replace entity @s armor.body with stick",
    "replace entity @s contents with apple", "replace entity @s container.40 with apple", "replace entity @s container.35 with apple", "replace entity @s enderchest.3 with apple", "replace entity @s player.cursor with apple 3", "replace entity @s player.crafting.2 with stick",
    "modify entity @s hotbar.0 {type:set_count,count:5}", "modify entity @s hotbar.0 {type:set_count,count:500}", "modify entity @s hotbar.* {type:set_name,name:X}", "modify entity @s hotbar.0 nothing", "modify entity @s inventory.20 {type:set_count,count:5}",
  ]) seen[command] = [(await answers(context, [`item ${command}`]))[`item ${command}`], player.inventory]
  check("answers and the bag", seen)
})

test("item: which ones become one on the ground", async ({ scene, player, step, check }) => {
  await scene.floor("stone", { size: 17 })
  const same = async (x: number, first: string, second: string) => {
    await scene.spawn("item", `${x}.5 1 -5.5`, `{PickupDelay:1000s,Item:${first}}`, { seed: "1" })
    await scene.spawn("item", `${x}.5 1 -5.2`, `{PickupDelay:1000s,Item:${second}}`, { seed: "2" })
  }
  const diamond = (count: number, components: string) => `{id:diamond,count:${count},components:{${components}}}`
  await same(-8, diamond(3, ""), diamond(4, "repair_cost:0"))
  await same(-5, diamond(3, "custom_name:A"), diamond(4, ""))
  await same(-2, diamond(3, "custom_name:A"), diamond(4, "custom_name:{text:A}"))
  await same(1, diamond(60, "max_stack_size:99"), diamond(50, "max_stack_size:99"))
  await same(4, diamond(3, "custom_data:{a:1b,b:2b}"), diamond(4, "custom_data:{b:2b,a:1b}"))
  await step(45)
  check("the items", player.entities("item").map(({ equipment }) => equipment.item).sort())
})

test("item: which ones stack in the bag", async ({ player, step, check }) => {
  for (const [slot, item] of ["diamond[custom_name=A]", "diamond", "diamond[max_stack_size=99]"].entries()) await player.command(`item replace entity @s hotbar.${slot} with ${item} 60`)
  await step()
  for (const item of ["diamond[custom_name=A] 10", "diamond 10", "diamond[max_stack_size=99] 60", "diamond_sword[max_damage=5]", "diamond_sword[max_damage=5]", "diamond[custom_name={text:A}]"]) await player.command(`give @s ${item}`)
  await step(2)
  check("the bag", player.inventory)
})

test("item: others see it with its components", { players }, async ({ scene, players: { Alice, Bob }, step, check }) => {
  await scene.floor("stone", { size: 9 })
  await Bob.moveTo("2.5 1 2.5")
  const seen: Record<string, unknown> = {}
  for (const [slot, item] of [["weapon.mainhand", "diamond_sword[custom_name=A]"], ["armor.head", "diamond_helmet[enchantments={protection:1}]"], ["weapon.mainhand", "diamond_sword[custom_name=A,damage=5]"], ["weapon.offhand", "shield[base_color=red]"], ["weapon.mainhand", "air"]] as const) {
    await Alice.command(`item replace entity Alice ${slot} with ${item}`)
    await step(2)
    seen[`${slot} ${item}`] = { ...Bob.entity("Alice")?.equipment }
  }
  check("what Bob sees", seen)
})

test("item: a client in creative mode sends one with components", { players }, async ({ scene, players: { Alice, Bob }, step, check }) => {
  await scene.floor("stone", { size: 9 })
  await Bob.moveTo("2.5 1 2.5")
  const seen: Record<string, unknown> = {}
  for (const item of ["diamond_sword[damage=3,custom_name=A]", "stick[custom_data={a:1b},lore=[x]]", "stone[!lore]", "bundle[bundle_contents=[{id:diamond,count:3}]]"]) {
    await Alice.hold(item)
    await step(2)
    seen[item] = { ...Bob.entity("Alice")?.equipment }
  }
  check("what Bob sees", seen)
})

for (const [name, item, count] of [
  ["food without a meal", "stick[food={nutrition:5,saturation:6}]", 3],
  ["a meal without food", "stick[consumable={consume_seconds:1}]", 3],
  ["food and a meal", "stick[food={nutrition:5,saturation:6},consumable={consume_seconds:1}]", 3],
  ["a meal and food", "stick[consumable={consume_seconds:1},food={nutrition:5,saturation:6}]", 3],
  ["something is left of many", "bread[use_remainder={id:diamond,count:3,components:{custom_name:A}}]", 3],
  ["something is left of the last", "bread[use_remainder={id:diamond,count:3,components:{custom_name:A}}]", 1],
  ["nothing is left", "mushroom_stew[!use_remainder]", 1],
] as const) {
  test(`item: eats what its components say (${name})`, async ({ scene, player, step, check }) => {
    await scene.floor("stone", { size: 5 })
    await player.command(`item replace entity @s hotbar.0 with ${item} ${count}`)
    await player.command("gamemode survival")
    await player.moveTo("0.5 1 0.5", { yaw: 0, pitch: 0, ground: true })
    await step(1)
    await player.command("damage @s 12 minecraft:generic")
    await step(175)
    await player.command("gamerule natural_health_regeneration false")
    await player.useAhead(4)
    await step(40)
    check("food", player.saw("health").filter(({ tick }) => tick > 1).at(-1))
    check("the bag", player.inventory)
  })
}
