import { test } from "mpt"
import { clickCells, tableOf } from "./every-block/by-hand.ts"
import { at, plus, type Pos, SIDES } from "./every-block/cells.ts"

const COPPER = ["", "exposed_", "weathered_", "oxidized_"].flatMap((age) => ["", "waxed_"].map((wax) => `${wax}${age}copper_chest`))
const CHESTS = ["chest", "trapped_chest", "ender_chest", ...COPPER]

const YAW = 180
const ON_TOP = { face: "up", at: "0.4 1 0.4" } as const

test("chest: pairs with another kind", async (context) => {
  const entries = CHESTS.flatMap((first) => CHESTS.map((second) => ({ first, second })))
  const texts = await clickCells(context, entries, {
    look: { yaw: YAW, pitch: 40 },
    blocks: ({ first }, pos) => ({ [at(plus(pos, SIDES.down))]: "stone", [at(plus(pos, SIDES.east))]: `${first}[facing=south]` }),
    hold: ({ second }) => second,
    click: (_, pos) => [plus(pos, SIDES.down), ON_TOP],
    self: ({ second }) => second,
  })
  context.check("becomes", tableOf(entries.map(({ first, second }) => `${second}-beside-${first}`), texts))
})

const FACINGS = ["north", "south", "west", "east"] as const
const STATES = FACINGS.flatMap((facing) => ["single", "left", "right"].map((type) => `chest[facing=${facing},type=${type}]`))
const WHERE = { west: SIDES.west, east: SIDES.east, north: SIDES.north, south: SIDES.south }

for (const sneaks of [false, true]) {
  test(`chest: pairs with the chest beside it (${sneaks ? "sneaking" : "standing"})`, async (context) => {
    const entries = STATES.flatMap((state) => Object.entries(WHERE).map(([side, offset]) => ({ state, side: side as keyof typeof WHERE, offset })))
    const opposite = { west: "east", east: "west", north: "south", south: "north" } as const
    const points = { west: "1 0.25 0.4", east: "0 0.25 0.4", north: "0.4 0.25 1", south: "0.4 0.25 0" }
    const texts = await clickCells(context, entries, {
      room: 4,
      above: 1.4,
      sneaks,
      look: { yaw: YAW, pitch: 40 },
      blocks: ({ state, offset }, pos: Pos) => ({ [at(plus(pos, SIDES.down))]: "stone", [at(plus(pos, offset))]: state }),
      hold: () => "chest",
      // Only a sneaking player can click the chest itself, a standing one would open it.
      click: ({ side, offset }, pos) => (sneaks ? [plus(pos, offset), { face: opposite[side], at: points[side] }] : [plus(pos, SIDES.down), ON_TOP]),
      self: () => "chest",
    })
    context.check("becomes", tableOf(entries.map(({ state, side }) => `${side}:${state.slice(6, -1).replace(/facing=|type=/g, "")}`), texts))
  })
}
