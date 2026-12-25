import { test } from "mpt"
import { clickCells, describer, tableOf } from "./every-block/by-hand.ts"
import { at, type Blocks, plus, type Pos, SIDES } from "./every-block/cells.ts"

const ROUND = ["north", "south", "west", "east"] as const

/** Every way to give each side one of the choices. */
function combinations(choices: readonly string[]): string[][] {
  return ROUND.reduce<string[][]>((all) => all.flatMap((one) => choices.map((choice) => [...one, choice])), [[]])
}

const LETTER: Record<string, string> = { north: "n", south: "s", west: "w", east: "e", none: "-" }

for (const half of ["bottom", "top"] as const) {
  test(`block: stairs between other stairs (${half} half)`, { timeout: 120_000 }, async (context) => {
    const entries = combinations(["none", ...ROUND])
    const texts = await clickCells(context, entries, {
      blocks: (facings, pos) => {
        const blocks: Blocks = { [at(plus(pos, SIDES.down))]: "stone" }
        facings.forEach((facing, side) => {
          if (facing !== "none") blocks[at(plus(pos, SIDES[ROUND[side]!]))] = `oak_stairs[facing=${facing},half=${half}]`
        })
        return blocks
      },
      hold: () => "oak_stairs",
      click: (_, pos) => [plus(pos, SIDES.down), { face: "up", at: "0.4 1 0.4" }],
      look: { yaw: 180, pitch: 40 },
      self: () => "oak_stairs",
    })
    context.check("shape by the facing of the stairs at north, south, west, east", tableOf(entries.map((facings) => facings.map((facing) => LETTER[facing]).join("")), texts))
  })
}

const RAILS: Record<string, string> = { none: ".", level: "=", above: "+", below: "-" }

for (const rail of ["rail", "powered_rail"]) {
  test(`block: rail placed between other rails (${rail})`, { timeout: 120_000 }, async (context) => {
    const entries = combinations(Object.keys(RAILS))
    const texts = await clickCells(context, entries, {
      room: 4,
      above: 1.4,
      blocks: (heights, pos) => {
        const blocks: Blocks = { [at(plus(pos, SIDES.down))]: "stone" }
        heights.forEach((height, index) => {
          if (height === "none") return
          const side = ROUND[index]!
          const lift = { level: 0, above: 1, below: -1 }[height]!
          const place = plus(plus(pos, SIDES[side]), [0, lift, 0])
          blocks[at(place)] = `${rail}[shape=${side === "north" || side === "south" ? "north_south" : "east_west"}]`
          blocks[at(plus(place, SIDES.down))] = "stone"
        })
        return blocks
      },
      hold: () => rail,
      click: (_, pos) => [plus(pos, SIDES.down), { face: "up", at: "0.4 1 0.4" }],
      self: () => rail,
    })
    context.check("shape by the height of the rails at north, south, west, east", tableOf(entries.map((heights) => heights.map((height) => RAILS[height]).join("")), texts))
  })
}

const LONGEST = 12

for (const rail of ["powered_rail", "activator_rail"]) {
  for (const slope of ["flat", "rising"]) {
    test(`block: how far a signal goes along rails (${rail}, ${slope})`, async ({ scene, player, step, check }) => {
      const rises = slope === "rising"
      const place = (index: number): Pos => [index, rises ? index : 0, 0]
      const blocks: Blocks = {}
      for (let index = 0; index < LONGEST; index++) {
        blocks[at(plus(place(index), SIDES.down))] = "stone"
        blocks[at(place(index))] = `${rail}[shape=${rises && index < LONGEST - 1 ? "ascending_east" : "east_west"}]`
      }
      await scene.place(blocks)
      const powered = () => Array.from({ length: LONGEST }, (_, index) => (player.block(at(place(index))).includes("powered=true") ? "1" : "0")).join("")
      await player.command("setblock 0 64 1 redstone_block")
      await step()
      check("with a signal at the first", powered())
      await player.command("setblock 0 64 1 air")
      await step()
      check("without it", powered())
    })
  }
}

test("block: a signal switches a rail with three neighbours", async ({ scene, player, step, check }) => {
  const missing = Object.fromEntries(ROUND.map((side, index) => [side, [index * 6 - 9, 0, 0] as Pos]))
  const blocks: Blocks = {}
  for (const [without, pos] of Object.entries(missing)) {
    blocks[at(pos)] = "rail"
    blocks[at(plus(pos, SIDES.down))] = "stone"
    for (const side of ROUND) {
      if (side === without) continue
      blocks[at(plus(pos, SIDES[side]))] = `rail[shape=${side === "north" || side === "south" ? "north_south" : "east_west"}]`
      blocks[at(plus(plus(pos, SIDES[side]), SIDES.down))] = "stone"
    }
  }
  await scene.place(blocks)
  const describe = describer(player, blocks)
  const below = (pos: Pos) => at(plus(plus(pos, [0, -1, 0]), [1, 64, 1]))
  for (const [name, block] of [["with a signal", "redstone_block"], ["without it", "stone"]] as const) {
    for (const pos of Object.values(missing)) await player.command(`setblock ${below(pos)} ${block}`)
    await step()
    check(name, Object.fromEntries(Object.entries(missing).map(([side, pos]) => [`nothing at ${side}`, describe(pos, "rail")])))
  }
})
