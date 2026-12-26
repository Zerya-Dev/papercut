import { test, type Context, type Player } from "mpt"
import { answers } from "./data/answers.ts"

const ORB = "experience_orb"

/** The bar, the level and all points of the player's life, each time the server told them after the first step. */
const told = (player: Player) => player.saw("experience").flatMap(({ tick, bar, level, points }) => (tick > 1 ? [{ tick, bar, level, points }] : []))

const points = (player: Player): number => player.saw("experience").at(-1)?.points ?? 0

const worth = (player: Player) => player.entities(ORB).map((orb) => orb.points)

const taken = (player: Player) => player.saw("entity").flatMap((probe) => (probe.change === "taken" ? [{ tick: probe.tick, orb: probe.entity, by: probe.by }] : []))

/** What a player beside the orbs gets from them. Two equal ones may appear as one, so their number says little. */
async function gained({ player, until, step }: Context, act: () => Promise<void>): Promise<number> {
  const before = points(player)
  await act()
  await step()
  await until(() => player.entities(ORB).length === 0, { max: 200 })
  return points(player) - before
}

/** Where every orb is after each tick, with all digits. */
async function follow({ server, step }: Context, ticks: number): Promise<Record<string, string>> {
  const way: Record<string, string> = {}
  for (let tick = 1; tick <= ticks; tick++) {
    await step()
    way[tick] = (await server.entities(ORB)).map(({ pos, velocity }) => `${pos.join(" ")} moves ${velocity!.join(" ")}`).join(", ") || "gone"
  }
  return way
}

/** Too far from the scene for any orb in it. */
const AWAY = "0.5 12 0.5"

test("experience: points and levels by command", async (context) => {
  const { player, check } = context
  const amounts = ["add @s 6", "add @s 1", "add @s 9", "add @s 341", "add @s 1000", "add @s -1", "add @s -500", "add @s 3 levels", "add @s -2 levels",
    "set @s 5 points", "set @s 40 levels", "set @s 201", "set @s 202", "add @s 1", "add @s 0", "set @s 40 levels", "add @s -3 levels", "add @s -100 levels", "add @s 10", "add @s -1000"]
  const read: Record<string, string> = {}
  for (const [index, amount] of amounts.entries()) {
    const all = await answers(context, [`experience ${amount}`, "experience query @s points", "experience query @s levels"], true)
    read[`${index + 1}. ${amount}`] = all.map((line) => line.replace(/^.* -> /, "")).join(", ")
  }
  check("answers", read)
  check("what the player was told", told(player))
})

test("experience: points that the bar cannot hold exactly", async (context) => {
  const { player, step, check } = context
  const read: Record<string, string> = {}
  for (const [level, set] of [[8, 7], [15, 6], [17, 32], [24, 1], [24, 3], [26, 14]] as const) {
    await player.command(`experience set @s ${level} levels`)
    read[`${set} of level ${level}`] = (await answers(context, [`experience set @s ${set} points`, "experience query @s points"], true))[1]!
  }
  await player.command("experience set @s 0 levels")
  await player.command("experience set @s 0 points")
  for (let point = 1; point <= 91; point++) await player.command("experience add @s 1")
  await step()
  read["91 times one point"] = (await answers(context, ["experience query @s points", "experience query @s levels"], true)).join(", ")
  check("answers", read)
})

test("experience: the largest number of points", async (context) => {
  const { player, check } = context
  check("answers", await answers(context, [
    "experience add @s 2147483647", "experience query @s levels", "experience add @s 1", "experience add @s 2147483647 levels", "experience query @s levels",
    "experience add @s -2147483648 levels", "experience query @s levels",
  ], true))
  check("what the player was told", told(player))
})

test("experience: for several players", { players: ["Alice", "Bob"] }, async (context) => {
  const { player, check } = context
  await player.command("experience set Alice 10 levels")
  check("answers", await answers(context, [
    "experience add @a 5 points", "experience set @a 20 points", "experience set @a 26 points", "experience set @a 27 points", "experience set @a 3 levels", "xp add @a 1",
    "experience query @a points", "experience add @e[type=cow] 1", "experience set @s -1",
  ], true))
  check("Alice", told(context.players.Alice))
  check("Bob", told(context.players.Bob))
})

test("experience: the sound of every fifth level", { players: ["Alice", "Bob"] }, async (context) => {
  const { player, step, check } = context
  for (const amount of ["4 levels", "1 levels", "5 levels", "-5 levels"]) {
    await player.command(`experience add @s ${amount}`)
    await step(60)
  }
  for (const amount of ["5 levels", "3 levels", "22 levels", "10 levels"]) {
    await player.command(`experience add @s ${amount}`)
    await step(110)
  }
  await player.command("experience set @s 0 levels")
  await player.command("experience add @s 55 points")
  await step(2)
  check("sounds", context.players.Bob.saw("sound").filter(({ sound }) => sound.includes("levelup")))
})

for (const [name, levels] of [["none", 0], ["three levels", 3], ["fourteen levels", 14], ["thirty levels", 30]] as const) {
  test(`experience: a player dies (${name})`, { players: ["Alice", "Bob"] }, async ({ scene, players: { Alice, Bob }, step, check }) => {
    await scene.floor("stone", { size: 9 })
    await Bob.command("tp @s 1.5 78 1.5")
    await Alice.command("gamemode survival")
    await Alice.moveTo("0.5 1 0.5", { ground: true })
    await Alice.command(`experience set @s ${levels} levels`)
    await Alice.command("experience set @s 5 points")
    await step(2)
    await Alice.command("kill @s")
    await step()
    check("orbs", worth(Bob))
    await Alice.command(`kill @e[type=${ORB}]`)
    await Alice.respawn()
    await step(3)
    check("what the player was told", told(Alice))
  })
}

test("experience: a player dies and keeps it", async (context) => {
  const { scene, player, step, check } = context
  await scene.floor("stone", { size: 9 })
  await player.command("gamerule keep_inventory true")
  await player.command("gamemode survival")
  await player.moveTo("0.5 1 0.5", { ground: true })
  await player.command("experience add @s 100")
  await step(2)
  await player.command("kill @s")
  await step()
  check("orbs", worth(player))
  await player.respawn()
  await step(3)
  check("what the player was told", told(player))
  await player.command("gamerule keep_inventory false")
})

for (const [name, between] of [["and comes back as one", undefined], ["and comes back alive", "gamemode survival"]] as const) {
  test(`experience: a spectator is killed (${name})`, async (context) => {
    const { scene, player, step, check } = context
    await scene.floor("stone", { size: 9 })
    await player.moveTo("0.5 1 0.5", { ground: true })
    await player.command("give @s diamond 3")
    await player.command("experience set @s 12 levels")
    await player.command("gamemode spectator")
    await step(2)
    await player.command("kill @s")
    await step()
    check("on the ground", player.entities().filter(({ type }) => type !== "player").map(({ type }) => type))
    if (between) await player.command(between)
    await step()
    await player.respawn()
    await step(3)
    check("what is left", { items: player.inventory, told: told(player), level: await answers(context, ["experience query @s levels"], true) })
  })
}

test("experience: a survivor is killed and comes back as a spectator", async (context) => {
  const { scene, player, step, check } = context
  await scene.floor("stone", { size: 9 })
  await player.moveTo("0.5 1 0.5", { ground: true })
  await player.command("gamemode survival")
  await player.command("experience set @s 12 levels")
  await step(2)
  await player.command("kill @s")
  await step()
  await player.command("gamemode spectator")
  await step()
  await player.respawn()
  await step(3)
  check("what is left", { told: told(player), level: await answers(context, ["experience query @s levels"], true) })
})

test("experience: kept while the player is away", async (context) => {
  const { player, server, step, check } = context
  const saved = async () => (await answers(context, ["XpLevel", "XpTotal", "XpP"].map((field) => `data get entity @s ${field}`), true))
  await player.command("experience add @s 100")
  await player.command("experience add @s 2 levels")
  await step()
  check("before", await saved())
  await player.leave()
  await step(3)
  await player.join()
  await step()
  check("after joining again", await saved())
  await server.restart()
  await player.join()
  await step()
  check("after a restart", await saved())
  check("what the player was told", told(player).map(({ bar, level, points }) => ({ bar, level, points })))
})

for (const [name, pos, blocks, data] of [
  ["falls on stone", "2.5 4 2.5", {}, "{Value:3s}"], ["is thrown over stone", "0.5 1.5 0.5", {}, "{Value:3s,Motion:[0.3d,0.3d,0.05d]}"],
  ["is thrown over ice", "0.5 1.5 0.5", { "1 0 0": "packed_ice", "2 0 0": "packed_ice", "3 0 0": "packed_ice", "4 0 0": "packed_ice" }, "{Value:3s,Motion:[0.3d,0.0d,0.05d]}"],
  ["is thrown over slime", "0.5 1.5 0.5", { "1 0 0": "slime_block", "2 0 0": "slime_block", "3 0 0": "slime_block", "4 0 0": "slime_block" }, "{Value:3s,Motion:[0.2d,0.2d,0.0d]}"],
  ["against a wall", "0.5 1 0.5", { "2 1 0": "stone" }, "{Value:3s,Motion:[0.4d,0.1d,0.1d]}"],
  ["in water", "2.5 1 2.5", { "2 1 2": "water", "2 2 2": "water", "1 1 2": "glass", "3 1 2": "glass", "2 1 1": "glass", "2 1 3": "glass", "1 2 2": "glass", "3 2 2": "glass", "2 2 1": "glass", "2 2 3": "glass" }, "{Value:3s}"],
  ["in a stream", "2.5 1 0.5", Object.fromEntries([0, 1, 2, 3, 4, 5, 6, 7].flatMap((x) => [[`${x} 1 0`, `water[level=${x}]`], [`${x} 1 -1`, "glass"], [`${x} 1 1`, "glass"]]).concat([["-1 1 0", "glass"], ["8 1 0", "glass"]])), "{Value:3s}"],
  ["without gravity", "2.5 2.5 2.5", {}, "{Value:3s,NoGravity:1b,Motion:[0.1d,0.0d,0.05d]}"], ["without gravity, down to stone", "2.5 1.5 2.5", {}, "{Value:3s,NoGravity:1b,Motion:[0.1d,-0.3d,0d]}"],
  ["without gravity, down to slime", "2.5 1.5 2.5", { "2 0 2": "slime_block" }, "{Value:3s,NoGravity:1b,Motion:[0d,-0.3d,0d]}"],
  ["in a block with a free side", "2.3 1.2 2.5", { "2 1 2": "stone", "2 2 2": "stone", "3 1 2": "stone", "2 1 1": "stone", "2 1 3": "stone" }, "{Value:3s}"],
] as const) {
  test(`experience orb: nobody is near (${name})`, async (context) => {
    const { scene, player, check } = context
    await scene.floor("stone", { size: 13 })
    await scene.place({ ...blocks })
    await player.moveTo("0.5 8 0.5")
    await player.moveTo(AWAY)
    await scene.spawn(ORB, pos, data, { seed: "42" })
    check("the way", await follow(context, 45))
  })
}

for (const [name, pos] of [["nearly eight blocks away", "8.4 1 0.5"], ["beside", "3.5 1 2.5"], ["above", "0.5 6 0.5"]] as const) {
  test(`experience orb: flies to a player (${name})`, async (context) => {
    const { scene, player, check } = context
    await scene.floor("stone", { size: 21 })
    await player.moveTo("0.5 1 0.5", { ground: true })
    await scene.spawn(ORB, pos, "{Value:3s}")
    check("the way", await follow(context, 40))
    check("taken", taken(player))
    check("what the player was told", told(player))
  })
}

test("experience orb: flies to the nearest player who is no spectator", { players: ["Alice", "Bob", "Carol"] }, async (context) => {
  const { scene, players: { Alice, Bob, Carol }, step, check } = context
  await scene.floor("stone", { size: 21 })
  await Alice.moveTo("6.5 1 0.5", { ground: true })
  await Bob.moveTo("-4.5 1 0.5", { ground: true })
  await Carol.command("gamemode spectator @s")
  await Carol.moveTo("1.5 1 0.5")
  await step()
  await scene.spawn(ORB, "1.5 1 0.5", "{Value:3s}")
  check("to the nearest", await follow(context, 10))
  await Alice.moveTo("8.5 1 6.5", { ground: true })
  check("to the other one", await follow(context, 10))
})

test("experience orb: strange values", async (context) => {
  const { scene, player, step, check } = context
  await scene.floor("stone", { size: 9 })
  await player.moveTo("0.5 1 0.5", { ground: true })
  const seen: Record<string, unknown> = {}
  for (const data of ["Value:-1s", "Value:-20s", "Value:-32768s", "Value:0s", "Value:32767s", "Value:40000", "Value:65541", "Value:3.9f", "Value:-3.1d", "Value:1e30d", "Value:5s,Count:0", "Value:5s,Count:-3", "Value:5s,Count:3", "Value:5s,Age:71526"]) {
    await player.command("experience set @s 0 levels")
    await player.command("experience set @s 0 points")
    await player.command("experience add @s 50")
    await step()
    const [before, sounds] = [player.saw("entity").length, player.saw("sound").length]
    await player.command(`summon experience_orb 1.5 65.5 1.5 {${data}}`)
    await step(12)
    seen[data] = {
      points: points(player), taken: player.saw("entity").slice(before).filter(({ change }) => change === "taken").length,
      sounds: player.saw("sound").slice(sounds).length, still: worth(player),
    }
    await player.command(`kill @e[type=${ORB}]`)
    await step(2)
  }
  check("after each", seen)
})

test("experience orb: one in two ticks", async ({ scene, player, step, check }) => {
  await scene.floor("stone", { size: 9 })
  await player.moveTo("0.5 1 0.5", { ground: true })
  await scene.spawn(ORB, "0.5 1 0.5", "{Value:7s,Count:3}")
  await scene.spawn(ORB, "0.5 1 0.5", "{Value:7s}")
  await scene.spawn(ORB, "0.5 1 0.5", "{Value:7s}")
  await step(12)
  check("ticks", taken(player).map(({ tick }) => tick))
  check("what the player was told", told(player))
  check("orbs left", worth(player))
})

test("experience orb: the edge of the reach", async ({ scene, player, step, check }) => {
  await scene.floor("stone", { size: 9 })
  await player.moveTo("0.5 1 0.5", { ground: true })
  const reached: Record<string, boolean> = {}
  for (const [name, pos] of [["to the side, near", "2.09 1 0.5"], ["to the side, far", "2.13 1 0.5"], ["above, near", "0.5 3.38 0.5"], ["above, far", "0.5 3.43 0.5"]] as const) {
    await scene.spawn(ORB, pos, "{Value:1s}")
    await step()
    reached[name] = worth(player).length === 0
    await player.command(`kill @e[type=${ORB}]`)
    await step(3)
  }
  check("taken at once", reached)
})

test("experience orb: equal ones become one", async (context) => {
  const { scene, player, step, check } = context
  await scene.floor("stone", { size: 9 })
  await player.moveTo("0.5 8 0.5")
  await player.moveTo(AWAY)
  for (let index = 0; index < 41; index++) await scene.spawn(ORB, "2.5 1 2.5", `{Value:3s,Age:${100 + index}s}`)
  await step(2)
  check("orbs", worth(player).length)
  check("the two that are one", await answers(context, [`data get entity @e[type=${ORB},nbt={Count:2},limit=1] Age`], true))
  for (let index = 0; index < 40; index++) await scene.spawn(ORB, "2.5 1 2.5", "{Value:7s}")
  await step(2)
  check("with 40 of another value", worth(player).length)
  await step(25)
  check("later", worth(player).length)
})

test("experience orb: gets old", async ({ scene, player, step, check }) => {
  await scene.floor("stone", { size: 9 })
  await player.moveTo("0.5 8 0.5")
  await player.moveTo(AWAY)
  const orb = await scene.spawn(ORB, "2.5 1 2.5", "{Value:3s,Age:5990s}")
  await step(15)
  check("the end", player.saw("entity").filter(({ entity, change }) => entity === orb && change === "disappear"))
})

for (const [name, block] of [["lava", "lava"], ["fire", "fire"], ["cactus", "cactus"], ["soul fire", "soul_fire"]] as const) {
  test(`experience orb: destroyed (${name})`, async ({ scene, player, step, check }) => {
    await scene.floor(name === "soul fire" ? "soul_sand" : name === "cactus" ? "sand" : "netherrack", { size: 9 })
    await scene.place({ "2 1 2": block, ...(name !== "cactus" && { "1 1 2": "glass", "2 1 1": "glass", "2 1 3": "glass", "3 1 2": "glass" }) })
    await player.moveTo("0.5 8 0.5")
    await player.moveTo(AWAY)
    const orb = await scene.spawn(ORB, name === "cactus" ? "2.5 2.5 2.5" : "2.5 1 2.5", "{Value:3s}")
    await step(30)
    check("the end", player.saw("entity").filter(({ entity, change }) => entity === orb && change === "disappear"))
    check("sounds", player.saw("sound").map(({ tick, sound }) => ({ tick, sound })))
  })
}

/** Lava throws an orb, but from the middle of a block never as far as the next one at its side. */
const IN_LAVA = [
  ...[1, 1.2, 1.29, 1.31, 1.4, 1.5, 1.6, 1.8, 2, 2.2, 2.3, 2.4, 2.6, 2.8, 2.88].map((y) => [y, "0d,0d,0d"] as const),
  ...[3, 3.2].flatMap((y) => ["0d,-0.3d,0d", "0d,-1d,0d", "0d,-2d,0d"].map((motion) => [y, motion] as const)),
]

for (const [kind, data] of [[ORB, "Value:3s"], ["item", 'Item:{id:"stone",count:1}']] as const) {
  test(`lava: every block of it hurts (${kind})`, async ({ scene, server, player, step, check }) => {
    const basin = Object.fromEntries([0, 1, 2, 3].flatMap((y) => Array.from({ length: 49 }, (_, i) => {
      const [x, z] = [i % 7, Math.floor(i / 7)]
      const isWall = y === 0 || x === 0 || x === 6 || z === 0 || z === 6
      return [`${x} ${y} ${z}`, isWall ? "glass" : y < 3 ? "lava" : "air"]
    })))
    await scene.place(basin)
    await player.moveTo("0.5 8 0.5")
    await player.moveTo(AWAY)
    const burns = () => player.saw("sound").filter(({ sound }) => sound === "entity.generic.burn").length
    const seen: Record<string, string> = {}
    for (const [y, motion] of IN_LAVA) {
      const before = burns()
      await player.command(`summon ${kind} 3.5 ${64 + y} 3.5 {${data},Motion:[${motion}]}`)
      const each: string[] = []
      for (let tick = 0; tick < 3; tick++) {
        await step()
        each.push(`${(await server.entities(kind)).length} left, ${burns() - before} sounds`)
      }
      seen[`${y}, ${motion}`] = each.join("; ")
      await player.command(`kill @e[type=${kind}]`)
      await step()
    }
    check("each tick", seen)
  })
}

test("lava: does not hurt an item while it comes out of a block", async ({ scene, server, player, step, check }) => {
  const stone = [0, 1, 2].flatMap((y) => [-1, 0, 1].flatMap((z) => [1, 2, 3, 4, 5, 6].map((x) => [`${x} ${y} ${z}`, "stone"])))
  await scene.place({ ...Object.fromEntries(stone), "3 1 0": "lava", "4 1 0": "lava", "5 1 0": "lava" })
  await player.moveTo("0.5 8 0.5")
  await player.moveTo(AWAY)
  const seen: Record<string, string> = {}
  for (const x of [3.05, 3.08, 3.11, 3.4]) {
    await player.command(`summon item ${1 + x} 65.5 1.5 {Item:{id:"stone",count:1}}`)
    const each: number[] = []
    for (let tick = 0; tick < 4; tick++) {
      await step()
      each.push((await server.entities("item")).length)
    }
    seen[x] = each.join(" ")
    await player.command("kill @e[type=item]")
    await step()
  }
  check("left after each tick", seen)
})

const FIXED = ["sculk", "sculk_sensor", "calibrated_sculk_sensor", "sculk_shrieker", "sculk_catalyst", "iron_ore", "deepslate_gold_ore", "copper_ore", "stone", "ancient_debris"] as const

test("experience: from blocks that always give the same", async (context) => {
  const { scene, player, step, check } = context
  await scene.floor("stone", { size: 9 })
  await player.command("gamerule block_drops true")
  await player.command("gamemode survival")
  await player.moveTo("0.5 1 0.5", { ground: true })
  const gave: Record<string, number> = {}
  const broken = async (how: string, block: string, act: () => Promise<void>) => {
    await player.command(`setblock 3 65 1 ${block}`)
    await step()
    gave[`${block}, ${how}`] = await gained(context, act)
    await player.command("kill @e[type=!player]")
    await step()
  }
  const dig = async () => {
    await player.break("2 1 0", "start")
    await step(12)
    await player.break("2 1 0", "stop")
  }
  for (const block of FIXED) await broken("by setblock", block, () => player.command("setblock 3 65 1 air destroy"))
  await player.command("give @s netherite_hoe[enchantments={efficiency:5}]")
  await broken("with a hoe", "sculk_catalyst", dig)
  await player.command("clear @s")
  await player.command("give @s netherite_hoe[enchantments={efficiency:5,silk_touch:1}]")
  await broken("with silk touch", "sculk_catalyst", dig)
  await player.command("clear @s")
  await player.command("give @s golden_pickaxe[enchantments={efficiency:5}]")
  await broken("with the wrong tool", "diamond_ore", dig)
  await player.command("gamemode creative")
  await broken("in creative mode", "sculk_catalyst", () => player.break("2 1 0"))
  await player.command("gamerule block_drops false")
  await broken("without drops", "sculk_catalyst", () => player.command("setblock 3 65 1 air destroy"))
  check("points", gave)
})

test("experience: from ores", { repeat: 30 }, async (context) => {
  const { scene, player, step, check } = context
  await scene.floor("stone", { size: 9 })
  await player.command("gamerule block_drops true")
  await player.moveTo("0.5 1 0.5", { ground: true })
  for (const block of ["coal_ore", "nether_gold_ore", "lapis_ore", "redstone_ore", "deepslate_diamond_ore", "emerald_ore", "nether_quartz_ore", "spawner"]) {
    await player.command(`setblock 3 65 1 ${block}`)
    await step()
    check(block, await gained(context, () => player.command("setblock 3 65 1 air destroy")))
  }
  await player.command("gamerule block_drops false")
})

test("experience: from cows", async (context) => {
  const { scene, player, step, check } = context
  await scene.floor("stone", { size: 9 })
  await player.moveTo("0.5 1 0.5", { ground: true })
  const HIT = "a hit with the hand"
  const gave: Record<string, number> = {}
  const dies = async (name: string, how: readonly string[], { seed = "1", data = "{NoAI:1b,Silent:1b}" } = {}) => {
    const cow = await scene.spawn("cow", "2.5 1 2.5", data, { seed })
    await step()
    gave[name] = await gained(context, async () => {
      for (const act of how) {
        if (act === HIT) await player.attack(cow)
        else await player.command(act)
        await step()
      }
    })
    await player.command("kill @e[type=!player]")
    await step(25)
  }
  const KILL = "kill @e[type=cow]"
  for (const seed of ["1", "2", "3", "4", "5", "6"]) await dies(`hit and killed, seed ${seed}`, [HIT, KILL], { seed })
  await dies("only killed", [KILL])
  await dies("a calf", [HIT, KILL], { data: "{NoAI:1b,Silent:1b,Age:-6000}" })
  await dies("hit long ago", [HIT, ...Array<string>(99).fill("time query gametime"), KILL])
  await dies("hit nearly as long ago", [HIT, ...Array<string>(98).fill("time query gametime"), KILL])
  await player.command("gamerule mob_drops false")
  await dies("without drops", [HIT, KILL])
  await player.command("gamerule mob_drops true")
  check("points", gave)
})

test("experience: from bottles", async (context) => {
  const { scene, player, step, check } = context
  await scene.floor("stone", { size: 9 })
  await player.moveTo("0.5 1 0.5", { ground: true })
  const gave: Record<string, number> = {}
  for (const seed of ["1", "2", "3", "4", "5", "6", "7", "8"]) {
    await scene.spawn("experience_bottle", "2.5 3 2.5", "{}", { seed })
    gave[seed] = await gained(context, () => step(12))
  }
  check("points for each seed", gave)
  check("effects of the first", player.saw("effect").slice(0, 2))
})

test("experience orb: repairs several things", async (context) => {
  const { player, scene, step, check } = context
  await scene.floor("stone", { size: 9 })
  await player.command("gamemode survival")
  await player.moveTo("0.5 1 0.5", { ground: true })
  const after: Record<string, string> = {}
  const orb = async (name: string, value: number, items: Record<string, string>, count = 1) => {
    await player.command("clear @s")
    await player.command("experience set @s 0 levels")
    await player.command("experience set @s 0 points")
    for (const [slot, item] of Object.entries(items)) await player.command(`item replace entity @s ${slot} with ${item}`)
    await step()
    await player.command(`summon ${ORB} 1.5 65 1.5 {Value:${value}s,Count:${count}}`)
    await step(10)
    const [bar] = await answers(context, ["experience query @s points"], true)
    after[name] = `${JSON.stringify(player.inventory)}, ${bar!.replace(/^.* -> /, "")}`
  }
  const worn = (item: string, damage: number) => `${item}[damage=${damage},enchantments={mending:1}]`
  await orb("a sword and boots, 3 each", 10, { "weapon.mainhand": worn("iron_sword", 3), "armor.feet": worn("iron_boots", 3) })
  await orb("in the other hand", 5, { "weapon.offhand": worn("shield", 20) })
  await orb("an orb that counts twice", 3, { "weapon.mainhand": worn("iron_sword", 9) }, 2)
  await orb("two points for three", 3, { "weapon.mainhand": worn("iron_sword", 3) })
  await orb("in another slot of the hotbar", 3, { "hotbar.1": worn("iron_sword", 3) })
  check("after each", after)
})

test("experience: from a furnace", async (context) => {
  const { player, scene, step, check } = context
  await scene.floor("stone", { size: 9 })
  await scene.place({ "2 1 0": "furnace[facing=west]" })
  await player.command("gamemode survival")
  await player.moveTo("0.5 1 0.5", { ground: true })
  await step()
  const took: Record<string, number> = {}
  for (const [name, used] of [["ten iron", '"minecraft:iron_ingot_from_smelting_raw_iron":10'], ["ten iron and four gold", '"minecraft:iron_ingot_from_smelting_raw_iron":10,"minecraft:gold_ingot_from_smelting_raw_gold":4']] as const) {
    await player.command(`data merge block 3 65 1 {RecipesUsed:{${used}},Items:[{Slot:2b,id:"minecraft:iron_ingot",count:10}]}`)
    await step()
    const before = points(player)
    const window = await player.open("2 1 0")
    await window.click(2, { button: 1 })
    await step(20)
    took[name] = points(player) - before
    await window.close()
    await step(5)
    await player.command("clear @s")
    await step()
  }
  check("points", took)
  check("what is left", await answers(context, ["data get block 3 65 1 RecipesUsed"], true))
})

test("experience: a part of a point from a furnace", { repeat: 40 }, async ({ player, scene, step, check }) => {
  await scene.floor("stone", { size: 9 })
  await player.moveTo("0.5 1 0.5", { ground: true })
  await player.command("gamerule block_drops true")
  await player.command('setblock 3 65 1 furnace{RecipesUsed:{"minecraft:cooked_beef":1}}')
  await step()
  const before = points(player)
  await player.command("setblock 3 65 1 air destroy")
  await step(30)
  check("points", points(player) - before)
  await player.command("gamerule block_drops false")
})
