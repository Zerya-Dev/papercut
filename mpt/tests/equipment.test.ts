import { test, type Context, type Player } from "mpt"

/** What `/item` puts into its slots. */
type Items = Record<string, readonly [item: string, count?: number]>

async function fill(player: Player, items: Items): Promise<void> {
  for (const [slot, [item, count = 1]] of Object.entries(items)) await player.command(`item replace entity @s ${slot} with ${item} ${count}`)
}

const PIECES = { feet: "boots", legs: "leggings", chest: "chestplate", head: "helmet" }

const suit = (material: string, components = ""): Items => Object.fromEntries(Object.entries(PIECES).map(([slot, piece]) => [`armor.${slot}`, [`${material}_${piece}${components}`]]))

/** Standing in survival mode on a floor, with nothing that heals. */
async function mortal({ scene, player, step }: Context, items: Items = {}): Promise<void> {
  await scene.floor("stone", { size: 17 })
  await player.command("gamemode survival")
  await player.command("gamerule natural_health_regeneration false")
  await player.command("difficulty normal")
  await player.moveTo("0.5 1 0.5", { ground: true })
  await fill(player, items)
  await step(2)
}

/** What a hit takes from a healthy player. */
async function hit({ player, step }: Context, damage: string): Promise<number> {
  await player.command("effect give @s instant_health 1 10")
  await step(21)
  const health = player.health
  await player.command(`damage @s ${damage}`)
  await step(2)
  return Number((health - player.health).toFixed(4))
}

const SUITS: Record<string, Items> = {
  "nothing": {},
  "leather": suit("leather"),
  "iron": suit("iron"),
  "diamond": suit("diamond"),
  "netherite": suit("netherite"),
  "iron, protection 4": suit("iron", "[enchantments={protection:4}]"),
  "iron, protection 4 on the chest": { ...suit("iron"), "armor.chest": ["iron_chestplate[enchantments={protection:4}]"] },
  "boots with feather falling 4": { "armor.feet": ["iron_boots[enchantments={feather_falling:4}]"] },
  "fire protection 4": { "armor.chest": ["iron_chestplate[enchantments={fire_protection:4}]"] },
}

for (const [name, items] of Object.entries(SUITS)) {
  test(`armor: what a hit does (${name})`, async (context) => {
    await mortal(context, items)
    const taken: Record<string, number> = {}
    for (const damage of ["1 player_attack", "5 player_attack", "10 player_attack", "18 player_attack", "10 in_fire", "10 fall", "10 magic", "10 sonic_boom", "10 starve", "10 falling_anvil"]) {
      taken[damage] = await hit(context, damage)
    }
    context.check("health", taken)
    context.check("the pieces", context.player.inventory)
  })
}

test("armor: resistance and absorption", async (context) => {
  const { player, check } = context
  await mortal(context, suit("iron"))
  await player.command("effect give @s resistance infinite 1")
  check("resistance 2", [await hit(context, "10 player_attack"), await hit(context, "10 magic"), await hit(context, "10 starve")])
  await player.command("effect clear @s resistance")
  await player.command("effect give @s absorption infinite 0")
  check("absorption", [await hit(context, "10 player_attack"), await hit(context, "10 player_attack")])
})

test("armor: wear", async (context) => {
  const { player, step, check } = context
  await mortal(context)
  const after: Record<string, unknown> = {}
  const wear = async (name: string, items: Items, damage: string): Promise<void> => {
    for (const slot of Object.keys(PIECES)) await player.command(`item replace entity @s armor.${slot} with air`)
    await fill(player, items)
    await step()
    await hit(context, damage)
    after[name] = JSON.stringify(player.inventory)
  }
  await wear("3", suit("iron"), "3 player_attack")
  await wear("8", suit("iron"), "8 player_attack")
  await wear("19", suit("iron"), "19 player_attack")
  await wear("8, magic", suit("iron"), "8 magic")
  await wear("8, an anvil", suit("iron"), "8 falling_anvil")
  await wear("8, fire", { ...suit("netherite"), "armor.chest": ["iron_chestplate"] }, "8 in_fire")
  await wear("8, not worn by hits", { "armor.chest": ["elytra"], "armor.head": ["carved_pumpkin"], "armor.legs": ["iron_leggings[unbreakable={}]"] }, "8 player_attack")
  await wear("8, last one", { "armor.head": ["iron_helmet[damage=164]"], "armor.legs": ["iron_leggings[damage=223]"] }, "8 player_attack")
  check("after each", after)
  await player.command("gamemode creative")
  await fill(player, suit("iron"))
  await step()
  await player.command("damage @s 8 out_of_world")
  await step(2)
  check("creative", player.inventory)
})

test("armor: put on with a click", async (context) => {
  const { player, step, check } = context
  await mortal(context)
  await player.moveTo("0.5 1 0.5", { pitch: -90, ground: true })
  const after: Record<string, string> = {}
  const use = async (name: string, items: Items): Promise<void> => {
    await fill(player, items)
    await step()
    await player.useAhead(4)
    await step()
    after[name] = JSON.stringify(player.inventory)
  }
  await use("a helmet", { "weapon.mainhand": ["iron_helmet"] })
  await use("another one", { "weapon.mainhand": ["golden_helmet"] })
  await use("the same", { "weapon.mainhand": ["golden_helmet"] })
  await use("a pumpkin", { "weapon.mainhand": ["carved_pumpkin"], "armor.head": ["air"] })
  await use("elytra", { "weapon.mainhand": ["elytra"] })
  await use("over a bound one", { "armor.head": ["iron_helmet[enchantments={binding_curse:1}]"], "weapon.mainhand": ["golden_helmet"] })
  await use("two in a stack", { "armor.head": ["iron_helmet"], "weapon.mainhand": ["golden_helmet[max_stack_size=2,!damage,!max_damage]", 2] })
  check("after each", after)
})

test("armor: put on with a click, in creative mode", async (context) => {
  const { player, step, check } = context
  await mortal(context)
  await player.command("gamemode creative")
  await player.moveTo("0.5 1 0.5", { pitch: -90, ground: true })
  const after: Record<string, string> = {}
  for (const [name, items] of Object.entries<Items>({
    "a helmet": { "weapon.mainhand": ["iron_helmet"] },
    "one over another": { "weapon.mainhand": ["golden_helmet"] },
    "two over another": { "weapon.mainhand": ["stick[equippable={slot:head}]", 2] },
    "over a bound one": { "armor.head": ["iron_helmet[enchantments={binding_curse:1}]"], "weapon.mainhand": ["golden_helmet"] },
    "for a horse": { "weapon.mainhand": ["stick[equippable={slot:body}]"] },
  })) {
    await player.command("clear @s hopper")
    await fill(player, items)
    await step()
    await player.useAhead(4)
    await step()
    after[name] = JSON.stringify(player.inventory)
  }
  check("after each", after)
})

const FOR_WHOM = {
  "cows": "stick[equippable={slot:head,allowed_entities:cow}]",
  "cows and players": "stick[equippable={slot:head,allowed_entities:[cow,player]}]",
  "nobody": "stick[equippable={slot:head,allowed_entities:[]}]",
  "a body": "stick[equippable={slot:body}]",
  "a saddle": "stick[equippable={slot:saddle}]",
  "a hand": "stick[equippable={slot:mainhand}]",
  "the other hand": "stick[equippable={slot:offhand}]",
  "a horse": "iron_horse_armor[max_stack_size=2]",
}

test("armor: who can wear it", async (context) => {
  const { player, step, check } = context
  await mortal(context)
  await player.moveTo("0.5 1 0.5", { pitch: -90, ground: true })
  const after: Record<string, string> = {}
  for (const [name, item] of Object.entries(FOR_WHOM)) {
    for (const [way, act] of Object.entries<() => Promise<unknown>>({
      "used": () => player.useAhead(4),
      "used from the other hand": () => player.useOffhand(),
      "/item": () => player.command(`item replace entity @s armor.head with ${item}`),
    })) {
      await player.command("clear @s")
      await fill(player, { [way === "used from the other hand" ? "weapon.offhand" : "weapon.mainhand"]: [item, 2] })
      await step()
      await act()
      await step()
      after[`${name}, ${way}`] = JSON.stringify(player.inventory)
    }
  }
  check("after each", after)
})

test("damage: difficulty", async (context) => {
  const { player, check } = context
  await mortal(context)
  const taken: Record<string, number> = {}
  for (const difficulty of ["peaceful", "easy", "normal", "hard"]) {
    await player.command(`difficulty ${difficulty}`)
    for (const damage of ["1 explosion", "10 explosion", "9 sonic_boom", "10 player_attack", "10 mob_attack"]) taken[`${difficulty}, ${damage}`] = await hit(context, damage)
  }
  check("health", taken)
})

test("damage: parts of numbers", async (context) => {
  const { player, step, check } = context
  await mortal(context)
  const taken: Record<string, number> = {}
  const each = async (name: string, commands: readonly string[], damage: string): Promise<void> => {
    for (const command of commands) await player.command(command)
    await step(2)
    taken[name] = await hit(context, damage)
  }
  await each("0.9 points of armor", ["attribute @s armor base set 0.9"], "13.1 mob_attack")
  await each("19.99 points of armor", ["attribute @s armor base set 19.99", "attribute @s armor_toughness base set 3.7"], "17.3 mob_attack")
  await each("resistance", ["attribute @s armor base set 0", "effect give @s resistance infinite 0"], "17.77 mob_attack")
  check("health", taken)
})

test("damage: a second blow", async (context) => {
  const { player, step, check } = context
  const left: Record<string, number> = {}
  await mortal(context, suit("iron"))
  for (const second of ["9 generic_kill", "9 mob_attack", "7 mob_attack", "7 out_of_world"]) {
    await hit(context, "8 mob_attack")
    await player.command(`damage @s ${second}`)
    await step(2)
    left[second] = Number(player.health.toFixed(4))
  }
  check("health", left)
})

test("effects: what is left of yellow hearts", async (context) => {
  const { player, step, check } = context
  await mortal(context)
  const after: Record<string, unknown> = {}
  for (const [first, second] of [["0.1", "12"], ["0.1", "12.2"], ["1", "12"]] as const) {
    await player.command("effect give @s absorption infinite 0")
    const taken = [await hit(context, `${first} mob_attack`), await hit(context, `${second} mob_attack`)]
    await step(2)
    const from = player.messages().length
    await player.command("effect clear @s absorption")
    await step()
    after[`${first}, ${second}`] = [...taken, ...player.messages().slice(from)]
  }
  check("health and the end of the effect", after)
})

test("effects: high levels of instant health", async (context) => {
  const { player, step, check } = context
  await mortal(context)
  const healed: Record<string, number> = {}
  for (const amplifier of [0, 1, 28, 29, 30, 31, 32, 33, 61, 63, 64, 255]) {
    await hit(context, "19 mob_attack")
    const before = player.health
    await player.command(`effect give @s instant_health 1 ${amplifier}`)
    await step(3)
    healed[amplifier] = player.health - before
  }
  check("health", healed)
})

const TARGET = "{NoAI:1b,Silent:1b,attributes:[{id:max_health,base:500d},{id:armor,base:0d},{id:knockback_resistance,base:1d}],Health:500f}"

/** What a strike takes from a cow that cannot move. */
async function strike({ player, server, step }: Context): Promise<number> {
  const health = async (): Promise<number> => (await server.entities("cow"))[0]!.health!
  const before = await health()
  await player.attack("cow")
  await step(2)
  return Number((before - await health()).toFixed(3))
}

test("weapon: what a strike does", async (context) => {
  const { player, scene, step, check } = context
  await mortal(context)
  await scene.spawn("cow", "2.5 1 0.5", TARGET)
  await player.moveTo("0.5 1 0.5", { yaw: -90, ground: true })
  const taken: Record<string, string> = {}
  for (const weapon of [
    "air", "stick", "wooden_sword", "iron_sword", "iron_axe", "iron_pickaxe", "iron_hoe", "netherite_axe", "iron_sword[enchantments={sharpness:1}]", "iron_sword[enchantments={sharpness:5}]",
    "iron_sword[enchantments={smite:5}]", "iron_sword[damage=249]", "iron_axe[damage=248]", "iron_axe[unbreakable={}]", "bow", "shears",
  ]) {
    await fill(player, { "weapon.mainhand": [weapon] })
    await step(45)
    taken[weapon] = `${await strike(context)}, ${player.inventory["hotbar.0"] ?? "nothing"}`
  }
  check("health taken and weapon", taken)
})

test("weapon: its kind of damage, and armor", { players: ["Alice", "Bob"] }, async (context) => {
  const { players: { Alice, Bob }, server, scene, step, check } = context
  await scene.floor("stone", { size: 17 })
  await Alice.command("gamemode survival @s")
  await Alice.command("difficulty normal")
  await Bob.moveTo("0.5 1 3.5", { ground: true })
  await Alice.moveTo("0.5 1 0.5", { yaw: -90, ground: true })
  await scene.spawn("cow", "2.5 1 0.5", TARGET.replace("armor,base:0d", "armor,base:18d"))
  const health = async (): Promise<number> => (await server.entities("cow"))[0]!.health!
  const taken: Record<string, unknown> = {}
  for (const weapon of [
    "iron_axe", "iron_axe[damage_type=magic]", "iron_axe[damage_type=generic_kill]", "iron_axe[damage_type=cactus]", "mace", "mace[enchantments={breach:4}]", "mace[enchantments={breach:1}]", "stick[enchantments={breach:20}]",
    "stick[attribute_modifiers=[{type:attack_damage,id:\"a:b\",amount:-1,operation:add_value}]]", "stick[enchantments={sharpness:1,knockback:2},attribute_modifiers=[{type:attack_damage,id:\"a:b\",amount:-1,operation:add_value}]]",
    "stick[enchantments={knockback:2},attribute_modifiers=[{type:attack_damage,id:\"a:b\",amount:-1,operation:add_value}]]",
  ]) {
    await Alice.command(`item replace entity @s weapon.mainhand with ${weapon}`)
    await step(45)
    const from = Bob.saw("sound").length
    const before = await health()
    await Alice.attack("cow")
    await step(2)
    taken[weapon] = [Number((before - await health()).toFixed(3)), ...Bob.saw("sound").slice(from).map(({ sound }) => sound)]
  }
  check("health taken, and what Bob hears", taken)
})

test("weapon: too early", async (context) => {
  const { player, step, check, scene } = context
  await mortal(context)
  await scene.spawn("cow", "2.5 1 0.5", TARGET)
  await player.moveTo("0.5 1 0.5", { yaw: -90, ground: true })
  const taken: string[] = []
  for (const wait of [30, 21, 11, 5]) {
    await player.command("item replace entity @s weapon.mainhand with air")
    await step(30)
    await player.command("item replace entity @s weapon.mainhand with iron_sword[enchantments={sharpness:3}]")
    await step(wait)
    taken.push(`${wait}: ${await strike(context)}`)
  }
  check("health taken by ticks since the sword came into the hand", taken)
})

const dropped = (player: Player): string[] => player.entities("item").map(({ equipment }) => equipment.item!).sort()

test("curses: death", async (context) => {
  const { player, step, check } = context
  await mortal(context, {
    "hotbar.0": ["iron_sword[enchantments={vanishing_curse:1}]"], "hotbar.1": ["iron_sword[enchantments={binding_curse:1}]"], "armor.head": ["iron_helmet[enchantments={binding_curse:1,vanishing_curse:1}]"],
    "armor.feet": ["iron_boots[enchantments={binding_curse:1}]"],
  })
  await player.command("kill @s")
  await step(2)
  check("dropped", dropped(player))
  await player.respawn()
  await step()
  check("kept", player.inventory)
  await player.command("kill @e[type=item]")
})

const ATTRIBUTES: readonly [items: Items, attribute: string][] = [
  [{ "weapon.mainhand": ["iron_pickaxe[enchantments={efficiency:5}]"] }, "mining_efficiency"], [{ "weapon.mainhand": ["iron_pickaxe[enchantments={efficiency:1}]"] }, "mining_efficiency"],
  [{ "weapon.offhand": ["iron_pickaxe[enchantments={efficiency:5}]"] }, "mining_efficiency"], [{ "armor.head": ["iron_helmet[enchantments={aqua_affinity:1}]"] }, "submerged_mining_speed"],
  [{ "armor.head": ["iron_helmet[enchantments={respiration:3}]"] }, "oxygen_bonus"], [{ "armor.feet": ["iron_boots[enchantments={depth_strider:3}]"] }, "water_movement_efficiency"],
  [{ "armor.legs": ["iron_leggings[enchantments={swift_sneak:3}]"] }, "sneaking_speed"], [{ "weapon.mainhand": ["iron_sword[enchantments={sweeping_edge:3}]"] }, "sweeping_damage_ratio"],
  [{ "armor.chest": ["iron_chestplate[enchantments={fire_protection:4}]"] }, "burning_time"], [{ "armor.chest": ["iron_chestplate[enchantments={blast_protection:4}]"] }, "explosion_knockback_resistance"],
  [suit("netherite"), "armor_toughness"], [suit("netherite"), "knockback_resistance"], [{ "weapon.mainhand": ["iron_helmet"] }, "armor"], [{ "weapon.mainhand": ["iron_sword"] }, "attack_speed"],
]

test("enchantments: what they change in attributes", async (context) => {
  const { player, step, check } = context
  await mortal(context)
  const values: string[] = []
  for (const [items, attribute] of ATTRIBUTES) {
    await player.command("clear @s")
    await fill(player, items)
    await step()
    const seen = player.messages().length
    await player.command(`attribute @s ${attribute} get`)
    await step()
    values.push(`${Object.values(items)[0]![0]}: ${player.messages().slice(seen).join()}`)
  }
  check("values", values)
})

for (const [name, weapon] of [["nothing", "iron_sword"], ["knockback 2", "iron_sword[enchantments={knockback:2}]"]] as const) {
  test(`weapon: throws back what it hits (${name})`, async (context) => {
    const { scene, player, server, step, check } = context
    await mortal(context, { "weapon.mainhand": [weapon] })
    const cow = await scene.spawn("cow", "2.5 1 0.5", "{Health:40f,attributes:[{id:max_health,base:40d},{id:movement_speed,base:0d}]}")
    await player.moveTo("0.5 1 0.5", { yaw: -90, ground: true })
    await step(20)
    await player.attack(cow)
    await step(25)
    check("the cow", (await server.entities("cow")).map(({ health, pos }) => [health, pos]))
  })
}

test("drops: a block broken with Fortune", async (context) => {
  const { player, step, check } = context
  await mortal(context, { "weapon.mainhand": ["iron_shovel[enchantments={fortune:3,efficiency:5}]"] })
  await player.command("gamerule block_drops true")
  // With Fortune 3 gravel always gives flint.
  for (let i = 0; i < 6; i++) {
    await player.command("setblock 3 65 1 gravel")
    await step()
    await player.break("2 1 0", "start")
    await step(8)
    await player.break("2 1 0", "stop")
    await step()
  }
  const all = [...dropped(player), ...Object.values(player.inventory)]
  const flint = all.filter((item) => item.startsWith("flint")).reduce((sum, item) => sum + Number(item.split(" ")[1]), 0)
  check("on the ground and in the bag", { flint, gravel: all.filter((item) => item.startsWith("gravel")) })
})

test("drops: cows killed with Looting", async (context) => {
  const { scene, player, step, check } = context
  await mortal(context, { "weapon.mainhand": ["netherite_sword[enchantments={looting:255,sharpness:255}]"] })
  await player.command("gamerule mob_drops true")
  await player.moveTo("0.5 1 0.5", { yaw: -90, ground: true })
  let sum = 0
  for (let i = 0; i < 4; i++) {
    const cow = await scene.spawn("cow", "2.5 1 0.5", "{NoAI:1b}")
    await step(15)
    await player.attack(cow)
    await step(22)
    for (const item of dropped(player)) sum += Number(item.split(" ")[1])
    await player.command("kill @e[type=item]")
  }
  check("more than four cows have", sum > 20)
})

test("armor: what everybody hears and sees", { players: ["Alice", "Bob"] }, async (context) => {
  const { scene, players: { Alice, Bob }, step, check } = context
  await scene.floor("stone", { size: 17 })
  await Bob.moveTo("3.5 1 3.5", { ground: true })
  await Alice.command("gamemode survival @s")
  await Alice.moveTo("0.5 1 0.5", { pitch: -90, ground: true })
  await step(5)
  const from = Alice.saw("sound").length
  const others = Bob.saw("sound").length
  for (const helmet of ["iron_helmet[damage=164]", "golden_helmet", "stick[equippable={slot:head,equip_sound:\"entity.cow.ambient\"}]"]) {
    await Alice.command(`item replace entity @s weapon.mainhand with ${helmet}`)
    await step()
    await Alice.useAhead(4)
    await step(2)
    await Alice.command("item replace entity @s armor.head with air")
    await step(2)
  }
  for (const [slot, item] of [
    ["armor.head", "iron_helmet"], ["armor.head", "iron_helmet[damage=5]"], ["armor.head", "iron_helmet[custom_name=x]"], ["armor.head", "iron_boots"], ["armor.head", "stick"], ["weapon.offhand", "shield"], ["weapon.offhand", "iron_helmet"],
    ["weapon.mainhand", "stick[equippable={slot:mainhand}]"], ["armor.chest", "stick[equippable={slot:chest,equip_sound:{sound_id:\"a:b\"}}]"], ["armor.chest", "stick[equippable={slot:chest,equip_sound:{sound_id:\"a:b\",range:3}}]"],
  ] as const) {
    await Alice.command(`item replace entity @s ${slot} with ${item}`)
    await step(2)
  }
  await Alice.command("item replace entity @s armor.head with iron_helmet[damage=164]")
  await step(2)
  await Alice.command("damage @s 4 cactus")
  await step(2)
  check("Alice hears", Alice.saw("sound").slice(from).map(({ sound }) => sound))
  check("Bob hears", Bob.saw("sound").slice(others).map(({ sound }) => sound))
  check("Bob sees", Bob.saw("entity").filter(({ entity, change }) => entity === "Alice" && change === "equip"))
  check("the helmet", Alice.inventory["armor.head"] ?? "nothing")
})
