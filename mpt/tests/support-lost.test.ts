import { type BlockKind, type Player, test } from "mpt"
import { at, type Blocks, type Doing, fill, leftAt, plus, type Pos, type Side, SIDE_NAMES, SIDES } from "./every-block/cells.ts"
import { blocksOf, examplesOf, FAMILY_NAMES, type Family, type Sample, usualOf, variantsOf } from "./every-block/families.ts"
import { placesAround, solidFor, type Surroundings, surroundingsOf } from "./every-block/support.ts"

/** These need no support, but hear the others break or look for players, and change by themselves. */
const RESTLESS = /sculk_(sensor|shrieker)$|^(vault|trial_spawner)$/

const calmOf = (kinds: readonly BlockKind[]): BlockKind[] => kinds.filter(({ name }) => !RESTLESS.test(name))

const ROW = 16
const GAP = 3
const START = -20
const END = START + ROW * GAP - 1

interface Cell {
  pos: Pos
  sample: Sample
  around: Surroundings
}

function blocksIn(cells: readonly Cell[]): Blocks {
  const blocks: Blocks = {}
  for (const { pos, sample, around } of cells) {
    blocks[at(pos)] = sample.state
    for (const [side, state] of Object.entries(around)) blocks[at(plus(pos, SIDES[side as Side]))] = state
    // Sugar cane wants something wet beside the block below it, and this does not flow.
    if (sample.state.startsWith("sugar_cane")) blocks[at(plus(pos, [1, -1, 0]))] = "frosted_ice"
  }
  return blocks
}

/** Long enough for everything that only waits. A dragon egg waits longest, 5 ticks. */
const WATCHED = 6

/** What becomes of each cell, tick by tick from the one in which `change` happens: `stays`, or `air after 1`. */
async function watch({ player, step }: Pick<Doing, "player" | "step">, cells: readonly Cell[], change: () => Promise<void>): Promise<string[]> {
  let before = cells.map(({ sample }) => sample.state)
  const changes: string[][] = cells.map(() => [])
  await change()
  for (let tick = 0; tick < WATCHED; tick++) {
    await step()
    const now = cells.map(({ pos }) => player.block(at(pos)))
    now.forEach((state, index) => state !== before[index] && changes[index]!.push(`${newIn(state, before[index]!)} after ${tick}`))
    before = now
  }
  return changes.map((list) => list.join(", ") || "stays")
}

/** Only the properties that changed, if it is still the same block. */
function newIn(state: string, before: string): string {
  const [name, ...properties] = state.split(/[[\],]/).filter(Boolean)
  const old = new Set(before.split(/[[\],]/))
  return old.has(name!) ? properties.filter((property) => !old.has(property)).join(" ") : name!
}

for (const family of FAMILY_NAMES) {
  test(`block: support removed on all sides (${family})`, async ({ scene, player, step, check }) => {
    const kinds = calmOf(blocksOf(family))
    const solid = solidFor(kinds)
    const cells = kinds.map(usualOf).map((sample, index): Cell => {
      const [layer, row] = [Math.floor(index / ROW / ROW), Math.floor(index / ROW) % ROW]
      return { pos: [START + 1 + (index % ROW) * GAP, 1 + layer * GAP, START + 1 + row * GAP], sample, around: surroundingsOf(sample, solid) }
    })
    await scene.place(blocksIn(cells))
    const top = cells.at(-1)!.pos[1] + 1
    const supports = new Set(cells.flatMap(({ around }) => Object.values(around)))
    const became = await watch({ player, step }, cells, async () => {
      for (const support of supports) await fill(player, [START, 0, START], [END, top, END], "air", support)
    })
    check("left of the supports", leftAt(player, cells.flatMap(({ pos, around }) => placesAround(pos, around))))
    check("becomes", Object.fromEntries(cells.map(({ sample }, index) => [sample.label, became[index]!])))
  })
}

const HELD: Family[] = [
  "doors and trapdoors",
  "buttons and plates",
  "redstone",
  "rails",
  "torches and lanterns",
  "crystals",
  "signs",
  "banners and heads",
  "beds",
  "candles and cakes",
  "carpets",
  "corals",
  "leaves",
  "small plants",
  "tall plants",
  "falling blocks",
  "fluids and fire",
  "special blocks",
  "other blocks",
]

/** The cells for one side lie in a plane at a right angle to it, so that one command takes this side away from all of them. */
function planeFor(side: Side, base: number): { cell: (index: number) => Pos; from: Pos; to: (count: number) => Pos } {
  const along = (index: number) => START + 1 + (index % ROW) * GAP
  const across = (index: number) => Math.floor(index / ROW) * GAP
  const [dx, dy, dz] = SIDES[side]
  if (dy) {
    const y = base + 1 + dy
    return { cell: (index) => [along(index), base + 1, START + 1 + across(index)], from: [START, y, START], to: (count) => [END, y, START + 2 + across(count - 1)] }
  }
  const top = (count: number) => base + 2 + across(count - 1)
  if (dx) return { cell: (index) => [0, base + 1 + across(index), along(index)], from: [dx, base, START], to: (count) => [dx, top(count), END] }
  return { cell: (index) => [along(index), base + 1 + across(index), 0], from: [START, base, dz], to: (count) => [END, top(count), dz] }
}

/** Six times the same samples, one plane for each side. `aroundOf` says what lies around a sample in the plane for `side`. */
function onEachSide(samples: readonly Sample[], aroundOf: (sample: Sample, side: Side) => Surroundings) {
  let base = 0
  const planes = SIDE_NAMES.map((side) => {
    const plane = planeFor(side, base)
    const cells = samples.map((sample, index): Cell => ({ pos: plane.cell(index), sample, around: aroundOf(sample, side) }))
    base = Math.max(...cells.map(({ pos }) => pos[1])) + 2
    return { cells, clear: (player: Player) => fill(player, plane.from, plane.to(cells.length), "air") }
  })
  return {
    cells: planes.flatMap(({ cells }) => cells),
    async clear(player: Player): Promise<void> {
      for (const { clear } of planes) await clear(player)
    },
    /** What `watch` saw, joined for each sample: `down: air after 0; else stays`. */
    bySample: (became: readonly string[]): Record<string, string> => Object.fromEntries(samples.map(({ label }, index) => [label, joined((side) => became[SIDE_NAMES.indexOf(side) * samples.length + index]!)])),
  }
}

function joined(textOf: (side: Side) => string): string {
  const [[usual], ...others] = [...Map.groupBy(SIDE_NAMES, textOf)].toSorted(([, a], [, b]) => b.length - a.length) as [[string, Side[]], ...[string, Side[]][]]
  return others.length ? [...others.map(([change, names]) => `${names.join(" ")}: ${change}`), `else ${usual}`].join("; ") : usual
}

for (const family of HELD) {
  const samplesIn = () => calmOf(examplesOf(family)).flatMap(variantsOf)

  test(`block: support removed on one side (${family})`, async ({ scene, player, step, check }) => {
    const solid = solidFor(blocksOf(family))
    const { cells, clear, bySample } = onEachSide(samplesIn(), (sample) => surroundingsOf(sample, solid))
    await scene.place(blocksIn(cells))
    check("becomes", bySample(await watch({ player, step }, cells, () => clear(player))))
  })

  test(`block: without support, news from one side (${family})`, async ({ scene, player, step, check }) => {
    // It holds nothing, and taking it away is the news.
    const { cells, clear, bySample } = onEachSide(samplesIn(), (_, side) => ({ [side]: "structure_void" }))
    await scene.place(blocksIn(cells))
    check("becomes", bySample(await watch({ player, step }, cells, () => clear(player))))
  })
}
