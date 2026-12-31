import { type Context, test } from "mpt"
import { answers } from "./data/answers.ts"
import { data, one, places, rides, sounds, sources, tp } from "./data/riding.ts"
import { night } from "./data/mobs.ts"
import { at } from "./data/spawning.ts"

const SADDLED = 'equipment:{saddle:{id:"saddle"}}'

async function stable(context: Context, size = 13): Promise<void> {
  await context.scene.floor("stone", { size })
  await night(context)
  await context.player.command("gamemode survival")
  await context.player.moveTo("0.5 1 0.5", { yaw: 0, pitch: 0, ground: true })
}

/** A player who is still on a mount when a test ends takes it along into the next one. */
const getOff = (context: Context) => answers(context, ["ride @s dismount"])

const riding = (context: Context) =>
  data(context, context.player.name, "RootVehicle.Entity.id", "Pos")

interface Try {
  held?: string
  sneaking?: true
  mob?: string
}

/** A click on a pig, and what came of it. */
async function click(context: Context, { held, sneaking, mob = `{NoAI:1b,${SADDLED}}` }: Try, kind = "pig"): Promise<void> {
  const { scene, player, step, check } = context
  await stable(context)
  const name = await scene.spawn(kind, "2.5 1 0.5", mob, { seed: "1" })
  if (held) await player.give(held, 1, { slot: "hotbar.0" })
  if (sneaking) await player.sneak()
  await step(1)
  await player.interact(name)
  await step(2)
  check("rides", [...rides(player), ...(await riding(context))])
  check("holds", player.inventory)
  check("the mob", await data(context, one(kind), "InLove", "Age", "equipment", "Passengers[0].id"))
  check("sounds", sounds(player))
  check("its source", await sources(context))
  await getOff(context)
}

const TRIES: Record<string, Try> = {
  "a saddled pig with an empty hand": {},
  "a saddled pig with a carrot on a stick": { held: "carrot_on_a_stick" },
  "a saddled pig with a stone": { held: "stone" },
  "a saddled pig with a carrot": { held: "carrot" },
  "a saddled pig while sneaking": { sneaking: true },
  "a pig without a saddle": { mob: "{NoAI:1b}" },
  "a pig without a saddle, a saddle in the hand": { mob: "{NoAI:1b}", held: "saddle" },
  "a saddled baby pig": { mob: `{NoAI:1b,Age:-24000,${SADDLED}}` },
  "a saddled pig that already carries a zombie": { mob: `{NoAI:1b,${SADDLED},Passengers:[{id:zombie,NoAI:1b}]}` },
}

for (const [name, attempt] of Object.entries(TRIES)) {
  test(`riding: a click on ${name}`, (context) => click(context, attempt))
}

test("riding: a click on a saddled cow", (context) => click(context, {}, "cow"))

test("riding: off by sneaking, and on again", async (context) => {
  const { scene, player, step, check } = context
  await stable(context)
  const pig = await scene.spawn("pig", "2.5 1 0.5", `{NoAI:1b,Rotation:[0f,0f],${SADDLED}}`)
  await step(1)
  await player.interact(pig)
  await step(3)
  check("on", await riding(context))
  await player.sneak()
  await step(2)
  check("off", [...(await riding(context)), ...rides(player)])
  await player.sneak(false)
  // Right away, without a move in between.
  for (const wait of [1, 30, 40]) {
    await step(wait)
    await player.interact(pig)
    await step(1)
    check(`${wait} ticks later`, await data(context, "Tester", "RootVehicle.Entity.id"))
    await player.sneak()
    await step(2)
    await player.sneak(false)
  }
  check("seen", rides(player))
  check("sounds", sounds(player))
})

/** Gets on a pig that stands at `pig`, and off again. */
async function onAndOff(context: Context, pig: string, stand: [number, number, number], name: string): Promise<void> {
  const { player, step, check } = context
  await tp(player, ...stand)
  await step(2)
  await player.interact(pig)
  await step(3)
  const on = await riding(context)
  await player.sneak()
  await step(2)
  await player.sneak(false)
  await step(1)
  check(name, [...on, ...(await riding(context))])
}

test("riding: where one gets off", async (context) => {
  const { scene, player, step, check } = context
  await scene.floor("stone", { size: 7 })
  // A way one block wide, a way with a roof, a pillar over the void, a slab beside, water beside.
  const walls: Record<string, string> = {}
  for (let z = 6; z <= 10; z++) Object.assign(walls, { [`-1 0 ${z}`]: "stone", [`0 0 ${z}`]: "stone", [`1 0 ${z}`]: "stone", [`-1 1 ${z}`]: "stone", [`-1 2 ${z}`]: "stone", [`1 1 ${z}`]: "stone", [`1 2 ${z}`]: "stone" })
  await scene.place({ ...walls, "8 0 0": "stone", "-8 0 0": "stone", "-9 0 0": "stone_slab", "-7 0 0": "stone_slab", "-8 0 1": "stone_slab", "-8 0 -1": "stone_slab" })
  await night(context)
  await player.command("gamemode survival")
  const summon = (pos: string, yaw: number) => scene.spawn("pig", pos, `{NoAI:1b,NoGravity:1b,Rotation:[${yaw}f,0f],${SADDLED}}`)
  const open = await summon("0.5 1 0.5", 0)
  const turned = await summon("0.5 1 -2.5", 135)
  const narrow = await summon("0.5 1 8.5", 0)
  const pillar = await summon("8.5 1 0.5", 0)
  const slabs = await summon("-7.5 1 0.5", 0)
  await step(1)
  await onAndOff(context, open, [2.5, 1, 0.5], "in the open")
  await onAndOff(context, turned, [2.5, 1, -2.5], "in the open, the pig turned")
  await onAndOff(context, narrow, [0.5, 1, 6.5], "between walls")
  await onAndOff(context, pillar, [8.5, 1, 0.5], "over the void")
  await onAndOff(context, slabs, [-7.5, 1, 0.5], "with slabs around")
  check("seen", rides(player))
})

test("command: ride, mount and dismount, with every answer", async (context) => {
  const { scene, player, step, check } = context
  await stable(context)
  await scene.spawn("pig", "2.5 1 0.5", "{NoAI:1b}")
  await scene.spawn("cow", "2.5 1 2.5", "{NoAI:1b}")
  await scene.spawn("chicken", "-2.5 1 2.5", "{NoAI:1b}")
  const pig = one("pig"), cow = one("cow"), chicken = one("chicken")
  check("answers", await answers(context, [
    `ride ${pig} dismount`, `ride ${pig} mount ${pig}`, `ride ${pig} mount @s`, `ride ${pig} mount @e[type=zombie,limit=1]`,
    `ride ${pig} mount ${cow}`, `ride ${pig} mount ${cow}`, `ride ${pig} mount ${chicken}`, `ride ${cow} mount ${pig}`,
    `ride ${chicken} mount ${pig}`, `ride @s mount ${chicken}`, `ride ${chicken} mount @s`,
  ]))
  check("placed", await places(context))
  check("data of the player", await data(context, "@s", "RootVehicle.Entity.id", "RootVehicle.Entity.Passengers[0].id", "Pos"))
  check("data of the cow", await data(context, cow, "Passengers[0].id", "Passengers[0].Passengers[0].id", "Passengers[1]"))
  check("data of the pig", await data(context, pig, "RootVehicle", "Pos", "Passengers[0].id"))
  check("more answers", await answers(context, [
    `ride @s mount ${cow}`, `ride ${cow} mount ${chicken}`, `ride ${pig} dismount`, `ride ${pig} dismount`, `ride @s dismount`, `ride @s dismount`,
  ]))
  await step(1)
  check("placed after", await places(context))
  check("seen", rides(player))
})

const TOWER = "{NoAI:1b,Passengers:[{id:pig,NoAI:1b,Passengers:[{id:zombie,NoAI:1b,IsBaby:1b,Passengers:[{id:chicken,NoAI:1b}]},{id:sheep,NoAI:1b}]},{id:chicken,NoAI:1b}]}"

test("command: summon with passengers, nested", async (context) => {
  const { player, step, check } = context
  await stable(context)
  check("answer", await answers(context, [`summon cow ${at(2, 1, 0)} ${TOWER}`]))
  await step(1)
  check("placed", await places(context))
  check("seen", rides(player))
  const seats = ["[0]", "[1]", "[0].Passengers[0]", "[0].Passengers[1]", "[0].Passengers[0].Passengers[0]"]
  check("data", await data(context, one("cow"), ...seats.map((seat) => `Passengers${seat}.id`)))
  check("data of the baby", await data(context, one("zombie"), "Passengers[0].id", "RootVehicle"))
})

async function tower(context: Context): Promise<void> {
  await stable(context)
  await context.scene.spawn("cow", "2.5 1 0.5", "{NoAI:1b,Passengers:[{id:pig,NoAI:1b,Passengers:[{id:chicken,NoAI:1b}]}]}")
  await context.step(1)
}

const ENDS: Record<string, readonly string[]> = {
  "tp of the root": [`tp ${one("cow")} ${at(-2.5, 1, 2.5)}`],
  "tp of the middle": [`tp ${one("pig")} ${at(-2.5, 1, 2.5)}`],
  "tp of the root, turned": [`tp ${one("cow")} ${at(2.5, 1, 0.5)} 90 30`],
  "tp of the middle to where it is": [`tp ${one("pig")} ~ ~ ~`],
  "kill of the root": [`kill ${one("cow")}`],
  "kill of the middle": [`kill ${one("pig")}`],
  "kill of the top": [`kill ${one("chicken")}`],
  "data merge of the passengers away": [`data merge entity ${one("cow")} {Passengers:[]}`],
  "data merge of the root's position": [`data merge entity ${one("cow")} {Pos:[-1.5d,65.0d,3.5d]}`],
}

for (const [name, commands] of Object.entries(ENDS)) {
  test(`command: a cow carries a pig that carries a chicken, ${name}`, async (context) => {
    const { player, step, check } = context
    await tower(context)
    check("answers", await answers(context, commands))
    await step(3)
    check("placed at once", await places(context))
    // The dead leave only after their fall.
    await step(25)
    check("placed", await places(context))
    check("seen", rides(player))
  })
}

const AS_A_RIDER: Record<string, readonly string[]> = {
  "tp of the player": [`tp @s ${at(-2.5, 1, 2.5)}`],
  "tp of the pig": [`tp ${one("pig")} ${at(-2.5, 1, 2.5)}`],
  "kill of the pig": [`kill ${one("pig")}`],
  "a change to creative and spectator": ["gamemode creative", "gamemode spectator"],
  "shears on the saddle by command": [`item replace entity ${one("pig")} saddle with air`],
  // Last, since its player stays dead.
  "kill of the player": ["gamerule immediate_respawn false", "kill @s"],
}

for (const [name, commands] of Object.entries(AS_A_RIDER)) {
  test(`riding: a player on a pig, ${name}`, async (context) => {
    const { scene, player, step, check } = context
    await stable(context)
    const pig = await scene.spawn("pig", "2.5 1 0.5", `{NoAI:1b,${SADDLED}}`)
    await step(1)
    await player.interact(pig)
    await step(3)
    check("answers", await answers(context, commands))
    await step(3)
    check("placed at once", await places(context))
    // The dead leave only after their fall. How long a dead player stays depends on the real clock.
    if (name !== "kill of the player") {
      await step(25)
      check("placed", await places(context))
      check("the player", await data(context, "Tester", "RootVehicle.Entity.id", "Pos"))
    }
    check("seen", rides(player))
    if (name !== "kill of the player") await getOff(context)
  })
}
