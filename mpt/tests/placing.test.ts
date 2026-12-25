import { test } from "mpt"
import { clickCells, itemFor, tableOf } from "./every-block/by-hand.ts"
import { at, plus, SIDES } from "./every-block/cells.ts"
import { blocksOf } from "./every-block/families.ts"
import { placeable, PLACED_FAMILIES, SLOWLY } from "./every-block/placing.ts"
import { groundFor } from "./every-block/support.ts"

const ON_TOP = { face: "up", at: "0.4 1 0.4" } as const

for (const family of PLACED_FAMILIES) {
  test(`block: placed on the ground (${family})`, SLOWLY, async (context) => {
    const kinds = placeable(blocksOf(family))
    const texts = await clickCells(context, kinds, {
      blocks: (kind, pos) => ({ [at(plus(pos, SIDES.down))]: groundFor(kind) }),
      hold: (kind) => itemFor(kind)!,
      click: (_, pos) => [plus(pos, SIDES.down), ON_TOP],
      self: ({ name }) => name,
    })
    context.check("becomes", tableOf(kinds.map(({ name }) => name), texts))
  })
}

for (const family of PLACED_FAMILIES) {
  test(`block: placed into water (${family})`, SLOWLY, async (context) => {
    const water = { source: "water", flowing: "water[level=3]", falling: "water[level=8]" }
    const entries = placeable(blocksOf(family)).flatMap((kind) => Object.entries(water).map(([name, state]) => ({ kind, name, state })))
    const texts = await clickCells(context, entries, {
      blocks: ({ kind, state }, pos) => ({ [at(plus(pos, SIDES.down))]: groundFor(kind), [at(pos)]: state }),
      hold: ({ kind }) => itemFor(kind)!,
      click: (_, pos) => [plus(pos, SIDES.down), ON_TOP],
      self: ({ kind }) => kind.name,
    })
    context.check("becomes", tableOf(entries.map(({ kind, name }) => `${kind.name}:${name}`), texts))
  })
}
