import { type Context, type Player, test } from "mpt"
import { linesOf, list, SavedWorld } from "mpt/saved"

/** Ticks after which the clock is where it was. */
const PERIOD = 12

/** A clock of four repeaters around a square, with a piston and a lamp at its side. */
const CLOCK = {
  "0 0 0": "stone", "1 0 0": "stone", "2 0 0": "stone", "0 0 1": "stone", "0 0 2": "stone", "2 0 1": "stone", "2 0 2": "stone", "1 0 2": "stone",
  "0 1 0": "redstone_wire", "2 1 0": "redstone_wire", "2 1 2": "redstone_wire", "0 1 2": "redstone_wire",
  "1 1 0": "repeater[delay=1,facing=west]", "2 1 1": "repeater[delay=2,facing=north]", "1 1 2": "repeater[delay=1,facing=east]", "0 1 1": "repeater[delay=2,facing=south]",
  "3 0 0": "stone", "3 1 0": "redstone_wire", "4 1 0": "sticky_piston[facing=east]", "5 1 0": "slime_block", "5 2 0": "gold_block",
  "3 0 2": "stone", "3 1 2": "redstone_wire", "4 1 2": "redstone_lamp",
}

// Compared by every change of a block in every tick. Each start stops the clock one tick later in its period, and a chain
// of two servers in turn, -e vanilla+papercut+vanilla+papercut..., hands it over in every one of these ticks.
test("redstone: a clock with pistons goes on after a stop in each of its ticks", { timeout: 60_000 }, async ({ scene, player, server, step }) => {
  await scene.place({ ...CLOCK, "0 0 -1": "stone", "0 1 -1": "lever[face=floor]" })
  await player.use("0 1 -1")
  await step(3)
  await player.use("0 1 -1")
  await step(PERIOD)
  for (let moment = 0; moment < PERIOD; moment++) {
    await step(PERIOD + 1)
    await server.restart()
    await player.join()
  }
  await step(2 * PERIOD)
})

test("fluids: water and lava flow on after stops in the middle of it", { timeout: 60_000 }, async ({ scene, player, server, step }) => {
  await scene.floor("stone", { size: 11, y: -1 })
  for (let side = -5; side <= 5; side++) await scene.place({ [`${side} 0 -5`]: "stone", [`${side} 0 5`]: "stone", [`-5 0 ${side}`]: "stone", [`5 0 ${side}`]: "stone" })
  await scene.place({ "0 0 0": "stone", "0 1 0": "stone", "1 0 0": "stone", "-2 0 1": "stone", "2 0 -2": "torch", "-3 0 -3": "stone" })
  for (const [bucket, x, z] of [["lava_bucket", -3, -3], ["water_bucket", 0, 0]] as const) {
    await player.hold(bucket)
    await player.moveTo(`${x + 0.5} 3.5 ${z + 0.5}`, { yaw: 0, pitch: 90 })
    await player.useAhead(5)
    await step(1)
  }
  for (let stop = 0; stop < 4; stop++) {
    await step(11)
    await server.restart()
    await player.join()
  }
  await step(100)
})

test("comparator: reads a chest after a restart", async ({ scene, player, server, step, check }) => {
  await scene.place({
    "0 0 0": "stone", "1 0 0": "stone", "2 0 0": "stone", "0 1 0": "chest", "1 1 0": "comparator[facing=west]", "2 1 0": "redstone_wire",
    "0 0 3": "stone", "1 0 3": "stone", "0 1 3": "chest", "1 1 3": "comparator[facing=west,mode=subtract]",
  })
  for (let slot = 0; slot < 9; slot++) await player.give("stone", 64)
  await step(1)
  const chest = await player.open("0 1 0")
  for (let slot = 0; slot < 9; slot++) await chest.put("stone", 64)
  await chest.close()
  await step(4)
  const wires = () => [player.block("1 1 0"), player.block("2 1 0"), player.block("1 1 3")]
  check("before", wires())
  for (const time of ["first", "second"]) {
    await server.restart()
    await player.join()
    await step(4)
    check(`after the ${time} restart`, wires())
    const again = await player.open("0 1 0")
    for (let slot = 0; slot < 4; slot++) await again.take("stone", 64)
    await again.close()
    await step(4)
    check(`with less after the ${time} restart`, wires())
  }
})

const uuid = (number: number) => `UUID:[I;7,7,7,${number}]`

function savedEntities({ server }: Context) {
  const world = new SavedWorld(server.world)
  return [-2, -1, 0, 1].flatMap((x) => [-2, -1, 0, 1].flatMap((z) => {
    const saved = world.chunk(x, z, "entities")?.value.get("Entities")
    return saved?.type === "list" ? saved.value : []
  }))
}

async function entitiesInFile(context: Context): Promise<Record<string, string>> {
  return Object.fromEntries(linesOf(list(savedEntities(context))).filter(([path]) => FIELDS.test(path)))
}

/** For animals whose UUID is random. Sorted, because the order in the file says nothing. */
const flightsInFile = (context: Context): string[] =>
  savedEntities(context).map((saved) => linesOf(saved).filter(([path]) => /^(NoGravity|Pos\b.*|Motion\b.*)$/.test(path)).map((line) => line.join(" ")).sort().join(", ")).sort()

/** What makes one of them different from another. */
const FIELDS = /^[\d ]+\.(id|Age|Air|CustomName|CustomNameVisible|ForcedAge|Health|HurtTime|InLove|Item\..*|NoAI|NoGravity|OnGround|Owner|PickupDelay|Pos\..|Rotation\..|Silent|Thrower|variant)$/

/**
 * The order in which a player learns about entities means nothing, and neither do the numbers in their names. A player
 * hears of `ground` only with a move, which depends on the tick in which the entity came. The file has it, too.
 */
const seen = (player: Player) =>
  player.entities().filter(({ type }) => type !== "player").map(({ name, ground, ...entity }) => entity).sort((a, b) => a.pos.localeCompare(b.pos))

/** Each server adds the same number of ticks to an age, so the end is the same for every chain. */
async function goThrough(context: Context): Promise<void> {
  const { player, server, step, check } = context
  await step(5)
  for (const time of ["first", "second"]) {
    await server.restart()
    await player.join()
    await step(5)
    check(`seen after the ${time} restart`, seen(player))
  }
  await server.stop()
  check("in the files", await entitiesInFile(context))
}

test("entity: cows go through restarts as they are", { timeout: 60_000 }, async (context) => {
  const { scene } = context
  await scene.floor("stone", { size: 9, y: -1 })
  const cows = ["Age:-23000", "Age:0,InLove:600", "Age:6000,Health:3f", "Silent:1b,Air:120s", "Age:0,CustomName:Bessie,CustomNameVisible:1b"]
  for (const [index, data] of cows.entries()) await scene.spawn("cow", `${index - 2.5} 0 ${index % 2 ? 2.5 : -2.5}`, `{NoAI:1b,${uuid(index)},Rotation:[${index * 30}f,0f],${data}}`)
  await goThrough(context)
})

test("entity: a cow keeps its variant through restarts", async (context) => {
  const { scene } = context
  await scene.floor("stone", { size: 3, y: -1 })
  await scene.spawn("cow", "0.5 0 0.5", `{NoAI:1b,${uuid(10)},variant:"minecraft:cold"}`)
  await goThrough(context)
})

// In the sun a zombie burns at random.
test("entity: sheep, chickens, pigs and zombies go through restarts", { timeout: 60_000 }, async (context) => {
  const { scene, player, server, step, check } = context
  await scene.floor("stone", { size: 9, y: -1 })
  await player.command("time set midnight")
  const mobs = [
    ["sheep", "Color:14b,Sheared:1b"], ["sheep", "Color:3b,Age:-23000"], ["chicken", 'variant:"minecraft:cold",sound_variant:"minecraft:picky",EggLayTime:5000,IsChickenJockey:1b'],
    ["pig", 'variant:"minecraft:warm",sound_variant:"minecraft:big",equipment:{saddle:{id:"minecraft:saddle",count:1}}'], ["zombie", "IsBaby:1b,CanBreakDoors:1b"],
  ] as const
  for (const [index, [kind, data]] of mobs.entries()) await scene.spawn(kind, `${index - 2.5} 0 ${index % 2 ? 2.5 : -2.5}`, `{NoAI:1b,${uuid(40 + index)},${data}}`)
  await step(5)
  for (const time of ["first", "second"]) {
    await server.restart()
    await player.join()
    await step(5)
    check(`seen after the ${time} restart`, seen(player))
  }
  await server.stop()
  const own = /^[\d ]+\.(id|Age|Health|Color|Sheared|variant|sound_variant|EggLayTime|IsChickenJockey|IsBaby|CanBreakDoors|equipment\..*)$/
  check("in the files", Object.fromEntries(linesOf(list(savedEntities(context))).filter(([path]) => own.test(path))))
})

test("entity: items on the ground go through restarts as they are", { timeout: 60_000 }, async (context) => {
  const { scene } = context
  await scene.floor("stone", { size: 9, y: -1 })
  const items = [
    "Item:{id:diamond,count:3},PickupDelay:32767", "Item:{id:stone,count:64},PickupDelay:300,Age:5000", "Item:{id:stick},PickupDelay:200,Owner:[I;1,2,3,4],Thrower:[I;1,2,3,4]",
    "Item:{id:iron_sword,components:{damage:7}},PickupDelay:32767,Age:-32768",
  ]
  for (const [index, data] of items.entries()) await scene.spawn("item", `${2 * index - 3} 0 3`, `{${uuid(20 + index)},Motion:[0d,0d,0d],${data}}`)
  await goThrough(context)
})

test("entity: what floats over the void goes through restarts as it is", { timeout: 60_000 }, async (context) => {
  const { scene } = context
  // A test server only opens chunks that have a block.
  await scene.place({ "10 0 10": "stone", "-10 0 -12": "stone" })
  await scene.spawn("item", "2.5 0 2.5", `{${uuid(30)},Item:{id:diamond,count:11},PickupDelay:32767,Age:-32768,NoGravity:1b,Motion:[0d,0d,0d]}`)
  await scene.spawn("experience_orb", "-2.5 0 -14.5", `{${uuid(31)},Value:7s,NoGravity:1b}`)
  await goThrough(context)
})

test("entity: cows without gravity hang through restarts where they were", { timeout: 60_000 }, async (context) => {
  const { scene, player, server, step, check } = context
  await scene.floor("stone", { size: 9, y: -1 })
  const cows = ["NoGravity:1b", "NoGravity:1b,Age:-23000", "NoGravity:0b", "Silent:0b"]
  for (const [index, data] of cows.entries()) await scene.spawn("cow", `${2 * index - 3.3} ${index < 2 ? 2.7 : 0} 1.1`, `{NoAI:1b,${data}}`)
  for (const time of ["first", "second"]) {
    await step(20)
    await server.restart()
    await player.join()
    await step(1)
    check(`after the ${time} restart`, (await server.entities("cow")).map(({ pos }) => pos).sort())
  }
  await server.stop()
  check("in the files", flightsInFile(context))
})

test("entity: a cow without gravity glides on after a restart", { timeout: 60_000 }, async (context) => {
  const { scene, player, server, step, check } = context
  await scene.floor("stone", { size: 9, y: -1 })
  await scene.spawn("cow", "0.5 2 0.5", "{NoGravity:1b,Motion:[0.2d,0.3d,-0.1d]}")
  await step(3)
  await server.restart()
  await player.join()
  await step(200)
  check("where it hangs", (await server.entities("cow")).map(({ pos }) => pos))
  await server.stop()
  check("in the file", flightsInFile(context))
})

test("item: loot goes on where it stopped", { timeout: 60_000 }, async ({ scene, player, server, step, check }) => {
  await scene.floor("stone", { size: 5, y: -1 })
  await player.command("gamerule block_drops true")
  await step(1)
  for (const turn of ["first", "second", "third"]) {
    await step(1)
    const before = player.saw("entity").length
    for (let block = 0; block < 25; block++) {
      await player.command("setblock 6 64 6 gravel")
      await player.command("setblock 6 64 6 air destroy")
      await step(1)
    }
    const drops = new Map<string, string | undefined>()
    for (const probe of player.saw("entity").slice(before)) if (probe.change === "equip" && !drops.has(probe.entity)) drops.set(probe.entity, probe.item)
    check(`drops of 25 blocks on the ${turn} server`, [...drops.values()])
    await player.command("kill @e[type=item]")
    await step(2)
    if (turn === "third") break
    await server.restart()
    await player.join()
  }
})

test("tnt: burns on after a stop in the air and one on the ground", { timeout: 60_000 }, async ({ scene, player, server, step, check }) => {
  await scene.floor("stone", { size: 9 })
  await scene.spawn("tnt", "0.5 4 0.5", '{Motion:[0.1d,0.2d,0d],fuse:200,explosion_power:6f,block_state:"stone",Silent:1b,owner:[I;1,2,3,4]}')
  for (const stop of ["in the air", "on the ground"]) {
    await step(stop === "in the air" ? 5 : 30)
    await server.restart()
    await player.join()
    await step(2)
    for (const field of ["fuse", "Pos", "Motion", "explosion_power", "block_state", "Silent", "owner"]) await player.command(`data get entity @e[type=tnt,limit=1] ${field}`)
    await step(1)
    check(stop, player.messageKeys())
  }
})
