import { test, type Context, type InnerEntity, type Player } from "mpt"

const players = ["Alice", "Bob"] as const

type Step = Context["step"]

/** A client that is honest stops when it thinks that the block is through. */
async function dig(player: Player, step: Step, pos: string, ticks: number): Promise<void> {
  await player.break(pos, "start")
  await step(ticks)
  await player.break(pos, "stop")
}

async function survive(player: Player, step: Step, at = "0.5 1 0.5", ground = true): Promise<void> {
  await player.command("gamemode survival")
  await player.command("gamerule natural_health_regeneration false")
  await player.moveTo(at, { yaw: 0, pitch: 0, ground })
  await step(1)
}

async function fillBag(player: Player): Promise<void> {
  for (let slot = 0; slot < 27; slot++) await player.give("dirt", 64, { slot: `inventory.${slot}` })
  for (let slot = 0; slot < 8; slot++) await player.give("dirt", 64, { slot: `hotbar.${slot}` })
  await player.give("diamond", 60, { slot: "hotbar.8" })
}

/** Tick 1 may bring the health back that an earlier test took. */
const hurts = (player: Player) => player.saw("health").filter(({ tick }) => tick > 1)

const sounds = (player: Player) => player.saw("sound").map(({ tick, sound }) => ({ tick, sound }))

for (const [name, block, tool, ticks] of [
  ["dirt, hand", "dirt", undefined, 15], ["stone, wooden pickaxe", "stone", "wooden_pickaxe", 23], ["stone, too early", "stone", "wooden_pickaxe", 14],
  ["stone, as early as possible", "stone", "wooden_pickaxe", 15], ["stone, far too early", "stone", "wooden_pickaxe", 5],
] as const) {
  test(`player: breaks a block with time (${name})`, { players }, async ({ scene, players: { Alice, Bob }, step, check }) => {
    await scene.floor("stone", { size: 9 })
    await scene.place({ "2 1 0": block })
    await Bob.moveTo("3.5 1 3.5")
    if (tool) await Alice.give(tool, 1, { slot: "hotbar.0" })
    await survive(Alice, step)
    await dig(Alice, step, "2 1 0", ticks)
    await step(30)
    check("cracks and effects for the other player", [Bob.saw("cracks"), Bob.saw("effect")])
    check("effects for the breaking player", Alice.saw("effect"))
    check("the tool", Alice.saw("inventory"))
    check("the block", Alice.block("2 1 0"))
  })
}

for (const [name, ticks] of [["too early", 51], ["as early as possible", 52]] as const) {
  test(`player: breaks a block while floating (${name})`, async ({ scene, player, step, check }) => {
    await scene.place({ "2 3 0": "dirt" })
    await survive(player, step, "0.5 3 0.5", false)
    await dig(player, step, "2 3 0", ticks)
    await step(1)
    check("the block", player.block("2 3 0"))
    check("effects", player.saw("effect"))
  })
}

test("player: gives up a block and starts again", { players }, async ({ scene, players: { Alice, Bob }, step, check }) => {
  await scene.floor("stone", { size: 9 })
  await scene.place({ "2 1 0": "dirt" })
  await Bob.moveTo("3.5 1 3.5")
  await survive(Alice, step)
  await Alice.break("2 1 0", "start")
  await step(5)
  await Alice.break("2 1 0", "give-up")
  await step(2)
  await dig(Alice, step, "2 1 0", 15)
  await step(3)
  check("cracks", Bob.saw("cracks"))
  check("effects", Alice.saw("effect"))
})

const PICKAXE = "wooden_pickaxe"
for (const [name, tool, stop, after] of [
  ["never stops", undefined, undefined, "air"], ["stopped too early", PICKAXE, 5, "air"], ["another block comes", undefined, undefined, "dirt"],
] as const) {
  test(`player: digs a block that disappears (${name})`, { players }, async ({ scene, players: { Alice, Bob }, step, check }) => {
    await scene.floor("stone", { size: 9 })
    await scene.place({ "2 1 0": "stone" })
    await Bob.moveTo("3.5 1 3.5")
    if (tool) await Alice.give(tool, 1, { slot: "hotbar.0" })
    await survive(Alice, step)
    await Alice.break("2 1 0", "start")
    await step(stop ?? 9)
    if (stop) await Alice.break("2 1 0", "stop")
    await step(4)
    await Bob.command(`setblock 3 65 1 ${after}`)
    await step(10)
    await Bob.command("setblock 3 65 1 stone")
    await step(10)
    check("cracks", Bob.saw("cracks"))
    check("effects", Bob.saw("effect"))
  })
}

test("player: holds on to a block and never stops", { players }, async ({ scene, players: { Alice, Bob }, step, check }) => {
  await scene.floor("stone", { size: 9 })
  await scene.place({ "2 1 0": "oak_leaves[persistent=true]" })
  await Bob.moveTo("3.5 1 3.5")
  await survive(Alice, step)
  await Alice.break("2 1 0", "start")
  await step(20)
  check("the block", Alice.block("2 1 0"))
  check("cracks", Bob.saw("cracks"))
  check("effects", Alice.saw("effect"))
})

test("player: starts a second block while the first goes on", { players }, async ({ scene, players: { Alice, Bob }, step, check }) => {
  await scene.floor("stone", { size: 9 })
  await scene.place({ "2 1 0": "stone", "2 1 1": "dirt" })
  await Bob.moveTo("3.5 1 3.5")
  await Alice.give("wooden_pickaxe", 1, { slot: "hotbar.0" })
  await survive(Alice, step)
  await dig(Alice, step, "2 1 0", 5)
  await step(1)
  await dig(Alice, step, "2 1 1", 15)
  await step(20)
  check("cracks", Bob.saw("cracks"))
  check("effects", Alice.saw("effect"))
})

test("player: is too far away to break a block", async ({ scene, player, step, check }) => {
  await scene.floor("stone", { size: 17 })
  await scene.place({ "7 1 0": "dirt" })
  await survive(player, step)
  await dig(player, step, "7 1 0", 15)
  await step(10)
  check("the block and effects", [player.block("7 1 0"), player.saw("effect")])
})

const stacks = (player: Player) => player.entities("item").map(({ equipment }) => equipment.item).sort()

for (const [name, block, tool, ticks] of [
  ["stone, hand", "stone", undefined, 151], ["stone, iron pickaxe", "stone", "iron_pickaxe", 8], ["leaves, shears", "oak_leaves[persistent=true]", "shears", 0],
  ["snow, shovel", "snow[layers=5]", "wooden_shovel", 3], ["glowstone, hand", "glowstone", undefined, 9],
] as const) {
  test(`item: falls out of a broken block (${name})`, async ({ scene, player, step, check }) => {
    await scene.floor("stone", { size: 9 })
    await scene.place({ "3 1 0": block })
    await player.command("gamerule block_drops true")
    await player.command(`random reset minecraft:blocks/${block.split("[")[0]} 5`)
    if (tool) await player.give(tool, 1, { slot: "hotbar.0" })
    await survive(player, step, "-0.5 1 0.5")
    await player.break("3 1 0", "start")
    if (ticks) {
      await step(ticks)
      await player.break("3 1 0", "stop")
    }
    await step(3)
    check("the block", player.block("3 1 0"))
    check("stacks", stacks(player))
  })
}

test("item: falls out of melons that pistons break", async ({ scene, player, step, check }) => {
  await scene.floor("stone", { size: 9 })
  const rows = [-4, -2, 0, 2, 4]
  for (const z of rows) await scene.place({ [`0 1 ${z}`]: "lever[face=floor,facing=east]", [`1 1 ${z}`]: "piston[facing=east]", [`2 1 ${z}`]: "melon" })
  await player.command("gamerule block_drops true")
  await player.command("random reset minecraft:blocks/melon 5")
  await player.moveTo("-1.5 1 0.5", { ground: true })
  for (const z of rows) {
    await player.use(`0 1 ${z}`)
    await step(1)
    check(`in the tick of the stroke at ${z}`, stacks(player))
  }
})

test("item: falls out of a cobweb and a melon before one piston", async ({ scene, player, step, check }) => {
  await scene.floor("obsidian", { size: 9 })
  await scene.place({
    "0 1 0": "lever[face=floor,facing=east]", "1 1 0": "sticky_piston[facing=east]", "2 1 0": "slime_block", "2 2 0": "slime_block",
    "3 1 0": "cobweb", "3 2 0": "melon",
  })
  await player.command("gamerule block_drops true")
  await player.command("random reset minecraft:blocks/melon 5")
  await player.moveTo("-1.5 1 -0.5", { ground: true })
  await player.use("0 1 0")
  await step(3)
  check("stacks", stacks(player))
  check("effects", player.saw("effect"))
})

test("item: gravel gives flint in a fixed order", async ({ scene, player, step, check }) => {
  await scene.floor("stone", { size: 9 })
  const row = Array.from({ length: 12 }, (_, index) => `${2 + (index % 3)} 1 ${Math.floor(index / 3) - 2}`)
  await scene.place(Object.fromEntries(row.map((pos) => [pos, "gravel"])))
  await player.command("gamerule block_drops true")
  await player.command("random reset minecraft:blocks/gravel 5")
  await player.give("diamond_shovel", 1, { slot: "hotbar.0" })
  await survive(player, step, "-0.5 1 0.5")
  const kinds: unknown[] = []
  for (const pos of row) {
    await dig(player, step, pos, 3)
    await step(1)
    kinds.push(player.saw("entity").filter(({ change }) => change === "equip").at(-1))
    await player.command("kill @e[type=item]")
    await step(1)
  }
  check("in order", kinds.map((kind: any) => kind?.item))
})

/** Everything that decides where an item goes next. */
async function follow(server: Context["server"], step: Step, ticks: number): Promise<unknown[]> {
  const seen: unknown[] = []
  for (let tick = 0; tick < ticks; tick++) {
    await step(1)
    seen.push((await server.entities("item")).map(({ pos, velocity, ground, age }: InnerEntity) => ({ pos, velocity, ground, age })))
  }
  return seen
}

for (const [name, block] of [["stone", "stone"], ["ice", "ice"], ["slime", "slime_block"], ["soul sand", "soul_sand"], ["honey", "honey_block"]] as const) {
  test(`item: flies, lands and slides (${name})`, async ({ scene, player, server, step, check }) => {
    await scene.floor(block, { size: 15 })
    await player.moveTo("-5.5 2 -5.5")
    await scene.spawn("item", "0.5 1.5 0.5", '{Item:{id:"diamond",count:1},Motion:[0.3d,0.2d,0.1d]}')
    check("each tick", await follow(server, step, 60))
    check("packets", player.saw("entity"))
  })
}

for (const [name, blocks] of [
  ["still water", { "2 0 2": "water", "2 -1 2": "stone" }], ["cobweb", { "2 1 2": "cobweb" }], ["wall", { "2 2 2": "stone" }],
] as const) {
  test(`item: falls into something (${name})`, async ({ scene, player, server, step, check }) => {
    await scene.floor("stone", { size: 9 })
    await scene.place(blocks)
    await player.moveTo("-3.5 2 -3.5")
    await scene.spawn("item", "2.3 2.5 2.4", '{Item:{id:"diamond",count:1}}', { seed: "42" })
    check("each tick", await follow(server, step, 60))
  })
}

for (const [name, pos, motion, blocks] of [
  ["in the air", "2.5 2.5 2.5", "0d,0d,0d", {}], ["thrown", "0.5 2.5 0.5", "0.3d,0.2d,0.1d", {}], ["down to stone", "2.5 1.5 2.5", "0.1d,-0.3d,0d", {}],
  ["down to slime", "2.5 1.5 2.5", "0.1d,-0.3d,0d", { "2 0 2": "slime_block", "3 0 2": "slime_block" }], ["on stone", "2.5 1 2.5", "0d,0d,0d", {}],
  ["in water", "2.5 0.1 2.5", "0d,0d,0d", { "2 0 2": "water", "2 -1 2": "stone" }], ["in a block", "2.3 1.2 2.5", "0d,0d,0d", { "2 1 2": "stone" }],
] as const) {
  test(`item: without gravity (${name})`, async ({ scene, player, server, step, check }) => {
    await scene.floor("stone", { size: 9 })
    await scene.place(blocks)
    await player.moveTo("-3.5 2 -3.5")
    await scene.spawn("item", pos, `{Item:{id:"diamond",count:1},NoGravity:1b,Motion:[${motion}]}`, { seed: "42" })
    check("each tick", await follow(server, step, 45))
    check("packets", player.saw("entity"))
  })
}

for (const [name, ...counts] of [["more and fewer", 10, 20], ["equal", 5, 5], ["too many together", 40, 40]] as const) {
  test(`item: two stacks lie side by side (${name})`, async ({ scene, player, server, step, check }) => {
    await scene.floor("stone", { size: 9 })
    await player.moveTo("-3.5 2 -3.5")
    await scene.spawn("item", "2.3 1 2.5", `{Item:{id:"diamond",count:${counts[0]}},PickupDelay:30}`)
    await scene.spawn("item", "2.9 1 2.5", `{Item:{id:"diamond",count:${counts[1]}},Age:100}`)
    check("each tick", await follow(server, step, 45))
    check("stacks", stacks(player))
  })
}

test("item: is destroyed by lava, but not netherite", async ({ scene, player, step, check }) => {
  await scene.floor("stone", { size: 9 })
  await scene.place({ "2 0 2": "lava", "2 -1 2": "stone" })
  await player.moveTo("-3.5 2 -3.5")
  await scene.spawn("item", "2.5 2 2.5", '{Item:{id:"diamond",count:1}}')
  await scene.spawn("item", "2.5 2.5 2.5", '{Item:{id:"netherite_ingot",count:1}}')
  await step(40)
  check("what is left", stacks(player))
  check("when the other went", player.saw("entity").filter(({ change }) => change === "disappear"))
})

test("item: disappears when it is old", async ({ scene, player, step, check }) => {
  await scene.floor("stone", { size: 9 })
  await player.moveTo("-3.5 2 -3.5")
  await scene.spawn("item", "2.5 1 2.5", '{Item:{id:"diamond",count:1},Age:5980}')
  await step(30)
  check("when", player.saw("entity").filter(({ change }) => change === "disappear"))
})

test("item: is picked up when its time has come", async ({ scene, player, step, check }) => {
  await scene.floor("stone", { size: 9 })
  await survive(player, step)
  await scene.spawn("item", "0.5 1 0.5", '{Item:{id:"diamond",count:3},PickupDelay:10}')
  await step(20)
  check("the item", player.saw("entity").filter(({ change }) => change === "taken" || change === "disappear"))
  check("the slot", player.saw("inventory"))
})

test("item: fills the slots in their order", async ({ scene, player, step, check }) => {
  await scene.floor("stone", { size: 9 })
  await player.give("diamond", 60, { slot: "inventory.4" })
  await player.give("diamond", 62, { slot: "weapon.offhand" })
  await player.give("diamond", 63, { slot: "hotbar.3" })
  await player.select(3)
  await survive(player, step)
  await scene.spawn("item", "0.5 1 0.5", '{Item:{id:"diamond",count:20}}')
  await step(5)
  check("the slots", player.inventory)
})

test("item: fits into the inventory only in part", async ({ scene, player, step, check }) => {
  await scene.floor("stone", { size: 9 })
  await fillBag(player)
  await survive(player, step)
  await scene.spawn("item", "0.5 1 0.5", '{Item:{id:"diamond",count:10},PickupDelay:5}')
  await step(50)
  check("what the player sees", player.saw("entity").filter(({ change }) => change !== "move" && change !== "velocity"))
  check("the slot", player.inventory["hotbar.8"])
})

for (const button of [0, 1]) {
  test(`item: a double click gathers a stack (button ${button})`, async ({ scene, player, step, check }) => {
    await scene.floor("stone", { size: 5 })
    for (const [slot, count] of [["hotbar.0", 10], ["inventory.0", 20], ["inventory.20", 30], ["hotbar.8", 25]] as const) await player.give("diamond", count, { slot })
    await step(1)
    await player.act({ kind: "click", window: "inventory", slot: "hotbar.0", button: 0, input: "pickup" })
    await step(1)
    await player.act({ kind: "click", window: "inventory", slot: "hotbar.0", button, input: "pickup_all" })
    await step(1)
    check("the slots", player.inventory)
  })
}

for (const mode of ["creative", "survival"]) {
  test(`item: comes from /give into a full bag (${mode})`, async ({ scene, player, step, check }) => {
    await scene.floor("stone", { size: 9 })
    await fillBag(player)
    await survive(player, step)
    await player.command(`gamemode ${mode}`)
    await step(1)
    await player.command("give Tester diamond 10")
    await step(3)
    check("items", player.saw("entity").flatMap(({ entity, change, item, count }: any) => (["appear", "equip", "taken", "disappear"].includes(change) ? [{ entity, change, item, count }] : [])))
    check("sounds", player.saw("sound").map(({ sound }) => sound))
    check("the slot", player.inventory["hotbar.8"])
  })
}

test("item: is swallowed by a full bag in creative mode", async ({ scene, player, step, check }) => {
  await scene.floor("stone", { size: 9 })
  await fillBag(player)
  await player.moveTo("0.5 1 0.5")
  await scene.spawn("item", "0.5 1 0.5", '{Item:{id:"diamond",count:10},PickupDelay:5}')
  await step(20)
  check("the item", player.saw("entity").filter(({ change }) => change === "taken" || change === "disappear"))
  check("the slot", player.inventory["hotbar.8"])
})

for (const height of [3, 4, 10, 23]) {
  test(`player: says that they fall (${height} blocks)`, async ({ scene, player, step, check }) => {
    await scene.floor("stone", { size: 9 })
    await survive(player, step)
    await player.command(`tp Tester 1.5 ${65 + height} 1.5`)
    await step(2)
    for (let way = 3; way < height; way += 3) {
      await player.moveTo(`0.5 ${1 + height - way} 0.5`, { ground: false })
      await step(1)
    }
    await player.moveTo("0.5 1 0.5", { ground: true })
    await step(5)
    check("health", hurts(player))
    check("sounds", sounds(player))
  })
}

test("player: is hurt again and again within ten ticks", async ({ scene, player, step, check }) => {
  await scene.floor("stone", { size: 9 })
  await survive(player, step)
  for (const [damage, pause] of [[4, 2], [3, 2], [6, 7], [2, 3]] as const) {
    await player.command(`damage Tester ${damage} minecraft:generic`)
    await step(pause)
  }
  check("health", hurts(player))
  check("sounds", sounds(player))
})

test("player: dies in the void and stays away", { players }, async ({ scene, players: { Alice, Bob }, step, check }) => {
  await scene.floor("stone", { size: 9 })
  await survive(Alice, step)
  await Bob.command("tp Alice 1.5 -140 1.5")
  await step(65)
  check("health", hurts(Alice))
  check("what the other one is told", Bob.messageKeys().at(-1))
  check("what the other one sees", Bob.entity("Alice"))
})

test("player: dies, loses its things and comes back", { players }, async ({ scene, players: { Alice, Bob }, step, check }) => {
  await scene.floor("stone", { size: 19 })
  await Bob.command("gamerule respawn_radius 0")
  await Bob.moveTo("6.5 1 6.5")
  await Alice.give("diamond", 5, { slot: "hotbar.0" })
  await Alice.give("dirt", 60, { slot: "inventory.4" })
  await Alice.give("iron_helmet", 1, { slot: "armor.head" })
  await survive(Alice, step)
  await Bob.command("damage Alice 100 minecraft:generic")
  await step(1)
  check("the drops", stacks(Bob))
  await step(29)
  check("dead", [Alice.health, Alice.inventory, Alice.messageKeys().at(-1), Bob.entity("Alice")])
  await Alice.respawn()
  await step(5)
  check("alive", [Alice.health, Alice.inventory, Alice.gameMode, Bob.entity("Alice")?.name])
})

const hotbar = ["dirt", "sand", "gravel", "glass", "oak_planks", "bricks", "obsidian", "sponge", "clay"]

for (const [name, rest, mode, item, count, slot] of [
  ["with room in the rest", 3, "creative"], ["with no room at all", 27, "creative"], ["in survival mode", 3, "survival"],
  ["that lies in the rest", 27, "survival", "melon", 9, "inventory.20"],
  ["with an enchanted sword in the hand", 27, "creative", "diamond_sword[enchantments={sharpness:1}]", 1, "hotbar.3"],
] as const) {
  test(`player: picks a block (${name})`, async ({ scene, player, step, check }) => {
    await scene.floor("stone", { size: 9 })
    await scene.place({ "2 1 0": "melon" })
    await player.moveTo("0.5 1 0.5", { ground: true })
    for (const [index, block] of hotbar.entries()) await player.give(block, index + 1, { slot: `hotbar.${index}` })
    for (let index = 0; index < rest; index++) await player.give("cobblestone", index + 1, { slot: `inventory.${index}` })
    if (item) await player.give(item, count, { slot })
    await player.select(3)
    await player.command(`gamemode ${mode}`)
    await step(2)
    await player.pick("2 1 0")
    await step(2)
    check("inventory", player.inventory)
  })
}

test("player: heals until there is too little food", async ({ scene, player, step, check }) => {
  await scene.floor("stone", { size: 5 })
  await player.command("gamemode survival")
  await player.moveTo("0.5 1 0.5", { ground: true })
  await step(1)
  await player.command("damage @s 12 minecraft:generic")
  await step(400)
  check("health and food", hurts(player))
})

for (const [name, ...wayOut] of [["to the end"], ["until another slot is chosen", 1], ["and takes the other slot back at once", 1, 0]] as const) {
  test(`player: eats bread (${name})`, { players }, async ({ scene, players: { Alice, Bob }, step, check }) => {
    await scene.floor("stone", { size: 9 })
    await Bob.moveTo("3.5 1 3.5")
    await Alice.give("bread", 3, { slot: "hotbar.0" })
    await Alice.command("gamemode survival")
    await Alice.moveTo("0.5 1 0.5", { yaw: 0, pitch: 0, ground: true })
    await step(1)
    await Alice.command("damage @s 12 minecraft:generic")
    await step(175)
    await Alice.command("gamerule natural_health_regeneration false")
    await Alice.useAhead(4)
    await step(20)
    for (const slot of wayOut) await Alice.select(slot)
    await step(20)
    check("health and food", hurts(Alice))
    check("bread", Alice.inventory)
    check("sounds for the other player", sounds(Bob))
  })
}

test("player: is not hungry", async ({ scene, player, step, check }) => {
  await scene.floor("stone", { size: 5 })
  await player.give("bread", 3, { slot: "hotbar.0" })
  await survive(player, step)
  await player.useAhead(4)
  await step(40)
  check("bread", player.inventory)
  check("health and food", hurts(player))
})

test("player: changes the game mode", async ({ scene, player, step, check }) => {
  await scene.floor("stone", { size: 9 })
  await player.moveTo("0.5 1 0.5", { ground: true })
  for (const mode of ["survival", "survival", "adventure", "spectator", "creative"]) {
    await player.command(`gamemode ${mode}`)
    await step(3)
  }
  check("modes", player.saw("gamemode"))
  check("answers", player.messageKeys())
})

test("player: talks to the other one", { players }, async ({ scene, players: { Alice, Bob }, step, check }) => {
  await scene.floor("stone", { size: 5 })
  await Alice.say("hello  there")
  await step(1)
  await Bob.say("hello yourself")
  await step(1)
  check("Alice", Alice.messageKeys())
  check("Bob", Bob.messageKeys())
})

const LADDER = { "0 1 1": "stone", "0 2 1": "stone", "0 3 1": "stone", "0 1 0": "ladder", "0 2 0": "ladder", "0 3 0": "ladder" }
const WATER = { "-1 1 0": "glass", "1 1 0": "glass", "0 1 -1": "glass", "0 1 1": "glass", "0 1 0": "water" }

for (const [name, blocks, heights] of [
  ["in the air", {}, [1.9, 2.2, 1.9]], ["on the way up", {}, [1.4, 1.9, 2.2]], ["in water", WATER, [2.4, 2.1, 1.7]],
  ["down a ladder", LADDER, [2.6, 2.4, 2.2]], ["up a ladder", LADDER, [1.2, 1.4, 1.6]],
] as const) {
  test(`player: hits a cow without ground under the feet (${name})`, async ({ scene, player, server, step, check }) => {
    await scene.floor("stone", { size: 9 })
    await scene.place(blocks)
    const cow = await scene.spawn("cow", "2.5 1 0.5", "{NoAI:1b}")
    await survive(player, step, `0.5 ${heights[0]} 0.5`, false)
    await step(8)
    for (const height of heights) {
      await step(1)
      await player.moveTo(`0.5 ${height} 0.5`, { ground: false })
    }
    await player.attack(cow)
    await step(2)
    check("sounds", sounds(player).filter(({ sound }) => sound.includes("attack")))
    check("the cow", (await server.entities("cow")).map(({ health }) => health))
  })
}

for (const [name, stopsAt] of [["held on to", 20], ["stopped too early", 5]] as const) {
  test(`player: digs and gets into adventure mode (${name})`, { players }, async ({ scene, players: { Alice, Bob }, step, check }) => {
    await scene.floor("stone", { size: 9 })
    await scene.place({ "3 1 0": "dirt" })
    await Bob.moveTo("3.5 1 3.5")
    await survive(Alice, step)
    await Alice.break("3 1 0", "start")
    if (stopsAt === 5) {
      await step(5)
      await Alice.break("3 1 0", "stop")
    }
    await step(3)
    await Alice.command("gamemode adventure")
    await step(17)
    if (stopsAt === 20) await Alice.break("3 1 0", "stop")
    await step(5)
    check("the block", [Alice.block("3 1 0"), Bob.block("3 1 0")])
    check("the cracks", Bob.saw("cracks"))
  })
}

/** A click in the window that a player opens for himself. */
const click = (player: Player, slot: string, button = 0, input: "pickup" | "swap" | "quick_craft" = "pickup") => player.act({ kind: "click", window: "inventory", slot, button, input })

/** Holds a button down, passes the slots, and lets go. */
async function drag(player: Player, button: number, slots: readonly string[]): Promise<void> {
  await click(player, "outside", button * 4, "quick_craft")
  for (const slot of slots) await click(player, slot, button * 4 + 1, "quick_craft")
  await click(player, "outside", button * 4 + 2, "quick_craft")
}

const four = ["inventory.0", "inventory.1", "inventory.2", "inventory.3"]

for (const [name, button, count, slots, mode] of [
  ["left", 0, 10, four, "survival"], ["left, fewer things than slots", 0, 2, four, "survival"], ["left, one slot", 0, 10, ["inventory.0"], "survival"],
  ["right", 1, 10, four, "survival"], ["right, one slot", 1, 10, ["inventory.0"], "survival"],
  ["middle, creative", 2, 10, four, "creative"], ["middle, survival", 2, 10, four, "survival"],
  ["middle, one slot", 2, 10, ["inventory.1"], "creative"], ["middle, with a rest", 2, 10, ["inventory.1", "inventory.5"], "creative"],
] as const) {
  test(`item: dragging shares a stack out (${name})`, async ({ scene, player, step, check }) => {
    await scene.floor("stone", { size: 9 })
    await player.give("diamond", count, { slot: "hotbar.0" })
    await player.give("diamond", 63, { slot: "inventory.1" })
    await player.give("diamond", 60, { slot: "inventory.5" })
    await player.give("dirt", 1, { slot: "inventory.2" })
    await survive(player, step)
    await player.command(`gamemode ${mode}`)
    await step(1)
    await click(player, "hotbar.0")
    await drag(player, button, slots)
    await step(1)
    check("the slots", player.inventory)
  })
}

for (const [name, slot, button, items] of [
  ["both full", "inventory.0", 1, { "inventory.0": ["diamond", 5], "hotbar.1": ["dirt", 7] }],
  ["empty hand", "inventory.0", 1, { "inventory.0": ["diamond", 5] }],
  ["empty slot", "inventory.0", 1, { "hotbar.1": ["dirt", 7] }],
  ["the other hand", "inventory.0", 40, { "inventory.0": ["diamond", 5], "weapon.offhand": ["dirt", 7] }],
  ["a helmet onto the head", "armor.head", 1, { "armor.head": ["iron_helmet", 1], "hotbar.1": ["golden_helmet", 1] }],
  ["dirt onto the head", "armor.head", 1, { "armor.head": ["iron_helmet", 1], "hotbar.1": ["dirt", 7] }],
  ["pumpkins onto the head", "armor.head", 1, { "armor.head": ["iron_helmet", 1], "hotbar.1": ["carved_pumpkin", 7] }],
] as const) {
  test(`item: a number key changes two slots (${name})`, async ({ scene, player, step, check }) => {
    await scene.floor("stone", { size: 9 })
    for (const [at, [item, count]] of Object.entries(items)) await player.give(item, count, { slot: at })
    await survive(player, step)
    await click(player, slot, button, "swap")
    await step(1)
    check("the slots", player.inventory)
  })
}

for (const [name, button] of [["left", 0], ["right", 1]] as const) {
  test(`item: is thrown by a click beside the window (${name})`, async ({ scene, player, step, check }) => {
    await scene.floor("stone", { size: 9 })
    await player.give("diamond", 5, { slot: "hotbar.0" })
    await survive(player, step)
    await click(player, "hotbar.0")
    await click(player, "outside", button)
    await step(2)
    check("the slots", player.inventory)
    check("stacks", stacks(player))
  })
}

for (const [name, slots] of [["with room", 0], ["without room", 36]] as const) {
  test(`item: at the pointer when the window closes (${name})`, async ({ scene, player, step, check }) => {
    await scene.floor("stone", { size: 9 })
    if (slots) await fillBag(player)
    await player.give("emerald", 5, { slot: "weapon.offhand" })
    await survive(player, step)
    await click(player, "weapon.offhand")
    await player.act({ kind: "close", window: "inventory" })
    await step(2)
    check("the slots", player.inventory)
    check("stacks", stacks(player))
  })
}

test("item: at the pointer when the player dies", { players }, async ({ scene, players: { Alice, Bob }, step, check }) => {
  await scene.floor("stone", { size: 9 })
  await Bob.moveTo("3.5 1 3.5")
  await Alice.give("diamond", 5, { slot: "hotbar.0" })
  await Alice.give("dirt", 3, { slot: "inventory.4" })
  await survive(Alice, step)
  await click(Alice, "hotbar.0")
  await Bob.command("damage Alice 100 minecraft:generic")
  await step(1)
  check("the drops", stacks(Bob))
  check("the slots", Alice.inventory)
})
