import { type Context, type Player, test } from "mpt"
import { flyTo, lookAt, START } from "./every-block/by-hand.ts"
import { at, type Blocks, fill, plus, type Pos } from "./every-block/cells.ts"

type Doing = Pick<Context, "scene" | "player" | "step">

/** Where the player hovers over the scene, and sees all of its middle. */
const STAND: Pos = [0.5, 2.5, -2]

const REACH = 5

function box([x0, y0, z0]: Pos, [x1, y1, z1]: Pos, block: string): Blocks {
  const blocks: Blocks = {}
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) blocks[at([x, y, z])] = block
  return blocks
}

async function stand(player: Player): Promise<void> {
  await player.moveTo(at(STAND))
}

/** Uses a bucket on the top of a block, or on the source over it. */
async function useOn(player: Player, item: string, block: Pos, from = STAND): Promise<void> {
  await player.hold(item)
  await player.moveTo(at(from), lookAt(from, plus(block, [0.5, 1, 0.5])))
  await player.useAhead(REACH)
}

/** A bucket cannot say that a server does not know its fluid yet, but a block of the scene can. It rests far below. */
const resting = (fluid: "water" | "lava"): Blocks => ({ "0 -8 0": fluid })

const floorOf = (size: number) => box([-size, 0, -size], [size, 0, size], "stone")
const floor = floorOf(8)

test("water: poured on a floor and taken back", async ({ scene, player, step }) => {
  await scene.place({ ...floor, ...resting("water") })
  await stand(player)
  await step()
  await useOn(player, "water_bucket", [0, 0, 0])
  await step(40)
  await useOn(player, "bucket", [0, 0, 0])
  await step(45)
})

test("lava: poured on a floor", async ({ scene, player, step }) => {
  await scene.place({ ...floorOf(4), ...resting("lava") })
  await stand(player)
  await step()
  await useOn(player, "lava_bucket", [0, 0, 0])
  await step(100)
})

for (const [name, block] of [["down a hole", "air"], ["past a hole that is too far", "stone"]] as const) {
  test(`water: runs ${name}`, async ({ scene, player, step }) => {
    await scene.place({ ...floorOf(6), "4 0 0": block, "0 0 5": "air", "0 -1 5": "stone", ...resting("water") })
    await stand(player)
    await step()
    await useOn(player, "water_bucket", [0, 0, 0])
    await step(40)
  })
}

/** For what lies in a trench. */
const ABOVE: Pos = [0.5, 3, 0.5]

test("water: two sources in a trench make a third one", async ({ scene, player, step }) => {
  await scene.place({ ...box([-3, 0, -2], [3, 1, 2], "stone"), "-1 1 0": "water", "0 1 0": "air", "1 1 0": "water" })
  await player.moveTo(at(ABOVE))
  await step()
  await player.hold("stone")
  await player.use("0 0 0", { face: "up" })
  await step(5)
  await player.break("0 1 0")
  await step(20)
  for (let times = 0; times < 2; times++) {
    await useOn(player, "bucket", [0, 0, 0], ABOVE)
    await step(20)
  }
})

test("lava: a basin of it meets water from the side", async ({ scene, player, step }) => {
  const beside: Pos = [2.5, 3, 0.5]
  await scene.place({ ...box([-3, 0, -3], [5, 1, 3], "stone"), ...box([-1, 1, -1], [1, 1, 1], "lava"), "2 1 0": "air" })
  await player.moveTo(at(beside))
  await step()
  await useOn(player, "water_bucket", [2, 0, 0], beside)
  await step(40)
})

test("lava: flows towards water that flows", async ({ scene, player, step }) => {
  await scene.place({ ...box([-3, 0, -1], [3, 1, 1], "stone"), ...box([-2, 1, 0], [2, 1, 0], "air"), ...resting("lava") })
  await player.moveTo(at(ABOVE))
  await step()
  await useOn(player, "lava_bucket", [-2, 0, 0], ABOVE)
  await step(60)
  await useOn(player, "water_bucket", [2, 0, 0], ABOVE)
  await step(60)
})

test("lava: falls onto a basin of water", async ({ scene, player, step }) => {
  await scene.place({ ...box([-3, 0, -3], [3, 1, 3], "stone"), ...box([-1, 1, -1], [1, 1, 1], "water"), "0 2 -1": "stone", "0 3 -1": "stone" })
  await stand(player)
  await step()
  await useOn(player, "lava_bucket", [0, 3, -1])
  await step(125)
})

const WASHED = ["short_grass", "torch", "rail", "white_candle", "oak_sign", "redstone_wire", "lever", "white_carpet", "dandelion", "ladder", "cobweb", "snow"]

test("water: washes away what stands on a floor", async ({ scene, player, step }) => {
  const standing = Object.fromEntries(WASHED.map((block, index) => [at([(index % 4) * 2 - 3, 1, Math.floor(index / 4) * 2 - 1]), block]))
  const under = Object.fromEntries(["short_grass", "dandelion"].map((block) => [at([(WASHED.indexOf(block) % 4) * 2 - 3, 0, Math.floor(WASHED.indexOf(block) / 4) * 2 - 1]), "dirt"]))
  await scene.place({ ...floor, ...under, ...standing, ...resting("water") })
  await stand(player)
  await step()
  await useOn(player, "water_bucket", [0, 0, 0])
  await step(40)
})

for (const [name, block] of Object.entries({ "soul sand": "soul_sand", magma: "magma_block" })) {
  test(`water: a bubble column over ${name}`, async ({ scene, player, step }) => {
    await scene.place({ ...box([-1, 0, -1], [1, 6, 1], "stone"), ...box([0, 1, 0], [0, 5, 0], "water"), "0 6 0": "air" })
    await stand(player)
    await step()
    await player.command(`setblock 1 64 1 ${block}`)
    await step(30)
    await player.command("setblock 1 64 1 stone")
    await step(30)
  })
}

test("lava: beside blue ice over soul soil", async ({ scene, player, step }) => {
  await scene.place({ ...floorOf(4), "0 0 0": "stone", "1 0 0": "soul_soil", "1 1 -1": "blue_ice", "-1 1 1": "blue_ice", ...resting("lava") })
  await stand(player)
  await step()
  await useOn(player, "lava_bucket", [0, 0, 0])
  await step(40)
})

test("water: beside blue ice", async ({ scene, player, step }) => {
  await scene.place({ ...floor, "2 1 0": "blue_ice", "0 1 2": "blue_ice", ...resting("water") })
  await stand(player)
  await step()
  await useOn(player, "water_bucket", [0, 0, 0])
  await step(40)
})

/** A channel from west to east with water that flows, and somebody who rests at its start. */
async function channel({ scene, player }: Doing, passenger: string, data?: string): Promise<void> {
  await scene.place({ ...box([-6, 0, -2], [6, 2, 2], "stone"), ...box([-5, 1, 0], [5, 2, 0], "air"), "-5 1 0": "water", ...Object.fromEntries(Array.from({ length: 7 }, (_, index) => [at([index - 4, 1, 0]), `water[level=${index + 1}]`])) })
  await scene.spawn(passenger, "-3.5 1 0.5", data)
  await player.moveTo("0.5 6 0.5")
}

for (const [passenger, data] of [["armor_stand", undefined], ["item", '{Item:{id:"diamond",count:1},PickupDelay:32767}']] as const) {
  test(`water: carries along what rests in it (${passenger})`, async (context) => {
    await channel(context, passenger, data)
    const places: string[] = []
    for (let tick = 0; tick < 60; tick++) {
      await context.step()
      places.push(context.player.entity(passenger)?.pos ?? "gone")
    }
    context.check("places", places)
  })
}

for (const [place, height] of [["on top of", 9], ["in the middle of", 15]] as const) {
  test(`sponge: ${place} a pool`, async ({ scene, player, step }) => {
    await scene.place({ ...box([-5, 4, -5], [5, height, 5], "glass"), ...box([-4, 5, -4], [4, height, 4], "water"), "0 9 0": "air", "0 8 0": "stone" })
    await player.moveTo("0.5 10 2.5")
    await player.hold("sponge")
    await player.use("0 8 0", { face: "up" })
    await step(20)
  })
}

test("sponge: along a canal, out of a slab and a plant, as far as a fence", async ({ scene, player, step }) => {
  await scene.place({
    ...box([-9, 0, -1], [9, 1, 1], "glass"), "0 1 0": "air", ...box([-8, 1, 0], [-1, 1, 0], "water"), "1 1 0": "water",
    "2 1 0": "oak_slab[waterlogged=true]", "3 0 0": "stone", "3 1 0": "seagrass", "4 1 0": "oak_fence", "5 1 0": "water", "0 1 1": "lava",
  })
  await player.hold("sponge")
  await player.use("0 0 0", { face: "up" })
  await step(20)
})

test("sponge: water that comes later", async ({ scene, player, step }) => {
  await scene.place({ ...box([-1, 0, -1], [6, 1, 1], "glass"), "0 1 0": "sponge", "1 1 0": "air", "2 1 0": "stone", "3 1 0": "water", "4 1 0": "air", "5 1 0": "air" })
  await player.break("2 1 0")
  await step(20)
})

const IN_FRONT = [
  "rail", "white_candle", "sea_pickle[waterlogged=false]", "torch", "oak_sign", "sugar_cane", "bamboo_sapling", "heavy_core", "repeater",
  "white_carpet", "lever", "ladder", "poppy", "end_rod", "iron_chain", "skeleton_skull",
]

/** The player looks at a wall over each block, so the bucket goes into the place in front of the wall. The eyes of who sneaks stay up in flight. */
for (const [item, sneaks] of [["water_bucket", false], ["water_bucket", true], ["lava_bucket", false]] as const) {
  test(`bucket: what gives way to a ${item}${sneaks ? ", sneaking" : ""}`, async ({ scene, player, step, check }) => {
    const places = IN_FRONT.map((block, index) => ({ block, x: (index - Math.floor(IN_FRONT.length / 2)) * 3 }))
    await scene.place(Object.fromEntries(places.flatMap(({ block, x }) => [[at([x, 0, 0]), "stone"], [at([x, 1, 0]), block], [at([x, 1, 1]), "stone"]])))
    await player.sneak(sneaks)
    const became: Record<string, string> = {}
    let from = START
    for (const { block, x } of places) {
      const feet: Pos = [x + 0.5, 1.9, -1.5]
      await flyTo({ player, step }, from, feet, lookAt(feet, [x + 0.5, 1.95, 1]))
      from = feet
      await player.hold(item)
      await player.useAhead(REACH)
      await step()
      became[block] = player.block(at([x, 1, 0]))
      await fill(player, [x, 1, 0], [x, 1, 0], "air")
    }
    check("became", became)
  })
}

test("bucket: eyes inside of water or grass", async ({ scene, player, step, check }) => {
  await scene.place({
    ...box([-1, 0, -1], [1, 3, 2], "stone"), "0 1 0": "water", "0 2 0": "water", "0 1 1": "water", "0 2 1": "water",
    ...box([5, 0, -2], [7, 0, 2], "dirt"), "6 1 0": "tall_grass[half=lower]", "6 2 0": "tall_grass[half=upper]",
  })
  await flyTo({ player, step }, START, [0.5, 1, 0.5], { yaw: 0, pitch: 0 })
  await step()
  await player.hold("bucket")
  await player.useAhead(REACH)
  await step()
  check("water", { eyes: player.block("0 2 0"), ahead: player.block("0 2 1") })
  await flyTo({ player, step }, [0.5, 1, 0.5], [6.5, 1, 0.5], { yaw: 0, pitch: 0 })
  await step()
  await player.hold("water_bucket")
  await player.useAhead(REACH)
  await step()
  check("grass", { eyes: player.block("6 2 0"), ahead: player.block("6 2 1"), behind: player.block("6 2 -1") })
})

test("water: a pig less than 0.001 deep in it falls as in air", async (context) => {
  const { scene, player, step, check } = context
  await scene.floor("stone", { size: 5 })
  for (const at of ["1 65 0", "-1 65 0", "0 65 1", "0 65 -1"]) await player.command(`setblock ${at} stone`)
  await player.command("setblock 0 65 0 water")
  await step(5)
  for (const y of ["65.8879889", "65.8877889"]) {
    await player.command(`summon pig 0.5 ${y} 0.5`)
    await step(1)
    await player.command("data get entity @e[type=pig,limit=1] Motion")
    await player.command("kill @e[type=pig]")
    await step(25)
  }
  check("motion after one tick", player.messages())
})
