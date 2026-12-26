import { test, type Context } from "mpt"
import { answers } from "./data/answers.ts"

const AT = "3 65 1"

/** A table with nothing random in it. */
const gives = (...stacks: readonly (readonly [item: string, count: number])[]) =>
  `loot {pools:[${stacks.map(([name, count]) => `{rolls:1,entries:[{type:item,name:${name},modifier:{type:set_count,count:${count}}}]}`).join(",")}]}`

const TWO = gives(["dirt", 50], ["diamond", 3])

const read = (command: string, at = AT) => [command, `data get block ${at} Items`]

async function stand({ scene, player, step }: Context): Promise<void> {
  await scene.floor("stone", { size: 9 })
  await player.command("gamemode survival")
  await player.moveTo("0.5 1 0.5", { ground: true })
  await step()
}

test("loot: /loot insert", async (context) => {
  await stand(context)
  const only = (items: string) => [`setblock ${AT} stone`, `setblock ${AT} hopper{Items:[${items}]}`]
  const FULL = [0, 1, 2, 3, 4].map((slot) => `{Slot:${slot}b,id:stone,count:64}`)
  context.check("answers", await answers(context, [
    ...only('{Slot:1b,id:dirt,count:60},{Slot:3b,id:dirt,count:63}'), ...read(`loot insert ${AT} ${TWO}`),
    ...only('{Slot:0b,id:stone,count:1},{Slot:1b,id:dirt,count:60},{Slot:3b,id:dirt,count:63}'), ...read(`loot insert ${AT} ${TWO}`),
    ...only([...FULL.slice(0, 4), "{Slot:4b,id:dirt,count:60}"].join(",")), ...read(`loot insert ${AT} ${TWO}`),
    ...only(FULL.join(",")), ...read(`loot insert ${AT} ${TWO}`), ...read(`execute store result block ${AT} TransferCooldown int 1 run loot insert ${AT} ${TWO}`),
    `loot insert ${AT} loot {}`,
  ], true))
})

test("loot: /loot replace", async (context) => {
  await stand(context)
  const { player } = context
  const fresh = ["setblock 3 65 1 stone", `setblock ${AT} hopper{Items:[${[0, 1, 2, 3, 4].map((slot) => `{Slot:${slot}b,id:stone,count:64}`)}]}`]
  const all = []
  for (const slots of ["container.1", "container.1 1", "container.1 3", "container.1 0", "container.4", "container.5", "weapon.mainhand"]) {
    all.push(...fresh, ...read(`loot replace block ${AT} ${slots} ${TWO}`))
  }
  context.check("a block", await answers(context, [...all, ...fresh, ...read(`loot replace block ${AT} container.0 ${gives(["diamond", 1])}`), `loot replace block 0 64 0 container.0 ${TWO}`], true))
  await player.command("item fill entity @s hotbar.* with stone 5")
  context.check("a player", await answers(context, [`loot replace entity @s hotbar.0 3 ${TWO}`, `loot replace entity @s hotbar.8 ${TWO}`, `loot replace entity @s armor.head ${TWO}`, `loot replace entity @s weapon.offhand 1 ${TWO}`], true))
  context.check("bag", player.inventory)
})

test("loot: /loot give and /loot spawn", { players: ["Alice", "Bob"] }, async (context) => {
  await stand(context)
  const { player, players: { Alice, Bob }, step, check } = context
  const full = async () => {
    await player.command("clear @a")
    await player.command("item fill entity Alice inventory.* with stone 64")
    await player.command("item fill entity Alice hotbar.* with stone 64")
    await player.command("item replace entity Alice hotbar.3 with dirt 60")
    await step()
  }
  await full()
  const told = await answers(context, [`loot give @s ${TWO}`, `loot give @s ${TWO}`, `loot give Bob ${TWO}`], true)
  await full()
  check("answers", [...told, ...await answers(context, [`loot give @a ${TWO}`, `loot give @a ${gives(["diamond_sword", 1])}`], true)])
  check("Alice", Object.fromEntries(Object.entries(Alice.inventory).filter(([, item]) => !item.startsWith("stone"))))
  check("Bob", Bob.inventory)
  check("sounds and things on the ground", [Alice.saw("sound").map(({ sound }) => sound), Alice.entities("item").length])
  await player.command("gamemode creative Alice")
  await player.command("tp Alice 1 78 1")
  await player.command("tp Bob 1 78 1")
  await step()
  check("spawn", await answers(context, [
    `loot spawn 4 65 3 ${TWO}`, "execute as @e[type=item,nbt={Item:{id:'minecraft:dirt'}}] run data get entity @s PickupDelay",
  ], true))
  await player.command("kill @e[type=item]")
  await step()
  await player.command(`loot spawn 4 66.0 3.25 ${gives(["diamond", 1])}`)
  await step()
  check("place", (await context.server.entities("item")).map(({ pos: [x, y, z], velocity }) => ({ x: Math.abs(x - 4.5 + 1) <= 0.1, y: y.toFixed(3), z: Math.abs(z - 3.25 + 1) <= 0.1, up: velocity![1].toFixed(3) })))
  await player.command("kill @e[type=item]")
})

test("loot: what a table sees with /loot", async (context) => {
  await stand(context)
  const { check } = context
  const when = (condition: string) => `loot {pools:[{rolls:1,condition:${condition},entries:[{type:item,name:dirt}]}]}`
  const X = "{type:location_check,predicate:{position:{x:{min:100,max:101}}}}"
  const THIS = "{type:entity_properties,entity:this,predicate:{}}"
  check("answers", await answers(context, [
    `loot give @s ${when(X)}`, `execute positioned 100.5 65 0 run loot give @s ${when(X)}`, `loot give @s ${when(THIS)}`,
    `loot give @s loot minecraft:blocks/diamond_ore`, `loot give @s loot minecraft:chests/none`, `loot give @s ${when("{type:survives_explosion}")}`,
    `loot give @s loot {pools:1}`,
  ], true))
})

test("loot: /loot does not ask for luck", async (context) => {
  await stand(context)
  const { player, check } = context
  await player.command("effect give @s luck infinite 4")
  check("answers", await answers(context, ["loot give @s loot {pools:[{rolls:0,bonus_rolls:1,entries:[{type:item,name:dirt}]}]}"], true))
  await player.command("effect clear @s")
})

test("loot: /loot kill of an orb", async (context) => {
  await stand(context)
  await context.scene.spawn("experience_orb", "3.5 1 3.5", "{Value:3,Age:-32768}")
  await context.step()
  context.check("answers", await answers(context, ["loot give @s kill @e[type=experience_orb,limit=1]"]))
})

test("loot: /loot mine, kill and fish", async (context) => {
  await stand(context)
  const { player, scene, step, check } = context
  await player.command("setblock 3 65 1 stone")
  await player.command("setblock 4 65 1 snow[layers=3]")
  await scene.spawn("cow", "3.5 1 3.5", "{NoAI:1b}")
  await step()
  check("answers", await answers(context, [
    `loot give @s mine ${AT}`, `loot give @s mine ${AT} wooden_pickaxe`, `loot give @s mine ${AT} mainhand`, `loot give @s mine ${AT} diamond_pickaxe[enchantments={silk_touch:1}]`,
    "loot give @s mine 4 65 1 iron_shovel", "loot give @s mine 0 80 0", "loot give @s mine 0 64 0", "loot give @s kill @s", "random reset minecraft:entities/cow 5",
    "loot give @s kill @e[type=cow,limit=1]", "loot give @s kill @e[type=item]", "random reset minecraft:gameplay/fishing 5", "random reset minecraft:gameplay/fishing/fish 5",
    `loot give @s fish minecraft:gameplay/fishing/fish 0 65 0`, `loot give @s fish minecraft:gameplay/fishing/fish 0 65 0 fishing_rod`, `loot give @s fish minecraft:chests/simple_dungeon 0 65 0 offhand`,
  ], true))
  check("bag", player.inventory)
})
