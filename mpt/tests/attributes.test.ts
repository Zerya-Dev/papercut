import { test } from "mpt"
import { answers } from "./data/answers.ts"

const players = ["Alice", "Bob"] as const

const OF_PLAYERS =
  "air_drag_modifier armor armor_toughness attack_damage attack_knockback attack_speed below_name_distance block_break_speed block_interaction_range bounciness burning_time camera_distance entity_interaction_range explosion_knockback_resistance fall_damage_multiplier friction_modifier gravity jump_strength knockback_resistance luck max_absorption max_health mining_efficiency movement_efficiency movement_speed name_tag_distance oxygen_bonus safe_fall_distance scale sneaking_speed step_height submerged_mining_speed sweeping_damage_ratio water_movement_efficiency waypoint_receive_range waypoint_transmit_range".split(" ")
const NOT_OF_PLAYERS = ["flying_speed", "follow_range", "spawn_reinforcements", "tempt_range"]

const of = (attribute: string, ...forms: string[]): string[] => forms.map((form) => `attribute @s ${attribute} ${form}`)

test("attribute: defaults of a player", async (context) => {
  await context.player.command("gamemode survival")
  await context.step(2)
  context.check("answers", await answers(context, [...OF_PLAYERS, ...NOT_OF_PLAYERS].flatMap((name) => of(name, "get"))))
})

const EXTREMES = {
  "first half": OF_PLAYERS.slice(0, 18),
  "second half": OF_PLAYERS.slice(18).filter((name) => name !== "scale"),
  // Changes the size of the player, which not every server knows.
  scale: ["scale"],
}

for (const [name, attributes] of Object.entries(EXTREMES)) {
  test(`attribute: only the value is limited (${name})`, async (context) => {
    const forms = ["base set -100000000", "get", "base set 100000000", "base get", "get", "base reset"]
    context.check("answers", await answers(context, attributes.flatMap((attribute) => of(attribute, ...forms)), name === "scale"))
  })
}

test("attribute: scales, setting and resetting", async (context) => {
  const all = [
    ...of("movement_speed", "get 1000", "get -1", "base get 1000"),
    ...of("minecraft:max_health", "base set 30", "base set 30", "get", "base reset", "base reset", "base set 12.3456789", "get", "base reset"),
  ]
  context.check("answers", await answers(context, all))
})

test("attribute: modifiers", async (context) => {
  const modifiers = [
    "modifier add a:one 4 add_value",
    "modifier add a:one 5 add_multiplied_base",
    "modifier add two 0.5 add_multiplied_base",
    "modifier add a:three 0.1 add_multiplied_total",
    "modifier add a:four 0.5 add_multiplied_total",
    "modifier add a:five 0.25 add_multiplied_base",
    "get",
    "base get",
    "modifier value get two 10",
    "modifier remove two",
    "modifier remove two",
    "modifier value get two",
    "get",
  ]
  const names = ["a:one", "a:three", "a:four", "a:five"]
  context.check("answers", await answers(context, of("max_health", ...modifiers, ...names.map((name) => `modifier remove ${name}`), "get")))
})

test("attribute: what is refused", async (context) => {
  await context.scene.spawn("item", "6 1 0", '{Item:{id:"minecraft:stick",count:1},PickupDelay:1000s}')
  const all = [
    ...of("nothing", "get"),
    ...of("Max", "get"),
    ...of("max_health", "", "get x", "base", "base set", "base set 1e300", "modifier value get a:none", "modifier remove a:none"),
    ...of("max_health", "modifier add a:bad 1", "modifier add a:bad 1 wrong", "modifier add A:bad 1 add_value"),
    ...of("follow_range", "base get", "base set 1", "base reset", "modifier add a:b 1 add_value", "modifier remove a:b", "modifier value get a:b"),
    "attribute Nobody max_health get",
    "attribute @a max_health get",
    "attribute @e[type=pig,limit=1] max_health get",
    "attribute @e[type=item,limit=1] max_health get",
    "attribute @e[type=item,limit=1] max_health base set 3",
  ]
  context.check("answers", await answers(context, all))
})

test("attribute: health falls with its limit", async ({ player, step, check }) => {
  const health: (number | undefined)[] = []
  await player.command("gamemode survival")
  await step(2)
  for (const change of ["modifier add a:one 4 add_value", "base set 8", "modifier remove a:one", "base reset"]) {
    await player.command(`attribute @s max_health ${change}`)
    await step(3)
    health.push(player.health)
  }
  check("health", health)
})

test("attribute: after death the base stays and modifiers go", async (context) => {
  const { scene, player, step, check } = context
  await scene.floor("stone", { size: 5 })
  await player.command("gamemode survival")
  await step(2)
  await player.command("attribute @s max_health base set 30")
  await player.command("attribute @s max_health modifier add a:one 4 add_value")
  await player.command("effect give @s haste infinite 3")
  await step(2)
  await player.command("kill @s")
  await step(3)
  await player.respawn()
  await step(3)
  const reads = [...of("max_health", "base get", "get"), ...of("attack_speed", "get"), "effect clear @s haste", ...of("max_health", "base reset")]
  check("answers", await answers(context, reads))
})

const HASTE = "effect give @s haste"

test("effect: haste given over haste", async (context) => {
  const attack = "attribute @s attack_speed get"
  const over = [HASTE, `${HASTE} 10`, `${HASTE} 60`, `${HASTE} 5 2`, attack, `${HASTE} 100 0`, `${HASTE} 10 2 true`, `${HASTE} infinite 255 true`]
  const all = [...over, `${HASTE} infinite 255 true`, `${HASTE} infinite 255 false`, attack, `${HASTE} 5 255 false`, "effect clear @s haste", "effect clear @s haste", attack]
  context.check("answers", await answers(context, all))
})

test("effect: a weaker one goes on after a stronger one", async (context) => {
  const { player, step, check } = context
  const attack = "attribute @s attack_speed get"
  await player.command(`${HASTE} 3 0`)
  await step(6)
  await player.command(`${HASTE} 1 4`)
  const [strong] = await answers(context, [attack])
  await step(22)
  const [weak] = await answers(context, [attack])
  await step(34)
  const [none] = await answers(context, [attack])
  check("attack speed", { strong: strong!, weak: weak!, none: none! })
})

test("effect: on several and what is refused", { players }, async (context) => {
  await context.scene.spawn("item", "6 1 0", '{Item:{id:"minecraft:stick",count:1},PickupDelay:1000s}')
  const all = [
    "effect give @a haste 5",
    "effect clear Bob haste",
    "effect give @a haste 5",
    "effect clear @a haste",
    "effect clear @a haste",
    "effect give @a haste 9",
    "effect clear @a",
    "effect clear @a",
    "effect clear",
    "effect give @e[type=item] haste",
    "effect clear @e[type=item]",
    "effect give @e[type=pig] haste",
    "effect give @s nothing",
    "effect give @s #minecraft:none",
    `${HASTE} 0`,
    `${HASTE} 1000001`,
    `${HASTE} 10 256`,
    `${HASTE} 10 -1`,
    `${HASTE} 10 1 maybe`,
    "effect give @s",
  ]
  context.check("answers", await answers(context, all))
})

for (const [name, amplifier] of [["without haste", undefined], ["haste 0", 0], ["haste 4", 4], ["haste 255", 255]] as const) {
  test(`haste: stone broken by hand (${name})`, { players }, async ({ scene, player, step, check }) => {
    await scene.floor("stone", { size: 5 })
    await scene.place({ "2 1 0": "stone" })
    await player.command("gamemode survival")
    await player.moveTo("0.5 1 0.5", { ground: true })
    if (amplifier !== undefined) await player.command(`${HASTE} infinite ${amplifier} true`)
    await step(2)
    await player.break("2 1 0", "start")
    await step()
    // The server goes on alone when it hears "stop" too early.
    await player.break("2 1 0", "stop")
    let ticks = 1
    for (; player.block("2 1 0") !== "air" && ticks < 170; ticks++) await step()
    check("ticks", ticks)
  })
}
