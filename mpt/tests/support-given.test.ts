import { test } from "mpt"
import { clickCells, tableOf } from "./every-block/by-hand.ts"
import { at, type Blocks, plus, type Side, SIDES } from "./every-block/cells.ts"
import { FAMILY_NAMES, samplesOf } from "./every-block/families.ts"
import { nameOf, surroundingsOf } from "./every-block/support.ts"

/** Each needs another part of the face: the middle, the rim, the middle from below. */
const PROBES = {
  torch: { side: "up", face: "up", at: "0.4 1 0.4" },
  rail: { side: "up", face: "up", at: "0.4 1 0.4" },
  lantern: { side: "down", face: "down", at: "0.4 0 0.4" },
} as const satisfies Record<string, { side: Side; face: "up" | "down"; at: string }>

/** These move or change when something is placed beside them. */
const RESTLESS = /^(dragon_egg|void_air)$|sculk_(sensor|shrieker)$|^(vault|trial_spawner)$/

for (const family of FAMILY_NAMES) {
  test(`block: torch, rail and lantern stand on it (${family})`, { timeout: 120_000 }, async (context) => {
    const samples = samplesOf(family).filter(({ state }) => !RESTLESS.test(nameOf(state)))
    const entries = Object.entries(PROBES).flatMap(([item, probe]) => samples.map((sample) => ({ item, probe, sample })))
    const texts = await clickCells(context, entries, {
      risesFirst: true,
      hasControl: true,
      // Otherwise it would open chests and turn levers.
      sneaks: true,
      blocks: ({ sample, probe }, pos): Blocks => {
        const around = Object.entries(surroundingsOf(sample, "stone")).filter(([side]) => side !== probe.side)
        return { ...Object.fromEntries(around.map(([side, state]) => [at(plus(pos, SIDES[side as Side])), state])), [at(pos)]: sample.state }
      },
      hold: ({ item }) => item,
      click: ({ probe }, pos) => [pos, { face: probe.face, at: probe.at }],
      self: ({ sample }) => nameOf(sample.state),
    })
    const stands = (index: number) => Object.entries(PROBES).flatMap(([item, { side }], number) => texts[number * samples.length + index]!.includes(`${side}: ${item}`) ? [item] : [])
    context.check("stand on it", tableOf(samples.map(({ label }) => label), samples.map((_, index) => stands(index).join(" ") || "nothing")))
  })
}
