import { test, type Context, type Player } from "mpt"
import { data, one } from "./data/riding.ts"

// How far a player may move in one tick and what blocks the move. Each scene has a lever that is out of reach from the
// start, so the lever flips only if the server accepted the move.

const START = "0.5 1 0.5"

type Way = string | string[]

/** Tries each move from START. A list of places is several moves in one tick. */
async function tryWays({ player, step }: Pick<Context, "player" | "step">, lever: string, ways: Way[], start = START) {
  for (const way of ways) {
    await player.tryMoveTo(start)
    await step()
    for (const place of [way].flat()) await player.tryMoveTo(place)
    await step()
    await player.use(lever)
    await step()
  }
}

const EAST = { "7 0 0": "stone", "7 1 0": "lever[face=floor]" }
const HIGH = { "0 8 1": "stone", "0 9 1": "lever[face=floor]" }

test("move: refused into a block, click uses the old position", async ({ scene, player, step }) => {
  await scene.place({ "8 0 0": "stone", "8 1 0": "lever[face=floor]", "5 2 0": "stone" })
  await player.tryMoveTo("5.5 2 0.5")
  await step()
  await player.use("8 1 0")
  await step(3)
  await player.tryMoveTo("3.5 2 0.5")
  await player.use("8 1 0")
  await step()
})

test("move: accepted near a block, click uses the new position", async ({ scene, player, step }) => {
  await scene.place({ "8 0 0": "stone", "8 1 0": "lever[face=floor]", "5 0 0": "stone" })
  await player.tryMoveTo("5.5 2 0.5")
  await step()
  await player.use("8 1 0")
  await step(3)
})

test("move: refused when too long, click uses the old position", async ({ scene, player, step }) => {
  await scene.place({ "14 0 0": "stone", "14 1 0": "lever[face=floor]" })
  await player.tryMoveTo("11.5 2 0.5")
  await step()
  await player.use("14 1 0")
  await step(3)
  await player.tryMoveTo("9 2 0.5")
  await player.use("14 1 0")
  await step()
})

test("move: one move per tick may be up to 10 blocks long", async ({ scene, player, step }) => {
  await scene.place({ "14 0 0": "stone", "14 1 0": "lever[face=floor]", "0 12 1": "stone", "0 13 1": "lever[face=floor]" })
  await tryWays({ player, step }, "14 1 0", ["10.4 1 0.5", "10.6 1 0.5", "10.5 1 0.5", "10.4 3 0.5", "12.5 1 0.5"])
  await tryWays({ player, step }, "0 13 1", ["0.5 10.9 0.5", "0.5 11.1 0.5"])
})

test("move: limit for several moves in one tick", async ({ scene, player, step }) => {
  await scene.place({ "18 0 0": "stone", "18 1 0": "lever[face=floor]", "24 0 0": "stone", "24 1 0": "lever[face=floor]" })
  const far = (last: number, moves: number) => Array.from({ length: moves }, (_, i) => `${0.5 + (last * Math.sqrt(i + 1)) / Math.sqrt(moves)} 1 0.5`)
  await tryWays({ player, step }, "18 1 0", [far(14, 2), far(14.3, 2), far(17.2, 3), far(17.5, 3)])
  await tryWays({ player, step }, "24 1 0", [far(22.2, 5), far(22.6, 5)])
})

test("move: back-and-forth moves in one tick do not add up", async ({ scene, player, step }) => {
  await scene.place(EAST)
  await tryWays({ player, step }, "7 1 0", [["9.5 1 0.5", "0.5 1 0.5", "9.5 1 0.5", "3.5 1 0.5"]])
})

test("move: a refused move, then more moves in the same tick", async ({ scene, player, step }) => {
  await scene.place({ ...EAST, "2 1 0": "stone" })
  await tryWays({ player, step }, "7 1 0", [["2.5 1 0.5", "3.5 1 0.5"], ["3.5 1 0.5", "2.5 1 0.5"], ["1.5 1 0.5", "2.5 1 0.5", "3.5 1 0.5"]])
})

test("move: first move after a teleport command may be longer", async ({ scene, player, step }) => {
  await scene.place({ "18 0 0": "stone", "18 1 0": "lever[face=floor]" })
  for (const x of ["14.4", "15.6"]) {
    await player.command("tp @s 1.5 65 1.5")
    await step(3)
    await player.tryMoveTo(`${x} 1 0.5`)
    await step()
    await player.use("18 1 0")
    await step()
  }
  await player.command("tp @s 1.5 65 1.5")
  await step(2)
  await player.tryMoveTo("1.5 1 0.5")
  await step(2)
  await tryWays({ player, step }, "18 1 0", ["12.7 1 0.5"], "0.5 1 0.5")
})

test("move: a click in the tick of a refused move does nothing", async ({ scene, player, step }) => {
  await scene.place({ "0 0 2": "stone", "0 1 2": "lever[face=floor]", "4 1 0": "stone", "1 0 2": "stone" })
  await player.use("0 1 2")
  await player.tryMoveTo("4.5 1 0.5")
  await player.use("0 1 2")
  await player.break("1 0 2")
  await step()
  await player.use("0 1 2")
  await step()
})

for (const [name, put] of [
  ["a refused move", (player: Player) => player.tryMoveTo("28.5 1 3.5", { ground: true })],
  ["a teleport", (player: Player) => player.command("tp Tester 3.5 65 4.5 -90 30")],
] as const) {
  for (const [kind, food, kept] of [["pig", "carrot", "Health"], ["furnace_minecart", "coal", "Fuel"]] as const) {
    test(`move: ${kind} struck and used in the tick of ${name}`, async (context) => {
      const { scene, player, step, check } = context
      const blocks: Record<string, string> = {}
      for (let x = 1; x <= 8; x++) for (let z = 2; z <= 4; z++) blocks[`${x} 0 ${z}`] = "stone"
      await scene.place(blocks)
      await player.command("gamemode survival")
      await player.moveTo("2.5 1 3.5", { yaw: -90, pitch: 30, ground: true })
      await player.give(food, 2, { slot: "hotbar.0" })
      await scene.spawn(kind, "4.5 1 3.5", kind === "pig" ? "{NoAI:1b}" : "{}")
      await step(3)
      await put(player)
      await player.attack(kind)
      await player.interact(kind)
      await step(2)
      check("left in the hand", player.inventory)
      check("the other", await data(context, one(kind), kept, "Motion"))
    })
  }
}

test("move: may pass through a wall but not end inside it", async ({ scene, player, step }) => {
  await scene.place({ ...EAST, "2 1 0": "stone", "2 2 0": "stone", "2 3 0": "stone" })
  await tryWays({ player, step }, "7 1 0", ["3.5 1 0.5", "2.5 1 0.5", "1.8 1 0.5", "3.25 1 0.5", "3.35 1 0.5", "2.5 1 1.25", "2.5 1 1.35", "2.5 4 0.5", "2.5 3.9 0.5"])
})

test("move: collision uses the whole player height", async ({ scene, player, step }) => {
  await scene.place({ ...EAST, "2 1 0": "stone", "2 4 0": "stone" })
  await tryWays({ player, step }, "7 1 0", ["2.5 2 0.5", "2.5 1.9 0.5", "2.5 2.15 0.5", "2.5 2.25 0.5", "2.5 5 0.5", "2.5 4.9 0.5"])
})

test("move: may pass through a ceiling but not end inside it", async ({ scene, player, step }) => {
  await scene.place({ ...HIGH, "0 5 0": "stone" })
  await tryWays({ player, step }, "0 9 1", ["0.5 4.1 0.5", "0.5 3.1 0.5", "0.5 6 0.5"])
})

/** Moves to several places inside or beside the block at 3 1 0. */
const PLACES = ["3.5 1 0.5", "3.5 1.05 0.5", "3.5 1.2 0.5", "3.5 1.95 0.5", "3.5 2.05 0.5", "3.5 2.45 0.5", "3.5 2.55 0.5",
  "3.5 1 0.45", "3.5 1 0.55", "3.45 1 0.5", "3.55 1 0.5", "3.8 1 0.8", "3.2 1 0.2"]

const BLOCKS = [
  "stone", "note_block", "redstone_lamp", "redstone_block", "observer[facing=east]", "honey_block", "redstone_wire", "lever[face=floor]",
  "stone_button[face=floor]", "redstone_torch", "repeater", "comparator", "oak_fence_gate[facing=south]", "oak_fence_gate[facing=east]",
  "oak_fence_gate[facing=south,open=true]", "oak_trapdoor[half=bottom]", "oak_trapdoor[half=top]", "oak_trapdoor[facing=south,open=true]",
  "oak_trapdoor[facing=west,open=true]", "piston[facing=up]", "piston[facing=east]",
]

for (const block of BLOCKS) {
  test(`move: block in the way (${block})`, async ({ scene, player, step }) => {
    await scene.place({ ...EAST, "3 0 0": "stone", "3 1 0": block })
    await tryWays({ player, step }, "7 1 0", PLACES)
  })
}

for (const [facing, hinge, open] of [
  ["south", "left", false], ["east", "left", false], ["south", "left", true], ["south", "right", true], ["east", "left", true],
] as const) {
  test(`move: door in the way (${open ? "open" : "closed"}, ${facing}, hinge ${hinge})`, async ({ scene, player, step }) => {
    const door = (half: string) => `oak_door[facing=${facing},half=${half},hinge=${hinge},open=${open}]`
    await scene.place({ ...EAST, "3 0 0": "stone", "3 1 0": door("lower"), "3 2 0": door("upper") })
    await tryWays({ player, step }, "7 1 0", PLACES)
  })
}

test("move: extended piston in the way", async ({ scene, player, step }) => {
  await scene.place({ ...EAST, "3 1 0": "piston[facing=up,extended=true]", "3 2 0": "piston_head[facing=up]", "3 0 0": "redstone_block" })
  await tryWays({ player, step }, "7 1 0", ["3.5 3 0.5", "3.5 2.9 0.5", "3.5 1.8 1.1", "3.5 2 0.95", "3.5 2 1.25", "3.5 2 1.35"])
})

test("move: from inside a block, may leave but not enter another", async ({ scene, player, step }) => {
  await scene.place({ ...EAST, "2 1 0": "stone", "3 1 0": "stone" })
  for (const way of ["2.9 1.5 0.5", "2.65 1 0.5", "2.65 1.4 0.5", "2.4 1 0.4", "2.5 2 0.5", "4.5 1 0.5"]) {
    await player.command("tp @s 3.5 65 1.5")
    await step(2)
    await player.tryMoveTo(way)
    await step()
    // The next move is only accepted from inside the block at 2 1 0.
    await player.tryMoveTo("2.5 1 0.5")
    await step()
    await player.tryMoveTo("4.5 3 0.5")
    await step()
    await player.use("7 1 0")
    await step()
  }
})

/** Commands count from the corner of the world, scenes from their own. */
function inWorld(place: string) {
  const [x, y, z] = place.split(" ").map(Number)
  return `${x! + 1} ${y! + 64} ${z! + 1}`
}

/** The sides of a shaft around 1 1, two blocks high. */
const SHAFT = Object.fromEntries(
  [1, 2].flatMap((y) => ["0 0", "1 0", "2 0", "0 1", "2 1", "0 2", "1 2", "2 2"].map((side) => [side.replace(" ", ` ${y} `), "stone"])),
)

for (const [name, sides, inside, by] of [
  ["2 blocks", {}, ["1 1 1", "1 2 1"], 0.375],
  ["2 blocks, bigger steps", {}, ["1 1 1", "1 2 1"], 1],
  ["2 blocks, in a shaft", SHAFT, ["1 1 1", "1 2 1"], 0.375],
  ["3 blocks", {}, ["1 1 1", "1 2 1", "1 3 1"], 0.375],
  ["head only", {}, ["1 2 1"], 0.375],
  ["feet and above the head", {}, ["1 1 1", "1 3 1"], 0.375],
] as const) {
  test(`move: flying up out of blocks (${name})`, async ({ scene, player, step }) => {
    await scene.place({ ...sides, "1 8 1": "stone", "1 9 1": "lever[face=floor]" })
    await player.command("tp @s 2.5 65 2.5")
    await step(2)
    for (const place of inside) await player.command(`setblock ${inWorld(place)} stone`)
    await step(2)
    // The lever is in reach from above 1.38.
    for (let y = 1 + by; y <= 5; y += by) {
      await player.tryMoveTo(`1.5 ${y} 1.5`)
      await step()
      await player.use("1 9 1")
      await step()
    }
  })
}

/** A tunnel along x, one block high. Its lever is in reach from x 2.1 on. */
const TUNNEL = {
  ...Object.fromEntries([0, 1, 2, 3, 4, 5, 6].flatMap((x) => [[`${x} 0 1`, "stone"], [`${x} 2 1`, "stone"]])),
  "8 0 1": "stone", "8 1 1": "lever[face=floor]",
}

type Doing = Pick<Context, "player" | "step">

const teleport = ({ player }: Doing, place: string) => player.command(`tp @s ${inWorld(place)}`)
const put = ({ player }: Doing, place: string, block = "stone") => player.command(`setblock ${inWorld(place)} ${block}`)

/** Moves 0.3 along the tunnel in each tick and tries the lever after every move. */
async function crawl({ player, step }: Doing, from: number, steps: number) {
  for (let i = 1; i <= steps; i++) {
    await player.tryMoveTo(`${from + 0.3 * i} 1 1.5`)
    await step()
    await player.use("8 1 1")
    await step()
  }
}

test("pose: stays crawling when a block appears at the feet", async (doing) => {
  await doing.scene.place(TUNNEL)
  await teleport(doing, "1.5 1 1.5")
  await doing.step(3)
  await put(doing, "1 1 1")
  await doing.step(3)
  await crawl(doing, 1.5, 5)
})

test("pose: crawling player moves on in the tick a block appears", async (doing) => {
  await doing.scene.place(TUNNEL)
  await teleport(doing, "1.5 1 1.5")
  await doing.step(3)
  await put(doing, "1 1 1")
  await crawl(doing, 1.5, 3)
})

test("pose: stays standing when teleported into a filled tunnel", async (doing) => {
  await doing.scene.place({ ...TUNNEL, "1 1 1": "stone" })
  await teleport(doing, "1.5 6 1.5")
  await doing.step(3)
  await teleport(doing, "1.5 1 1.5")
  await doing.step(3)
  await crawl(doing, 1.5, 3)
  // With room again the player starts to crawl, and keeps crawling.
  await put(doing, "1 1 1", "air")
  await doing.step(3)
  await put(doing, "1 1 1")
  await doing.step(3)
  await crawl(doing, 1.5, 3)
})

test("pose: teleport between tunnels, direct and via a tick outside", async (doing) => {
  await doing.scene.place({ ...TUNNEL, "1 1 1": "stone" })
  await teleport(doing, "5.5 1 1.5")
  await doing.step(3)
  await teleport(doing, "1.5 6 1.5")
  await teleport(doing, "1.5 1 1.5")
  await doing.step(3)
  await crawl(doing, 1.5, 3)
  await teleport(doing, "5.5 1 1.5")
  await doing.step(3)
  await teleport(doing, "1.5 6 1.5")
  await doing.step()
  await teleport(doing, "1.5 1 1.5")
  await doing.step(3)
  await crawl(doing, 1.5, 3)
})

test("pose: out of a tunnel and back in, in one tick and in two", async (doing) => {
  const { scene, player, step } = doing
  await scene.place({ ...TUNNEL, "-1 0 1": "stone", "-1 1 1": "lever[face=floor]" })
  await teleport(doing, "6.5 1 1.5")
  await step(3)
  for (const place of ["7.5 1 1.5", "7.5 3 1.5", "7.5 1 1.5", "4.5 1 1.5"]) await player.tryMoveTo(place)
  await step()
  await player.use("-1 1 1")
  await step()
  await player.tryMoveTo("7.5 1 1.5")
  await step()
  await player.tryMoveTo("4.5 1 1.5")
  await step()
  await player.use("-1 1 1")
  await step()
})

test("pose: spectator stands, also back in creative inside a block", async (doing) => {
  await doing.scene.place(TUNNEL)
  await teleport(doing, "1.5 1 1.5")
  await doing.step(3)
  await doing.player.command("gamemode spectator")
  await doing.step(3)
  await put(doing, "1 1 1")
  await doing.step()
  await doing.player.command("gamemode creative")
  await doing.step(3)
  await crawl(doing, 1.5, 3)
})

for (const [name, blocks] of [["in a block", ["1 1 1"]], ["open tunnel", []]] as const) {
  test(`pose: crawling again after spectator mode (${name})`, async (doing) => {
    await doing.scene.place(TUNNEL)
    await teleport(doing, "1.5 1 1.5")
    await doing.step(3)
    for (const place of blocks) await put(doing, place)
    await doing.step(3)
    for (const mode of ["spectator", "creative"]) {
      await doing.player.command(`gamemode ${mode}`)
      await doing.step(3)
    }
    await crawl(doing, 1.5, 3)
  })
}

// A move updates the pose, so only the first move out of the old place shows which height the player had.
for (const [name, open, heights] of [["opens", false, [1.9, 2.5]], ["closes", true, [1.6, 1.3]]] as const) {
  test(`pose: height changes with the fence gate above (${name})`, async (doing) => {
    const { scene, player, step } = doing
    // The first lever is in reach from above 1.38, the second one from above 2.4.
    await scene.place({
      "1 2 1": `oak_fence_gate[open=${open}]`, "1 4 1": "stone", "1 8 1": "stone", "1 9 1": "lever[face=floor]", "2 9 1": "stone",
      "2 10 1": "lever[face=floor]",
    })
    await teleport(doing, "1.5 1 1.5")
    await step(3)
    await player.use("1 2 1")
    await step(3)
    if (!open) await put(doing, "1 1 1")
    await step(3)
    for (const height of heights) {
      await player.tryMoveTo(`1.5 ${height} 1.5`)
      await step()
      await player.use("1 9 1")
      await player.use("2 10 1")
      await step()
    }
  })
}

test("pose: crawling starts the tick after a ceiling block appears", async (doing) => {
  const { scene, player, step } = doing
  // In reach from above 1.38.
  await scene.place({ "1 8 1": "stone", "1 9 1": "lever[face=floor]" })
  for (const waits of [false, true]) {
    await teleport(doing, "1.5 1 1.5")
    await step(3)
    await put(doing, "1 2 1")
    if (waits) await step()
    await player.tryMoveTo("1.5 1.75 1.5")
    await step()
    await player.use("1 9 1")
    await step()
    await put(doing, "1 2 1", "air")
    await step()
  }
})

test("move: spectators pass through blocks, same distance limit", async ({ scene, player, step }) => {
  await scene.place({ "3 1 0": "stone", "14 0 0": "stone", "14 1 0": "lever[face=floor]" })
  for (const way of [["10.2 1 0.5"], ["3.5 1 0.5", "10.4 1 0.5"], ["10.7 1 0.5"]]) {
    await player.tryMoveTo(START)
    await step()
    await player.command("gamemode spectator")
    await step()
    for (const place of way) {
      await player.tryMoveTo(place)
      await step()
    }
    await player.command("gamemode creative")
    await step()
    await player.use("14 1 0")
    await step()
  }
})

/** Tries each way in a mode without flying. A list of places is several moves in one tick. */
async function walkWays({ player, step }: Doing, ways: Way[], { mode = "survival", rest = 0, lever = "8 1 0" } = {}) {
  await player.command(`gamemode ${mode}`)
  for (const way of ways) {
    await player.command(`tp @s ${inWorld(START)}`)
    await step(3)
    // The client's answer to the teleport arrives only now.
    if (rest) await step(rest)
    for (const place of [way].flat()) await player.tryMoveTo(place)
    await step()
    await player.use(lever)
    await step()
  }
}

const STRIP = Object.fromEntries([-1, 0, 1, 2].flatMap((z) => [-1, 0, 1, 2, 3, 4, 5, 6, 7, 8].map((x) => [`${x} 0 ${z}`, "stone"])))
const FAR_LEVER = { ...STRIP, "8 1 0": "lever[face=floor]" }
const WALL = Object.fromEntries([-1, 0, 1].flatMap((z) => [1, 2].map((y) => [`4 ${y} ${z}`, "stone"])))

for (const mode of ["survival", "adventure"]) {
  test(`move: walks through a wall or over it (${mode})`, async (doing) => {
    await doing.scene.place({ ...FAR_LEVER, ...WALL })
    await walkWays(doing, ["5.5 1 0.5", ["0.5 3 0.5", "5.5 3 0.5", "5.5 1 0.5"], ["0.5 3 0.5", "5.5 1 0.5"], "5.5 3 0.5", "4.5 3 0.5"], { mode })
  })
}

test("move: walks past a pillar and around its corner", async (doing) => {
  await doing.scene.place({ ...FAR_LEVER, "4 1 0": "stone", "4 2 0": "stone" })
  await walkWays(doing, [["0.5 1 1.25", "5.5 1 1.25"], ["0.5 1 1.35", "5.5 1 1.35"], "4.5 1 2.5", ["0.5 1 2.5", "4.5 1 2.5"], ["3.5 1 0.5", "4.5 1 2.5"]])
})

test("move: may be stopped a quarter of a block before the end", async (doing) => {
  await doing.scene.place({ ...FAR_LEVER, "4 1 0": "stone", "4 2 0": "stone" })
  await walkWays(doing, ["3.94 1 1.35", "3.96 1 1.35"])
})

test("move: walks away from a wall that it touches already", async (doing) => {
  // The lever at 8 1 0 can be reached from this side of the wall.
  await doing.scene.place({ ...STRIP, "10 0 0": "stone", "10 1 0": "lever[face=floor]", ...WALL })
  await walkWays(doing, [["3.7 1 0.5", "5.5 1 0.5"], ["3.69 1 0.5", "5.5 1 0.5"]], { lever: "10 1 0" })
})

for (const block of ["repeater", "oak_trapdoor[half=bottom]", "oak_trapdoor[half=top]"]) {
  test(`move: walks up a step (${block})`, async (doing) => {
    await doing.scene.place({ ...FAR_LEVER, "4 1 0": block })
    // Only who stands steps up, and that begins a tick after the answer to a teleport.
    await walkWays(doing, ["5.5 1 0.5"])
    await walkWays(doing, ["5.5 1 0.5", ["0.5 1.1 0.5", "5.5 1.1 0.5"], ["0.5 1.2 0.5", "5.5 1.2 0.5"], ["0.5 2 0.5", "5.5 2 0.5"]], { rest: 1 })
  })
}

test("move: sneaks from the open into a gap one and a half blocks high", async (doing) => {
  const roof = Object.fromEntries([-1, 0, 1].flatMap((z) => [4, 5, 6].map((x) => [`${x} 2 ${z}`, "stone_slab[type=top]"])))
  await doing.scene.place({ ...FAR_LEVER, ...roof })
  await doing.player.sneak()
  await walkWays(doing, ["4.5 1 0.5", ["2.5 1 0.5", "5.5 1 0.5"]])
})

test("move: goes straight up through a ceiling in survival mode", async (doing) => {
  await doing.scene.place({ ...STRIP, "0 5 0": "stone", "8 8 0": "stone", "8 9 0": "lever[face=floor]" })
  await doing.player.command("gamemode survival")
  for (const way of [["0.5 6 0.5", "5.5 6 0.5"], ["0.5 4.5 0.5", "5.5 6 0.5"]]) {
    await doing.player.command(`tp @s ${inWorld(START)}`)
    await doing.step(3)
    for (const place of way) await doing.player.tryMoveTo(place)
    await doing.step()
    await doing.player.use("8 9 0")
    await doing.step()
  }
})
