import { test } from "mpt"
import { clickCells, describer, tableOf } from "./every-block/by-hand.ts"
import { at, type Blocks, plus, type Pos, SIDES } from "./every-block/cells.ts"

const TARGETS: Pos[] = [
  [2, 1, 1],
  [2, 1, 4],
  [-3, 1, 1],
  [-3, 1, 4],
  [-1, 1, 3],
]
const STAND = "-0.5 2 -0.5"

/** Places each block on a stone of its own, which lies at the lower side of the player. */
function onStones(items: readonly string[]): { blocks: Blocks; cells: { item: string; stone: Pos; pos: Pos }[] } {
  const cells = items.map((item, index) => ({ item, stone: TARGETS[index]!, pos: plus(TARGETS[index]!, SIDES.up) }))
  return { blocks: Object.fromEntries(cells.map(({ stone }) => [at(stone), "stone"])), cells }
}

const LOOKED_AT = ["dispenser", "furnace", "crafter", "oak_sign", "ladder"]

const BETWEEN = [
  ...[45, 135, 225, 315].flatMap((yaw) => [0, 45, -45].map((pitch) => ({ yaw, pitch }))),
  ...[0, 90, 180, 270].flatMap((yaw) => [45, -45].map((pitch) => ({ yaw, pitch }))),
  ...[11.25, 33.75, 191.25, 348.75].map((yaw) => ({ yaw, pitch: 0 })),
]

for (const { yaw, pitch } of BETWEEN) {
  test(`block: placed looking between directions (yaw ${yaw}${pitch < 0 ? ", up" : pitch > 0 ? ", down" : ""})`, async ({ scene, player, step, check }) => {
    const { blocks, cells } = onStones(LOOKED_AT)
    await scene.place(blocks)
    await player.moveTo(STAND, { yaw, pitch })
    await step(2)
    for (const { item, stone } of cells) {
      await player.hold(item)
      await player.use(at(stone), item === "ladder" ? { face: "north" } : {})
    }
    await step()
    const describe = describer(player, blocks)
    check("becomes", Object.fromEntries(cells.map(({ item, stone, pos }) => [item, describe(item === "ladder" ? plus(stone, SIDES.north) : pos, item)])))
  })
}

test("block: placed in the tick in which the player turns", async ({ scene, player, step, check }) => {
  const items = ["dispenser", "furnace", "oak_sign", "oak_stairs", "barrel"]
  const { blocks, cells } = onStones(items)
  await scene.place(blocks)
  await player.moveTo(STAND, { yaw: 0, pitch: 0 })
  await step(2)
  await player.moveTo(STAND, { yaw: 90, pitch: 10 })
  for (const { item, stone } of cells) {
    await player.hold(item)
    await player.use(at(stone))
  }
  await step()
  const describe = describer(player, blocks)
  check("becomes", Object.fromEntries(cells.map(({ item, pos }) => [item, describe(pos, item)])))
})

const HEIGHTS = [0, 0.4375, 0.49999, 0.5, 0.50001, 0.5625, 1]
const HALVED = ["oak_slab", "oak_stairs", "oak_trapdoor"]

test("block: half follows the clicked height", async (context) => {
  const entries = HALVED.flatMap((item) => HEIGHTS.map((height) => ({ item, height })))
  const texts = await clickCells(context, entries, {
    blocks: (_, pos) => ({ [at(plus(pos, SIDES.south))]: "stone" }),
    hold: ({ item }) => item,
    click: ({ height }, pos) => [plus(pos, SIDES.south), { face: "north", at: `0.4 ${height} 0` }],
    self: ({ item }) => item,
  })
  context.check("becomes", tableOf(entries.map(({ item, height }) => `${item}:${height}`), texts))
})

test("block: slab clicked with a slab, by side and height", async (context) => {
  const faces = { up: "0.4 1 0.4", down: "0.4 0 0.4", low: "0.4 0.25 0", middle: "0.4 0.5 0", high: "0.4 0.75 0" }
  const entries = ["oak_slab", "birch_slab"].flatMap((item) =>
    ["bottom", "top", "double"].flatMap((type) => Object.entries(faces).map(([name, point]) => ({ item, type, name, point }))),
  )
  const texts = await clickCells(context, entries, {
    room: 4,
    blocks: ({ type }, pos) => ({ [at(pos)]: `oak_slab[type=${type}]` }),
    hold: ({ item }) => item,
    click: ({ name, point }, pos) => [pos, { face: name === "up" || name === "down" ? name : "north", at: point }],
    self: ({ item }) => item,
  })
  context.check("becomes", tableOf(entries.map(({ item, type, name }) => `${item}:${type}:${name}`), texts))
})

const YAWS = { south: 0, west: 90, north: 180, east: 270 } as const

for (const [side, yaw] of Object.entries(YAWS)) {
  test(`block: bed needs a free second cell (${side})`, async (context) => {
    const second = ["air", "stone", "short_grass", "water", "oak_slab", "snow[layers=1]", "red_bed"]
    const texts = await clickCells(context, second, {
      room: 4,
      above: 1.4,
      look: { yaw, pitch: 30 },
      blocks: (state, pos) => ({
        [at(plus(pos, SIDES.down))]: "stone",
        [at(plus(plus(pos, SIDES[side as keyof typeof YAWS]), SIDES.down))]: "dirt",
        ...(state !== "air" && { [at(plus(pos, SIDES[side as keyof typeof YAWS]))]: state }),
      }),
      hold: () => "red_bed",
      click: (_, pos) => [plus(pos, SIDES.down), { face: "up", at: "0.4 1 0.4" }],
      self: () => "red_bed",
    })
    context.check("becomes", Object.fromEntries(second.map((state, index) => [state, texts[index]!])))
  })
}
