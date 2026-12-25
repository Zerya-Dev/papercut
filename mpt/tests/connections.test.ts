import { test } from "mpt"
import { at, type Blocks, fill, plus, type Pos, SIDES } from "./every-block/cells.ts"
import { FAMILY_NAMES, type Sample, samplesOf } from "./every-block/families.ts"

const PROBES = ["oak_fence", "glass_pane", "cobblestone_wall"] as const
const AROUND = ["north", "south", "west", "east"] as const

const ROW = 16
const GAP = 4

const cell = (index: number, height = 2): Pos => [(index % ROW) * GAP - 16, Math.floor(index / ROW / ROW) * height, (Math.floor(index / ROW) % ROW) * GAP - 16]

for (const family of FAMILY_NAMES) {
  test(`block: fence, pane, wall connect to it (${family})`, async ({ scene, player, step, check }) => {
    const samples = samplesOf(family)
    const cells = PROBES.flatMap((probe) => samples.map((sample) => ({ probe, sample }))).map((entry, index) => ({ ...entry, pos: cell(index) }))
    const blocks: Blocks = {}
    for (const { probe, sample, pos } of cells) {
      blocks[at(pos)] = probe
      for (const side of AROUND) blocks[at(plus(pos, SIDES[side]))] = sample.state
    }
    await scene.place(blocks)
    const top = cells.at(-1)!.pos[1]
    for (const probe of PROBES) await fill(player, [-17, 0, -17], [ROW * GAP - 17, top, ROW * GAP - 17], probe, probe)
    await step()
    const seen = (sample: Sample) => cells.filter((entry) => entry.sample === sample).map(({ probe, pos }) => `${probe}: ${connections(player.block(at(pos)))}`)
    check("beside", Object.fromEntries(samples.map((sample) => [sample.label, seen(sample).join("; ")])))
  })
}

const ARMS: Record<string, readonly (typeof AROUND)[number][]> = {
  alone: [],
  end: ["north"],
  corner: ["north", "east"],
  line: ["north", "south"],
  cross: AROUND,
}

for (const family of FAMILY_NAMES) {
  test(`block: wall below it (${family})`, async ({ scene, player, step, check }) => {
    const samples = samplesOf(family)
    const cells = Object.entries(ARMS)
      .flatMap(([name, arms]) => samples.map((sample) => ({ name, arms, sample })))
      .map((entry, index) => ({ ...entry, pos: cell(index, 3) }))
    const blocks: Blocks = {}
    for (const { arms, sample, pos } of cells) {
      blocks[at(pos)] = "cobblestone_wall"
      blocks[at(plus(pos, SIDES.up))] = sample.state
      for (const side of arms) blocks[at(plus(pos, SIDES[side]))] = "polished_andesite"
    }
    await scene.place(blocks)
    const top = cells.at(-1)!.pos[1]
    await fill(player, [-17, 0, -17], [ROW * GAP - 17, top, ROW * GAP - 17], "cobblestone_wall", "cobblestone_wall[up=true,north=none,south=none,west=none,east=none]")
    await step()
    const seen = (sample: Sample) => cells.filter((entry) => entry.sample === sample).map(({ name, pos }) => `${name}: ${connections(player.block(at(pos)))}`)
    check("wall", Object.fromEntries(samples.map((sample) => [sample.label, seen(sample).join("; ")])))
  })
}

/** `north=low east=low up`, or `none`. */
function connections(state: string): string {
  const properties = /\[(.*)\]/.exec(state)?.[1]?.split(",") ?? []
  const shown = properties.filter((property) => !/=(false|none)$/.test(property)).map((property) => property.replace("=true", ""))
  return shown.join(" ") || "none"
}
