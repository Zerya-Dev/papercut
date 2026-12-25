import { test, withProperties } from "mpt"
import { describer, flyTo, START, tableOf, wayPoint } from "./every-block/by-hand.ts"
import { at, type Blocks, plus, type Pos, type Side, SIDES } from "./every-block/cells.ts"
import { blocksOf, FAMILY_NAMES, type Sample, usualOf } from "./every-block/families.ts"
import { surroundingsOf } from "./every-block/support.ts"

const OTHER_HALF: Record<string, string> = { "half=lower": "half=upper", "part=foot": "part=head" }

/** As usual, and the other half of what takes two cells. */
function halvesOf(sample: Sample): Sample[] {
  const [lower, upper] = Object.entries(OTHER_HALF).find(([lower]) => sample.state.includes(lower)) ?? []
  if (!lower || !upper) return [sample]
  const [name, value] = upper.split("=") as [string, string]
  return [sample, { label: `${sample.label}[${upper}]`, state: withProperties(sample.state, { [name]: value }) }]
}

/** It jumps to a random place instead of breaking. */
const JUMPS = /^dragon_egg$/

for (const family of FAMILY_NAMES) {
  test(`block: broken by hand in creative (${family})`, async ({ scene, player, step, check }) => {
    const samples = blocksOf(family)
      .filter(({ name }) => !JUMPS.test(name) && !/^(cave_|void_)?air$/.test(name))
      .flatMap((kind) => halvesOf(usualOf(kind)))
    const cells = samples.map((sample, index) => {
      const { row, along, layer } = wayPoint(Math.floor(index / 9), { rows: 7, inRow: 5 })
      const inside = index % 9
      const middle: Pos = [row * 9 - 28, layer * 7 + 1, along * 12 - 28]
      return { sample, pos: plus(middle, [((inside % 3) - 1) * 3, 0, (Math.floor(inside / 3) - 1) * 4]), stop: plus(middle, [0.5, 3.1, 0.5]) }
    })
    const blocks: Blocks = {}
    for (const { sample, pos } of cells) {
      blocks[at(pos)] = sample.state
      for (const [side, state] of Object.entries(surroundingsOf(sample, "stone"))) blocks[at(plus(pos, SIDES[side as Side]))] = state
    }
    await scene.place(blocks)
    const describe = describer(player, blocks)
    const became: string[] = []
    let from = START
    for (const group of Map.groupBy(cells, ({ stop }) => at(stop)).values()) {
      await flyTo({ player, step }, from, group[0]!.stop, { yaw: 120, pitch: 40 })
      from = group[0]!.stop
      for (const { pos } of group) await player.break(at(pos))
      await step()
      became.push(...group.map(({ sample, pos }) => describe(pos, sample.label.replace(/\[.*/, ""))))
    }
    check("becomes", tableOf(samples.map(({ label }) => label), became))
  })
}
