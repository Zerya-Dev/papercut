import { type BlockKind, type Context, everyBlock, test, withProperties } from "mpt"
import { describer, flyTo, lookAt, START as BEGIN, tableOf, wayPoint } from "./every-block/by-hand.ts"
import { at, type Blocks, fill, plus, type Pos, type Side, SIDE_NAMES, SIDES } from "./every-block/cells.ts"
import { blocksOf, examplesIn, FAMILY_NAMES, type Sample, usualOf, variantsOf } from "./every-block/families.ts"
import { nameOf, surroundingsOf } from "./every-block/support.ts"

const ROUND = ["north", "south", "west", "east"] as const

/** These jump, fall, listen, or never reach a client. */
const RESTLESS = /^(dragon_egg|void_air|cave_air|air)$|sculk_(sensor|shrieker)$|^(vault|trial_spawner)$/

const steady = (kinds: readonly BlockKind[]): BlockKind[] => kinds.filter(({ name }) => !RESTLESS.test(name))
const isLoggable = ({ properties }: BlockKind): boolean => properties.has("waterlogged")

/** The block in a pit, so that water does not leave its cell. */
function inPit(sample: Sample, pos: Pos): Blocks {
  const around = { ...Object.fromEntries(SIDE_NAMES.map((side) => [side, "stone"])), ...surroundingsOf(sample, "stone"), up: "air" }
  return { ...Object.fromEntries(Object.entries(around).map(([side, state]) => [at(plus(pos, SIDES[side as Side])), state])), [at(pos)]: sample.state }
}

/** As far as a player in creative reaches. */
const REACH = 5

/** Uses a bucket on every sample, from right above it, because a bucket works on what the player looks at. */
async function pour({ scene, player, step }: Pick<Context, "scene" | "player" | "step">, bucket: string, samples: readonly Sample[]): Promise<Record<string, string>> {
  const cells = samples.map((sample, index) => {
    const { row, along, layer } = wayPoint(index, { rows: 20, inRow: 20 })
    return { sample, pos: [row * 3 - 30, layer * 6 + 1, along * 3 - 30] as Pos }
  })
  const blocks: Blocks = Object.assign({}, ...cells.map(({ sample, pos }) => inPit(sample, pos)))
  await scene.place(blocks)
  const describe = describer(player, blocks)
  const became: string[] = []
  let from = BEGIN
  for (const { sample, pos } of cells) {
    const feet = plus(pos, [0.5, 2.2, -0.5])
    await flyTo({ player, step }, from, feet, lookAt(feet, plus(pos, [0.5, 0.4, 0.5])))
    from = feet
    await player.hold(bucket)
    await player.useAhead(REACH)
    await step()
    became.push(describe(pos, nameOf(sample.state)))
    // Before what was poured flows to the next pit.
    await fill(player, plus(pos, [-1, 0, -1]), plus(pos, [1, 1, 1]), "air")
  }
  return tableOf(samples.map(({ label }) => label), became)
}

for (const family of FAMILY_NAMES) {
  test(`block: clicked with a water bucket (${family})`, { timeout: 120_000 }, async (context) => {
    context.check("becomes", await pour(context, "water_bucket", steady(blocksOf(family)).map(usualOf)))
  })
}

test("block: clicked with an empty bucket while waterlogged", { timeout: 120_000 }, async (context) => {
  const samples = examplesIn(steady(everyBlock()).filter(isLoggable)).map((kind) => ({ label: kind.name, state: withProperties(usualOf(kind).state, { waterlogged: "true" }) }))
  context.check("becomes", await pour(context, "bucket", samples))
})

const ROW = 16
const GAP = 4
const START = -32
const END = START + ROW * GAP - 1

/** Water leaves a block after 5 ticks, and reaches the next cell in 10. */
const FIRST_FLOW = 6

const FLOORS = { "on a floor": "stone", "over nothing": "air" }

for (const family of FAMILY_NAMES) {
  const loggable = steady(blocksOf(family)).filter(isLoggable)
  if (loggable.length === 0) continue
  for (const [name, floor] of Object.entries(FLOORS)) {
    test(`water: leaves a waterlogged block, ${name} (${family})`, { timeout: 120_000 }, async ({ scene, player, step, check }) => {
      const samples = examplesIn(loggable).flatMap(variantsOf).map(({ label, state }) => ({ label, state: withProperties(state, { waterlogged: "true" }) }))
      const cells = samples.map((sample, index) => {
        const pos: Pos = [START + 1 + (index % ROW) * GAP, 1 + Math.floor(index / ROW / ROW) * GAP, START + 1 + (Math.floor(index / ROW) % ROW) * GAP]
        return { sample, pos }
      })
      const blocks: Blocks = {}
      for (const { sample, pos } of cells) {
        blocks[at(pos)] = sample.state
        // Taking it away is the news that starts the water.
        blocks[at(plus(pos, SIDES.up))] = "structure_void"
        if (floor === "air") continue
        for (const offset of [SIDES.down, ...ROUND.map((side) => plus(SIDES[side], SIDES.down))]) blocks[at(plus(pos, offset))] = floor
      }
      await scene.place(blocks)
      await fill(player, [START, 0, START], [END, cells.at(-1)!.pos[1] + 1, END], "air", "structure_void")
      await step(FIRST_FLOW)
      const flowsTo = (pos: Pos) => SIDE_NAMES.filter((side) => player.block(at(plus(pos, SIDES[side]))).startsWith("water")).join(" ") || "nowhere"
      check("flows", Object.fromEntries(cells.map(({ sample, pos }) => [sample.label, player.block(at(pos)).includes("waterlogged=true") ? flowsTo(pos) : `${player.block(at(pos))}: ${flowsTo(pos)}`])))
    })
  }
}
