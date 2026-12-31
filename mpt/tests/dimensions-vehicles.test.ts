import { test, type Context, type Player } from "mpt"
import { data, one, rides, tp } from "./data/riding.ts"
import { type Blocks, basin, strip } from "./data/vehicles.ts"

const there = { dimensions: true }
const two = { dimensions: true, players: ["Tester", "Other"] as const }

async function hold(context: Context, player: Player, ...dimensions: string[]): Promise<void> {
  for (const dimension of dimensions) await player.command(`execute in ${dimension} run forceload add 0 0`)
  await context.step(20)
}

/** Everything but players and what they drop, in the order in which it came. */
async function inside({ server }: Context, dimension: string): Promise<string[]> {
  const all = (await server.entities(undefined, { in: dimension })).filter(({ type }) => type !== "player" && type !== "experience_orb")
  const number = new Map(all.sort((a, b) => a.id - b.id).map(({ id, type }, index) => [id, `${type}#${index}`]))
  return all.map((entity) =>
    entity.type === "item"
      ? "item"
      : [entity.type, entity.pos.join(" "), `going ${entity.velocity?.join(" ")}`, `yaw ${entity.yaw}`, entity.vehicle !== undefined && `on ${number.get(entity.vehicle) ?? "a player"}`]
          .filter(Boolean).join(" "))
}

const passes = (player: Player) => rides(player).length

/**
 * What a player learned after so many entries: what happened to himself in order, and of the others what came in each
 * tick, sorted, because nobody is introduced in a fixed order. Of several lists of riders in one tick the last one counts.
 */
function learned(player: Player, after: number) {
  const all: any[] = rides(player).slice(after)
  const own = all.filter(({ entity }) => entity === player.name)
  const others = all.filter(({ entity }) => entity !== player.name)
    .filter((one, index, list) => one.change !== "passengers" || !list.slice(index + 1).some((later) => later.change === "passengers" && later.tick === one.tick && later.entity === one.entity))
    .map((one) => JSON.stringify(one))
  const tick = (line: string) => JSON.parse(line).tick as number
  return { own, others: others.sort((a, b) => tick(a) - tick(b) || (a < b ? -1 : a > b ? 1 : 0)) }
}

const boats = (player: Player) => player.saw("entity").filter((probe: any) => /_(boat|raft)\b/.test(probe.entity))

for (const dimension of ["the_nether", "the_end"]) {
  test(`boats elsewhere: one falls into water, takes a pig in and stops on the shore (${dimension})`, there, async (context) => {
    const { scene, player, step, check } = context
    await scene.place({ ...basin([2, 2], [6, 6]), ...strip("stone", [8, 2], [12, 6]) }, { in: dimension })
    await player.command(`execute in ${dimension} run tp @s 13.5 65 7.5`)
    await step(20)
    await scene.spawn("oak_boat", "4.5 4 4.5", "{Motion:[0.1d,0d,0d],Rotation:[30f,0f]}", { in: dimension })
    await scene.spawn("pig", "4.7 4 4.5", "{NoAI:1b}", { in: dimension, seed: "1" })
    await scene.spawn("bamboo_raft", "9.5 2 4.5", "{Motion:[0.3d,0d,0.1d]}", { in: dimension })
    const seen: string[] = []
    for (let tick = 0; tick < 25; tick++) {
      await step(1)
      for (const line of await inside(context, dimension)) seen.push(`${tick}: ${line}`)
    }
    check("the way", seen)
  })
}

test("boats elsewhere: rowed in the nether, and another player there sees it", two, async (context) => {
  const { scene, players: { Tester, Other }, step, check } = context
  await scene.place(basin([1, 1], [12, 6]), { in: "the_nether" })
  await Tester.command("execute in the_nether run tp Tester 5.5 68 4.5")
  await Tester.command("execute in the_nether run tp Other 1.5 68 5.5")
  await step(10)
  await scene.spawn("oak_boat", "4.5 3 4.5", undefined, { in: "the_nether" })
  await step(30)
  const before = passes(Tester)
  await Tester.interact("oak_boat")
  await step(2)
  await Tester.paddle(true, true)
  const way: unknown[] = []
  for (let i = 1; i <= 6; i++) {
    await Tester.drive(`${4.5 + 0.35 * i} 2.9 4.5`, { yaw: -90, pitch: 0, ground: false })
    await step(1)
    way.push(await inside(context, "the_nether"))
  }
  check("the way", way)
  check("the rower", learned(Tester, before))
  check("another sees", boats(Other))
  check("where", await data({ player: Tester, step } as never, "Tester", "Pos", "Dimension", "RootVehicle.Entity.id"))
})

test("boats elsewhere: a chest boat in the end is opened, and it is there after a restart", there, async (context) => {
  const { scene, player, server, step, check } = context
  await scene.place(strip("stone", [0, 0], [6, 6]), { in: "the_end" })
  await player.command("execute in the_end run tp @s 1.5 65 3.5 -90 30")
  await step(10)
  await scene.spawn("oak_chest_boat", "3.5 1 3.5", "{Rotation:[20f,0f]}", { in: "the_end" })
  await player.give("diamond", 3, { slot: "hotbar.0" })
  await step(5)
  await player.sneak()
  await player.interact("oak_chest_boat")
  await step(2)
  const chest = player.window()!
  check("opened", chest)
  await chest.put("diamond", 2)
  await chest.close()
  await player.sneak(false)
  await step(1)
  await server.restart()
  await player.join()
  await step(5)
  check("there", await inside(context, "the_end"))
  check("not at home", await inside(context, "overworld"))
  check("kept", await data(context, one("oak_chest_boat"), "Items", "Pos", "Rotation"))
})

test("boats elsewhere: who sits in a boat in the nether sits there again after a restart", there, async (context) => {
  const { scene, player, server, step, check } = context
  await scene.place(strip("stone", [0, 0], [6, 6]), { in: "the_nether" })
  await player.command("execute in the_nether run tp @s 1.5 65 3.5")
  await step(10)
  await scene.spawn("oak_boat", "3.5 1 3.5", undefined, { in: "the_nether" })
  await scene.spawn("pig", "3.5 1 3.5", "{NoAI:1b}", { in: "the_nether", seed: "1" })
  await step(5)
  await player.interact("oak_boat")
  await step(3)
  check("before", await inside(context, "the_nether"))
  await server.restart()
  await player.join()
  await step(5)
  check("after", { in: player.dimension(), nether: await inside(context, "the_nether"), overworld: await inside(context, "overworld") })
  check("kept", await data(context, "@s", "RootVehicle.Entity.id", "Pos"))
})

test("boats elsewhere: /tp takes a filled chest boat with its pig across and back", there, async (context) => {
  const { scene, player, step, check } = context
  await scene.floor("stone", { size: 5 })
  await scene.place(strip("stone", [0, 0], [6, 6]), { in: "the_nether" })
  await hold(context, player, "the_nether")
  await player.command("gamerule entity_drops true")
  await player.command(
    'summon oak_chest_boat 3.5 65 3.5 {Tags:["b"],UUID:[I;1,2,3,4],CustomName:"Box",Rotation:[40f,0f],Items:[{Slot:0b,id:"diamond",count:3},{Slot:26b,id:"stick",count:1}],Passengers:[{id:"minecraft:pig",NoAI:1b,Tags:["p"]}]}')
  await step(5)
  await player.command("execute in the_nether run tp @e[tag=b] 2.5 65 2.5")
  await step(3)
  check("nether", { there: await inside(context, "the_nether"), home: await inside(context, "overworld") })
  await player.command("data get entity @e[tag=b,limit=1] UUID")
  await player.command("data get entity @e[tag=b,limit=1] CustomName")
  await player.command("execute as @e[tag=p] on vehicle run data get entity @s Pos")
  await step(2)
  check("things", await data(context, "@e[tag=b,limit=1]", "Items"))
  await player.command("execute in overworld run tp @e[tag=b] -2.5 65 -2.5 90 0")
  await step(3)
  check("back", { there: await inside(context, "the_nether"), home: await inside(context, "overworld") })
  await player.command("execute in the_nether run tp @e[tag=p] 2.5 65 2.5")
  await step(3)
  check("the pig alone", { there: await inside(context, "the_nether"), home: await inside(context, "overworld") })
  await player.command("execute in the_nether run tp @e[tag=b] 4.5 65 2.5")
  await step(2)
  await player.command("kill @e[tag=b]")
  await step(3)
  check("spilt", { there: (await inside(context, "the_nether")).sort(), home: await inside(context, "overworld") })
  // The order of the fields in a printed compound differs, and "things" compares them.
  check("answers", player.messages().filter((line) => !line.includes("[{")))
})

test("boats elsewhere: /tp takes a boat across with a player at the helm, who rows on there", two, async (context) => {
  const { scene, players: { Tester, Other }, step, check } = context
  await scene.floor("stone", { size: 9 })
  await scene.place(basin([1, 1], [12, 6]), { in: "the_nether" })
  await Tester.command("execute in the_nether run tp Other 1.5 68 5.5")
  await tp(Tester, 1.5, 1, 3.5)
  await step(10)
  await scene.spawn("oak_boat", "3.5 1 3.5")
  await step(5)
  await Tester.interact("oak_boat")
  await step(3)
  const before = [passes(Tester), passes(Other)] as const
  await Tester.command("execute in the_nether run tp @e[type=oak_boat] 5.5 67 5.5")
  await step(5)
  check("there", { in: Tester.dimension(), nether: await inside(context, "the_nether"), overworld: await inside(context, "overworld") })
  for (let i = 1; i <= 4; i++) {
    await Tester.drive(`${4.5 + 0.35 * i} 2.6 4.5`, { yaw: -90, pitch: 0, ground: false })
    await step(1)
  }
  check("rowed", await inside(context, "the_nether"))
  check("the rower", learned(Tester, before[0]))
  check("another sees", learned(Other, before[1]))
  check("where", await data({ player: Tester, step } as never, "Tester", "Pos", "Dimension", "RootVehicle.Entity.id"))
})

for (const second of ["pig", "Other"]) {
  test(`boats elsewhere: with ${second === "pig" ? "a pig" : "a player"} behind, /tp across leaves everybody in their seat`, two, async (context) => {
    const { scene, players: { Tester, Other }, step, check } = context
    await scene.floor("stone", { size: 9 })
    await scene.place(strip("stone", [0, 0], [12, 6]), { in: "the_nether" })
    await hold(context, Tester, "the_nether")
    await tp(Tester, 1.5, 1, 3.5)
    await tp(Other, 3.5, 1, 1.5)
    await step(10)
    await scene.spawn("oak_boat", "3.5 1 3.5", "{Rotation:[-90f,0f]}")
    if (second === "pig") await scene.spawn("pig", "3.5 1 3.5", "{NoAI:1b}", { seed: "1" })
    await step(5)
    await Tester.interact("oak_boat")
    await step(2)
    if (second === "Other") await Other.interact("oak_boat")
    await step(3)
    const before = [passes(Tester), passes(Other)] as const
    await Tester.command("execute in the_nether run tp @e[type=oak_boat] 4.5 65 4.5")
    await step(5)
    check("there", { in: [Tester.dimension(), Other.dimension()], nether: await inside(context, "the_nether"), overworld: await inside(context, "overworld") })
    for (let i = 1; i <= 3; i++) {
      await Tester.drive(`${3.5 + 0.1 * i} 1 3.5`, { yaw: -90, pitch: 0, ground: true })
      await step(1)
    }
    check("rowed", await inside(context, "the_nether"))
    check("the rower", learned(Tester, before[0]))
    check("the other", learned(Other, before[1]))
    const where = { player: Tester, step } as never
    check("where", [...(await data(where, "Tester", "Pos")), ...(await data(where, "Other", "Pos", "Dimension"))])
  })
}

test("boats elsewhere: a rider who goes alone leaves the boat", there, async (context) => {
  const { scene, player, step, check } = context
  await scene.floor("stone", { size: 9 })
  await scene.place(strip("stone", [0, 0], [6, 6]), { in: "the_nether" })
  await hold(context, player, "overworld")
  await tp(player, 1.5, 1, 3.5, "-90 30")
  await step(10)
  await scene.spawn("oak_boat", "3.5 1 3.5")
  await step(5)
  await player.interact("oak_boat")
  await step(3)
  await player.command("execute in the_nether run tp @s 1.5 65 3.5 -90 30")
  await step(10)
  check("the boat stays", { nether: await inside(context, "the_nether"), overworld: await inside(context, "overworld") })
})

for (const crosses of [false, true]) {
  test(`boats elsewhere: hits on a boat ${crosses ? "stay behind when it crosses" : "add up where it stays"}`, there, async (context) => {
    const { scene, player, step, check } = context
    await scene.floor("stone", { size: 9 })
    await scene.place(strip("stone", [0, 0], [6, 6]), { in: "the_nether" })
    await hold(context, player, "the_nether")
    await scene.spawn("oak_boat", "3.5 1 3.5")
    await step(5)
    await player.command("damage @e[type=oak_boat,limit=1] 3.5")
    await player.command(`execute in ${crosses ? "the_nether" : "overworld"} run tp @e[type=oak_boat] 3.5 65 3.5`)
    await step(1)
    await player.command("damage @e[type=oak_boat,limit=1] 2")
    await step(2)
    check("left", { nether: await inside(context, "the_nether"), overworld: await inside(context, "overworld") })
    check("answers", player.messages())
  })
}

test("boats elsewhere: put down by hand and by a dispenser in the nether", there, async (context) => {
  const { scene, player, step, check } = context
  const channel = { "5 -1 5": "stone", "5 0 5": "water" }
  await scene.place({ ...strip("stone", [0, 0], [8, 6]), ...channel, "6 1 5": "dispenser[facing=west]" }, { in: "the_nether" })
  await player.command("execute in the_nether run tp @s 1.5 65 2.5 -90 40")
  await step(10)
  await player.command("execute in the_nether run item replace block 7 65 6 container.0 with spruce_boat")
  await player.give("birch_boat", 1, { slot: "hotbar.0" })
  await step(1)
  await player.useAhead(0.1)
  await player.command("execute in the_nether run setblock 8 65 6 redstone_block")
  await step(8)
  check("there", { nether: (await inside(context, "the_nether")).sort(), overworld: await inside(context, "overworld") })
})

/** Rails at y 1 from x1 to x2 along z 3. */
function track(x1: number, x2: number, at: Record<number, string> = {}): Blocks {
  const blocks = strip("stone", [x1, 2], [x2, 4])
  for (let x = x1; x <= x2; x++) {
    const [name, state] = (at[x] ?? "rail").split("[")
    blocks[`${x} 1 3`] = `${name}[shape=east_west${state ? `,${state}` : "]"}`
  }
  return blocks
}

async function trail(context: Context, ticks: number, ...dimensions: string[]): Promise<string[]> {
  const seen: string[] = []
  for (let tick = 0; tick < ticks; tick++) {
    await context.step(1)
    for (const dimension of dimensions) for (const line of await inside(context, dimension)) seen.push(`${tick} ${dimension}: ${line}`)
  }
  return seen
}

test("carts elsewhere: a line in the nether with a detector, a hopper and an activator, kept over a restart", there, async (context) => {
  const { scene, player, server, step, check } = context
  const line = { 1: "powered_rail[powered=true]", 6: "detector_rail[powered=false]", 9: "activator_rail[powered=true]" }
  await scene.place({
    ...track(1, 14, line), "1 1 2": "redstone_block", "6 1 4": "redstone_lamp", "4 0 3": "hopper[facing=down]", "4 -1 3": "barrel", "9 1 4": "redstone_block", "15 0 3": "stone", "15 1 3": "stone",
  }, { in: "the_nether" })
  await player.command("execute in the_nether run tp @s 8.5 67 1.5")
  await step(10)
  await scene.spawn("chest_minecart", "3.5 1 3.5", '{Motion:[0.2d,0d,0d],Items:[{Slot:0b,id:"diamond",count:5}]}', { in: "the_nether" })
  const lamp: string[] = []
  const way: string[] = []
  for (let i = 0; i < 30; i++) {
    way.push(...(await trail(context, 1, "the_nether")))
    lamp.push(`${await server.block("6 1 4", { in: "the_nether" })}`)
  }
  check("the way", way)
  check("the lamp", lamp)
  await player.command("execute in the_nether run data get block 5 63 4 Items[0].count")
  await player.command(`data get entity ${one("chest_minecart")} Items`)
  await step(1)
  await scene.spawn("tnt_minecart", "8.5 1 3.5", undefined, { in: "the_nether" })
  await step(10)
  await server.restart()
  await player.join()
  await step(5)
  check("after", { nether: await inside(context, "the_nether"), overworld: await inside(context, "overworld") })
  await player.command(`data get entity ${one("tnt_minecart")} fuse`)
  await step(1)
  check("answers", player.messages().filter((line) => !line.includes("[{") ))
  check("things", await data(context, one("chest_minecart"), "Items[0].count"))
})

test("carts elsewhere: /tp takes a chest cart with things over a hopper there, and back", there, async (context) => {
  const { scene, player, step, check } = context
  await scene.place(track(1, 6))
  await scene.place({ ...track(1, 6), "3 0 3": "hopper[facing=down]", "3 -1 3": "barrel" }, { in: "the_nether" })
  await hold(context, player, "the_nether")
  await player.command("gamerule entity_drops true")
  await player.command('summon chest_minecart 2.5 65.0625 4.5 {Tags:["c"],UUID:[I;1,2,3,4],CustomName:"Box",Items:[{Slot:0b,id:"diamond",count:3},{Slot:26b,id:"stick",count:2}]}')
  await step(5)
  await player.command("execute in the_nether run tp @e[tag=c] 4.5 65 4.5")
  check("there", await trail(context, 20, "the_nether", "overworld"))
  await player.command("execute in the_nether run data get block 4 63 4 Items[0].count")
  await player.command("execute in overworld run tp @e[tag=c] 3.5 65 4.5 90 0")
  check("back", await trail(context, 3, "the_nether", "overworld"))
  await player.command("data get entity @e[tag=c,limit=1] UUID")
  await player.command("data get entity @e[tag=c,limit=1] CustomName")
  await step(1)
  check("things", await data(context, "@e[tag=c,limit=1]", "Items"))
  await player.command("execute in the_nether run tp @e[tag=c] 2.5 65 4.5")
  await step(2)
  await player.command("kill @e[tag=c]")
  await step(3)
  check("spilt", { there: (await inside(context, "the_nether")).sort(), home: await inside(context, "overworld") })
  check("answers", player.messages().filter((line) => !line.includes("[{")))
})

test("carts elsewhere: a furnace cart goes on burning and pushing after /tp", there, async (context) => {
  const { scene, player, step, check } = context
  await scene.place(track(1, 14))
  await scene.place(track(1, 14), { in: "the_nether" })
  await hold(context, player, "the_nether")
  await scene.spawn("furnace_minecart", "2.5 1 3.5", "{Fuel:60s,PushX:1d,PushZ:0d}")
  await step(10)
  await player.command("execute in the_nether run tp @e[type=furnace_minecart] 3.5 65 4.5")
  check("the way", await trail(context, 12, "the_nether", "overworld"))
  check("fuel", await data(context, one("furnace_minecart"), "Fuel", "PushX", "PushZ"))
  await player.command("execute in the_nether run data merge entity @e[type=furnace_minecart,limit=1] {Fuel:3s}")
  check("runs dry", await trail(context, 6, "the_nether"))
  check("empty", await data(context, one("furnace_minecart"), "Fuel", "PushX", "PushZ"))
})

test("carts elsewhere: a lit TNT cart blows up where it is by then", there, async (context) => {
  const { scene, server, player, step, check } = context
  await scene.place(track(1, 8))
  await scene.place(track(1, 8), { in: "the_nether" })
  await hold(context, player, "the_nether")
  await player.command("gamerule block_drops false")
  await player.command("summon tnt_minecart 4.5 65.0625 4.5 {fuse:30}")
  await step(10)
  await player.command("execute in the_nether run tp @e[type=tnt_minecart] 4.5 65 4.5")
  await step(2)
  check("fuse", await data(context, one("tnt_minecart"), "fuse"))
  check("the way", await trail(context, 22, "the_nether", "overworld"))
  const rails: string[] = []
  for (const dimension of ["the_nether", "overworld"]) for (let x = 1; x <= 8; x++) rails.push(`${dimension} ${x}: ${await server.block(`${x} 1 3`, { in: dimension })}`)
  check("rails", rails)
})

test("carts elsewhere: a cart takes its rider across in full ride", two, async (context) => {
  const { scene, players: { Tester, Other }, step, check } = context
  await scene.place(track(1, 20))
  await scene.place(track(1, 20), { in: "the_nether" })
  await Tester.command("execute in the_nether run tp Other 1.5 66 3.5")
  await tp(Tester, 1.5, 1, 2.5)
  await step(10)
  await scene.spawn("minecart", "3.5 1 3.5")
  await step(2)
  await Tester.interact("minecart")
  await step(3)
  await Tester.command("data merge entity @e[type=minecart,limit=1] {Motion:[0.3d,0d,0d]}")
  await step(5)
  const before = [passes(Tester), passes(Other)] as const
  await Tester.command("execute in the_nether run tp @e[type=minecart] 6.5 65 4.5")
  check("the way", await trail(context, 8, "the_nether", "overworld"))
  check("the rider", learned(Tester, before[0]))
  check("another sees", learned(Other, before[1]))
  check("where", await data({ player: Tester, step } as never, "Tester", "Pos", "Dimension", "RootVehicle.Entity.id"))
})

test("carts elsewhere: a boat takes a chest cart with its things and a cart with a pig across", there, async (context) => {
  const { scene, player, step, check } = context
  await scene.floor("stone", { size: 5 })
  await scene.place(strip("stone", [0, 0], [6, 6]), { in: "the_nether" })
  await hold(context, player, "the_nether")
  await scene.spawn("oak_boat", "2.5 1 2.5")
  await scene.spawn("chest_minecart", "3.5 1 0.5", '{Items:[{Slot:4b,id:"diamond",count:3}]}')
  await scene.spawn("minecart", "0.5 1 3.5")
  await scene.spawn("pig", "-1.5 1 -1.5", "{NoAI:1b}", { seed: "1" })
  await player.command("ride @e[type=pig,limit=1] mount @e[type=minecart,limit=1]")
  await player.command("ride @e[type=chest_minecart,limit=1] mount @e[type=oak_boat,limit=1]")
  await player.command("ride @e[type=minecart,limit=1] mount @e[type=oak_boat,limit=1]")
  await step(3)
  check("before", await inside(context, "overworld"))
  await player.command("execute in the_nether run tp @e[type=oak_boat] 2.5 65 2.5")
  await step(1)
  check("the way", await trail(context, 3, "the_nether", "overworld"))
  check("things", await data(context, one("chest_minecart"), "Items"))
  check("answers", player.messages().filter((line) => !line.includes("[{")))
})

for (const held of [true, false]) {
  test(`boats elsewhere: two who cross in one tick, ${held ? "to a forced chunk" : "to where nothing moved"}`, two, async (context) => {
    const { scene, players: { Tester, Other }, step, check } = context
    await scene.floor("stone", { size: 9 })
    await scene.place(strip("stone", [0, 0], [12, 6]), { in: "the_nether" })
    if (held) await hold(context, Tester, "the_nether")
    await scene.spawn("pig", "3.5 1 1.5", "{NoAI:1b}", { in: "the_nether", seed: "1" })
    await tp(Tester, 1.5, 1, 3.5)
    await tp(Other, 3.5, 1, 1.5)
    await step(10)
    const before = [Tester, Other].map((player) => player.saw("entity").length)
    await Tester.command("execute in the_nether run tp @a 4.5 65 4.5")
    await step(6)
    check("whom they see there", [Tester, Other].map((player, index) =>
      player.saw("entity").slice(before[index]).filter((probe: any) => probe.change === "appear").map((probe: any) => probe.entity)))
  })
}

test("carts elsewhere: only an axis with ~ keeps its speed through /tp", { dimensions: true }, async ({ player, server, step, check }) => {
  await player.command("execute in the_nether run forceload add -1 -1 1 1")
  await player.command("forceload add -16 -16 16 79")
  await step(20)
  const kinds = ["minecart", "oak_boat", "pig"]
  const ways = ["tp @s ~ ~ ~", "tp @s 6.5 ~ ~", "tp @s ~ ~ ~ 90 0", "execute in the_nether run tp @s ~ ~ ~", "execute in the_nether run tp @s 6.5 ~ ~"]
  for (const [k, kind] of kinds.entries()) for (const w of ways.keys()) {
    await player.command(`summon ${kind} ${w * 3 - 6}.5 90 ${k * 32}.5 {Tags:[k${k}w${w}],Motion:[0.3d,0d,0.02d]}`)
  }
  await step(4)
  for (const k of kinds.keys()) for (const [w, way] of ways.entries())
    await player.command(`execute as @e[tag=k${k}w${w}] at @s run ${way}`)
  await step(1)
  for (const dimension of ["overworld", "the_nether"]) {
    const seen = (await server.entities(undefined, { in: dimension })).filter(({ type }) => kinds.includes(type)).map(({ type, pos, velocity, yaw }) => [type, pos, velocity, yaw])
    check(dimension, seen.sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1)))
  }
})
