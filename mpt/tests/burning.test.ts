import { test, type Context } from "mpt"
import { flames, hits, sounds, survive } from "./data/condition.ts"

const START = "0.5 1 0.5"
const HEAT = "3.5 1 0.5"
const OUT = /extinguish|burn/

type Doing = Pick<Context, "scene">

const ground = ({ scene }: Doing) => scene.floor("netherrack", { size: 13 })

function report({ player, check }: Pick<Context, "player" | "check">, entity?: string): void {
  check("hits", hits(player, entity))
  check("flames", flames(player, entity))
  check("health", player.saw("health").filter(({ tick }) => tick > 2).map(({ tick, health }) => `${tick} ${health}`))
  check("sounds", sounds(player, OUT))
}

for (const [name, ticks] of [["a moment too short to burn", 18], ["until he burns", 19]] as const) {
  test(`player: stands in fire (${name})`, async (context) => {
    const { scene, player, step } = context
    await ground(context)
    await scene.place({ "3 1 0": "fire" })
    await survive(player, step, START)
    await player.moveTo(HEAT, { ground: true })
    await step(ticks)
    await player.moveTo("6.5 1 0.5", { ground: true })
    await step(180)
    report(context)
  })
}

test("player: burns longer after a long time in fire", { repeat: 20 }, async ({ scene, player, step, check }) => {
  await scene.floor("netherrack", { size: 13 })
  await scene.place({ "3 1 0": "fire" })
  await survive(player, step, START)
  await player.command("effect give @s resistance infinite 4")
  await player.moveTo(HEAT, { ground: true })
  await step(120)
  await player.moveTo("6.5 1 0.5", { ground: true })
  await step(300)
  const [start, end] = flames(player).map((line) => Number(line.split(" ")[0]))
  check("ticks in flames", end! - start!)
})

for (const [name, block] of [
  ["fire", "fire"], ["soul fire", "soul_fire"], ["campfire", "campfire"], ["soul campfire", "soul_campfire"], ["campfire that is out", "campfire[lit=false]"],
  ["lava cauldron", "lava_cauldron"],
] as const) {
  test(`player: stands in heat for a moment (${name})`, async (context) => {
    const { scene, player, step } = context
    await ground(context)
    await scene.place({ "3 1 0": block, ...(name === "soul fire" && { "3 0 0": "soul_sand" }) })
    await survive(player, step, START)
    if (name === "lava cauldron") await player.moveTo("3.5 2.5 0.5")
    await player.moveTo(name === "lava cauldron" ? "3.5 1.3 0.5" : name.includes("campfire") ? "3.5 1.4375 0.5" : HEAT, { ground: true })
    await step(12)
    if (name === "lava cauldron") for (const above of ["3.5 2.5 0.5", "6.5 2.5 0.5"]) await player.moveTo(above)
    await player.moveTo("6.5 1 0.5", { ground: true })
    await step(40)
    report(context)
  })
}

for (const [name, ticks] of [["one tick", 1], ["half a second", 12]] as const) {
  test(`player: touches lava (${name})`, async (context) => {
    const { scene, player, step } = context
    await ground(context)
    await scene.place({ "3 0 0": "lava", "3 -1 0": "stone" })
    await survive(player, step, START)
    await player.moveTo("3.5 0.5 0.5")
    await step(ticks)
    await player.moveTo("6.5 1 0.5", { ground: true })
    await step(330)
    report(context)
  })
}

for (const [name, ...before] of [
  ["creative", "gamemode creative"], ["Fire Resistance", "effect give @s fire_resistance infinite"], ["fire_damage off", "gamerule fire_damage false"],
] as const) {
  test(`player: goes through lava and stands in fire (${name})`, async (context) => {
    const { scene, player, step } = context
    await ground(context)
    await scene.place({ "3 0 0": "lava", "3 -1 0": "stone", "5 1 0": "fire" })
    await survive(player, step, START)
    for (const command of before) await player.command(command)
    await step(1)
    await player.moveTo("3.5 0.5 0.5")
    await step(3)
    await player.moveTo("5.5 1 0.5", { ground: true })
    await step(30)
    await player.moveTo(START, { ground: true })
    await step(30)
    report(context)
  })
}

for (const [name, pieces, level] of [
  ["one piece, level 1", ["feet"], 1], ["one piece, level 4", ["feet"], 4], ["two pieces, level 3", ["feet", "legs"], 3], ["two pieces, level 4", ["feet", "legs"], 4],
] as const) {
  test(`player: Fire Protection makes flames shorter (${name})`, async (context) => {
    const { scene, player, step } = context
    await ground(context)
    await scene.place({ "3 0 0": "lava", "3 -1 0": "stone" })
    for (const piece of pieces) {
      await player.give(`golden_${piece === "feet" ? "boots" : "leggings"}[enchantments={fire_protection:${level}}]`, 1, { slot: `armor.${piece}` })
    }
    await survive(player, step, START)
    await player.moveTo("3.5 0.5 0.5")
    await step(1)
    await player.moveTo("6.5 1 0.5", { ground: true })
    await step(280)
    report(context)
  })
}

for (const [name, block, sneaks, boots] of [
  ["standing", "magma_block", false, ""], ["sneaking", "magma_block", true, ""], ["Frost Walker", "magma_block", false, "frost_walker"],
  ["Fire Protection", "magma_block", false, "fire_protection"], ["campfire, sneaking", "campfire", true, ""], ["campfire, Frost Walker", "campfire", false, "frost_walker"],
] as const) {
  test(`player: on something hot (${name})`, async (context) => {
    const { scene, player, step } = context
    await ground(context)
    const campfire = block === "campfire"
    await scene.place({ [campfire ? "3 1 0" : "3 0 0"]: block })
    if (boots) await player.give(`iron_boots[enchantments={${boots}:1}]`, 1, { slot: "armor.feet" })
    await survive(player, step, START)
    if (sneaks) await player.sneak()
    await player.moveTo(campfire ? "3.5 1.4375 0.5" : HEAT, { ground: true })
    await step(25)
    report(context)
  })
}

for (const [name, block, extra] of [
  ["water", "water", {}], ["flowing water", "water[level=7]", {}], ["water cauldron", "water_cauldron[level=2]", {}],
  ["powder snow cauldron", "powder_snow_cauldron[level=2]", {}], ["powder snow", "powder_snow", {}], ["waterlogged slab", "oak_slab[waterlogged=true]", {}],
] as const) {
  test(`player: puts out his flames (${name})`, async (context) => {
    const { scene, player, step, check } = context
    await ground(context)
    const walls = { "5 1 0": "stone", "7 1 0": "stone", "6 1 1": "stone", "6 1 -1": "stone" }
    await scene.place({ "3 0 0": "lava", "3 -1 0": "stone", ...walls, "6 1 0": block, ...extra })
    await survive(player, step, START)
    await player.moveTo("3.5 0.5 0.5")
    await step(1)
    await player.moveTo("6.5 3 0.5")
    await step(11)
    await player.moveTo(`6.5 ${{ "waterlogged slab": 1.5, "flowing water": 1 }[name as string] ?? 1.3} 0.5`)
    await step(5)
    check("the block", player.block("6 1 0"))
    report(context)
  })
}

test("player: rain puts out his flames, but not under a roof", async (context) => {
  const { scene, player, step } = context
  await ground(context)
  await scene.place({ "3 0 0": "lava", "3 -1 0": "stone", "3 5 0": "stone", "3 5 1": "stone", "3 5 2": "stone", "0 5 0": "stone" })
  await survive(player, step, START)
  await player.command("weather rain 1d")
  await step(40)
  await player.moveTo("3.5 0.5 0.5")
  await step(1)
  await player.moveTo("3.5 1 2.5", { ground: true })
  await step(30)
  await player.moveTo("3.5 1 4.5", { ground: true })
  await step(10)
  report(context)
})

const COW = "{NoAI:1b,attributes:[{id:max_health,base:100}],Health:100f}"

for (const [name, block] of [["fire", "fire"], ["soul fire", "soul_fire"], ["lava", "lava"], ["campfire", "campfire"], ["magma", "magma_block"]] as const) {
  test(`cow: in heat, then not any more (${name})`, async (context) => {
    const { scene, player, step } = context
    await ground(context)
    const below = name === "magma"
    await scene.place({ [below ? "3 0 0" : "3 1 0"]: block, ...(name === "soul fire" && { "3 0 0": "soul_sand" }), ...(name === "lava" && { "2 1 0": "stone", "4 1 0": "stone", "3 1 1": "stone", "3 1 -1": "stone" }) })
    const cow = await scene.spawn("cow", "3.5 1 0.5", below ? COW.replace("NoAI:1b,attributes:[", "attributes:[{id:movement_speed,base:0},") : COW)
    await step(25)
    await player.command(below ? "setblock 4 64 1 stone" : "setblock 4 65 1 air")
    await step(name === "lava" ? 320 : 180)
    report(context, cow)
  })
}

for (const [name, type, data] of [
  ["blaze", "blaze", ""], ["snow golem", "snow_golem", ""], ["strider", "strider", ""], ["cow", "cow", ""], ["zombie", "zombie", ""],
] as const) {
  test(`mob: stands in water (${name})`, async (context) => {
    const { scene, step } = context
    await ground(context)
    await scene.place({ "3 1 0": "water", "2 1 0": "stone", "4 1 0": "stone", "3 1 1": "stone", "3 1 -1": "stone" })
    const mob = await scene.spawn(type, "3.5 1 0.5", `{NoAI:1b${data}}`)
    await step(35)
    report(context, mob)
  })
}

for (const [name, item, blocks, data] of [
  ["fire", "stick", { "3 1 0": "fire" }, ""], ["soul fire", "stick", { "3 0 0": "soul_sand", "3 1 0": "soul_fire" }, ""],
  ["netherite in fire", "netherite_scrap", { "3 1 0": "fire" }, ""], ["campfire", "stick", { "3 1 0": "campfire" }, ""],
  ["magma", "stick", { "3 0 0": "magma_block" }, ""], ["burning", "stick", {}, ",Fire:200s"], ["burning netherite", "netherite_scrap", {}, ",Fire:200s"],
  ["burning in water", "stick", { "3 1 0": "water", "2 1 0": "stone", "4 1 0": "stone", "3 1 1": "stone", "3 1 -1": "stone" }, ",Fire:200s"],
] as const) {
  test(`item: in heat (${name})`, async (context) => {
    const { scene, player, step, check } = context
    await ground(context)
    await scene.place(blocks)
    await scene.spawn("item", name === "campfire" ? "3.5 1.5 0.5" : "3.5 1 0.5", `{Item:{id:"${item}",count:1},PickupDelay:32767${data}}`)
    await step(130)
    check("what became of it", player.saw("entity").flatMap((seen) => (seen.entity === "item" && (seen.change === "appear" || seen.change === "disappear") ? [`${seen.tick} ${seen.change}`] : [])))
    report(context, "item")
  })
}

for (const [name, type] of [["cow", "cow"], ["creeper", "creeper"]] as const) {
  test(`mob: struck by lightning (${name})`, async (context) => {
    const { scene, player, step } = context
    await scene.floor("stone", { size: 13 })
    const mob = await scene.spawn(type, "3.5 1 0.5", "{NoAI:1b}")
    await player.command("gamerule fire_spread_radius_around_player 0")
    await step(5)
    await player.command("summon lightning_bolt 4.5 65 1.5")
    await step(60)
    // How often it flashes is chance.
    context.check("the first hit", hits(player, mob)[0])
    context.check("flames", flames(player, mob))
  })
}

for (const [name, helmet] of [["bare head", ""], ["helmet", ",equipment:{head:{id:iron_helmet,count:1}}"]] as const) {
  test(`zombie: burns in the sun (${name})`, { repeat: 20 }, async ({ scene, player, step, check }) => {
    await scene.floor("stone", { size: 13 })
    const zombie = await scene.spawn("zombie", "3.5 1 0.5", `{NoAI:1b${helmet}}`)
    await step(100)
    check("ticks until it burns", Number(flames(player, zombie)[0]?.split(" ")[0] ?? 1000))
    const worn = player.entity(zombie)?.equipment.head?.match(/damage=(\d+)/)?.[1]
    check("wear of the helmet", Number(worn ?? 0))
  })
}

for (const [name, level] of [["Fire Aspect 1", 1], ["Fire Aspect 2", 2]] as const) {
  test(`player: a sword sets a cow on fire (${name})`, async (context) => {
    const { scene, player, step } = context
    await ground(context)
    const cow = await scene.spawn("cow", "2.5 1 0.5", COW)
    await player.hold(`wooden_sword[enchantments={fire_aspect:${level}}]`)
    await step(20)
    await player.attack(cow)
    await step(200)
    report(context, cow)
  })
}

test("arrow: a burning one sets a cow on fire for 5 seconds", async (context) => {
  const { scene, step } = context
  await ground(context)
  const cow = await scene.spawn("cow", "3.5 1 0.5", COW)
  await scene.spawn("arrow", "3.5 4 0.5", "{Motion:[0d,-1d,0d],Fire:2000s,damage:0.5d}")
  await step(130)
  report(context, cow)
})

for (const block of ["fire", "soul_fire"]) {
  test(`item: ${block.replace("_", " ")} does not hurt it while it comes out of a block`, async ({ scene, server, player, step, check }) => {
    const ground = block === "fire" ? "netherrack" : "soul_sand"
    const solid = [0, 1, 2].flatMap((y) => [-1, 0, 1].flatMap((z) => [1, 2, 3, 4, 5, 6].map((x) => [`${x} ${y} ${z}`, y === 0 ? ground : "stone"])))
    await scene.place({ ...Object.fromEntries(solid), "3 1 0": block, "4 1 0": block, "5 1 0": block })
    await player.moveTo("0.5 8 0.5")
    await player.moveTo("0.5 12 0.5")
    const seen: Record<string, string> = {}
    for (const x of [3.05, 3.08, 3.11, 3.4]) {
      await player.command(`summon item ${1 + x} 65.5 1.5 {Item:{id:"stone",count:1}}`)
      const each: number[] = []
      for (let tick = 0; tick < 6; tick++) {
        await step()
        each.push((await server.entities("item")).length)
      }
      seen[x] = each.join(" ")
      await player.command("kill @e[type=item]")
      await step()
    }
    check("left after each tick", seen)
    check("flames", flames(player, "item"))
  })
}

for (const [kind, data] of [["item", 'Item:{id:"stone",count:1}'], ["experience_orb", "Value:3s"]] as const) {
  for (const over of ["air", "lava"]) {
    test(`lava cauldron: ${kind.replace("_", " ")} in it, with ${over} above`, async ({ scene, server, player, step, check }) => {
      await scene.floor("stone", { size: 7 })
      const walls = Object.fromEntries(["1 2 0", "3 2 0", "2 2 -1", "2 2 1"].map((pos) => [pos, "glass"]))
      await scene.place({ "2 1 0": "lava_cauldron", ...walls, ...(over === "lava" && { "2 2 0": over }) })
      await player.moveTo("0.5 8 0.5")
      await player.moveTo("0.5 12 0.5")
      const seen: Record<string, string> = {}
      for (const [y, motion] of [[1.3, 0], [1.6, 0], [1.7, 0], [1.8, 0], [1.9, 0], [1.95, 0], [2, 0], [2.3, 0], [2.3, -1]]) {
        const before = sounds(player, OUT).length
        await player.command(`summon ${kind} 3.5 ${64 + y!} 1.5 {${data},Motion:[0d,${motion}d,0d]}`)
        const each: string[] = []
        for (let tick = 0; tick < 5; tick++) {
          await step()
          each.push(`${(await server.entities(kind)).length} left, ${sounds(player, OUT).length - before} sounds`)
        }
        seen[`${y}, ${motion}`] = each.join("; ")
        await player.command(`kill @e[type=${kind}]`)
        await step()
      }
      check("each tick", seen)
    })
  }
}
