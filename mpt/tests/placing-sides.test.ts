import { type BlockKind, everyBlock, test } from "mpt"
import { describer, flyTo, itemFor, type Look, START, wayPoint } from "./every-block/by-hand.ts"
import { at, type Blocks, plus, type Pos, SIDES } from "./every-block/cells.ts"
import { blocksOf, examplesIn } from "./every-block/families.ts"
import { placeable, PLACED_FAMILIES, SLOWLY } from "./every-block/placing.ts"
import { groundFor } from "./every-block/support.ts"

const LOOKS: Record<string, Look> = {
  30: { yaw: 30, pitch: 10 },
  120: { yaw: 120, pitch: 10 },
  210: { yaw: 210, pitch: 10 },
  300: { yaw: 300, pitch: 10 },
  up: { yaw: 30, pitch: -70 },
  down: { yaw: 30, pitch: 70 },
}

type Face = "up" | "down" | "north" | "south" | "west" | "east"

const pointOn = (face: Face, height: number): string =>
  ({ up: "0.4 1 0.4", down: "0.4 0 0.4", north: `0.4 ${height} 0`, south: `0.4 ${height} 1`, west: `0 ${height} 0.4`, east: `1 ${height} 0.4` })[face]

const ROUND = ["north", "south", "west", "east"] as const

/** Three blocks to click: at the lower half, at the upper half, and one with a floor below the cells around it. */
const TARGETS: { name: string; offset: Pos; faces: readonly Face[]; height: number }[] = [
  { name: "low", offset: [3, 1, 0], faces: ["up", "down", ...ROUND], height: 0.25 },
  { name: "high", offset: [-3, 1, 0], faces: ROUND, height: 0.75 },
  { name: "floor", offset: [3, 1, 4], faces: ROUND, height: 0.25 },
]

/** Tells where a player looked, as far as a state can. */
const DIRECTIONS = ["facing", "axis", "rotation", "orientation", "shape", "north"]

/** One look for a block whose states have no direction, and up and down only for a block that can point there. */
function looksFor({ name, properties }: BlockKind, names: ReadonlySet<string>): [string, Look][] {
  const looks = Object.entries(LOOKS)
  if (properties.has("orientation") || properties.get("facing")?.includes("down")) return looks
  const hasWallBlock = names.has(name.replace(/([a-z]+)$/, "wall_$1"))
  return looks.slice(0, hasWallBlock || DIRECTIONS.some((direction) => properties.has(direction)) ? 4 : 1)
}

/** Only a block with halves can tell where a side was hit. */
const targetsFor = ({ properties }: BlockKind) => TARGETS.filter(({ name }) => name !== "high" || properties.has("half") || properties.has("type"))

const clicksOn = (targets: typeof TARGETS) =>
  targets.flatMap(({ name, offset, faces, height }) => faces.map((face) => ({ name: face === "up" || face === "down" ? face : `${face}-${name}`, offset, face, height })))

const targetStop = (index: number): Pos => {
  const { row, along, layer } = wayPoint(index, { rows: 5, inRow: 7 })
  return [row * 11 - 28, layer * 8 + 1, along * 8 - 31]
}

/** The second half of a bed would be in the way of the next one: `placing-exact.test.ts` places beds one by one. */
for (const family of PLACED_FAMILIES.filter((family) => family !== "beds")) {
  test(`block: placed against each side (${family})`, SLOWLY, async ({ scene, player, step, check }) => {
    const kinds = examplesIn(placeable(blocksOf(family)))
    const names = new Set(everyBlock().map(({ name }) => name))
    const stops = kinds
      .flatMap((kind) => looksFor(kind, names).map(([name, look]) => ({ kind, name, look, clicks: clicksOn(targetsFor(kind)) })))
      .map((entry, index) => ({ ...entry, pos: targetStop(index) }))
    const blocks: Blocks = {}
    for (const { kind, pos } of stops) {
      for (const { name, offset } of targetsFor(kind)) {
        const target = plus(pos, offset)
        blocks[at(target)] = groundFor(kind)
        if (name === "floor") for (const side of ROUND) blocks[at(plus(plus(target, SIDES[side]), SIDES.down))] = groundFor(kind)
      }
    }
    await scene.place(blocks)
    const describe = describer(player, blocks)
    const became = new Map(stops.map(({ kind, clicks }) => [kind.name, new Map(clicks.map(({ name }) => [name, new Map<string, string>()]))]))
    let from = START
    for (const { kind, name: view, look, clicks, pos } of stops) {
      const to = plus(pos, [0.5, 0, 0.5])
      const above = (place: Pos): Pos => plus(place, [0, 6, 0])
      if (to[0] !== from[0]) {
        await flyTo({ player, step }, from, above(from), look)
        await step()
        await flyTo({ player, step }, above(from), above(to), look)
        await step()
        from = above(to)
      }
      await flyTo({ player, step }, from, to, look)
      from = to
      // Some blocks look at the head of the player, which turns one tick later than the body.
      await step()
      await player.hold(itemFor(kind)!)
      for (const { offset, face, height } of clicks) await player.use(at(plus(pos, offset)), { face, at: pointOn(face, height) })
      await step()
      for (const { name, offset, face } of clicks) became.get(kind.name)!.get(name)!.set(view, describe(plus(plus(pos, offset), SIDES[face]), kind.name))
    }
    for (const [name, byClick] of became) check(name, shortened(byClick))
  })
}

/** Joins what is the same: `north@120` for every point of that side, `any@120` for every side, `north-low` for every direction of looking. */
function shortened(byClick: Map<string, Map<string, string>>): Record<string, string> {
  const signature = (click: string) => JSON.stringify([...byClick.get(click)!.values()])
  const sameEverywhere = (clicks: string[]) => new Set(clicks.map(signature)).size === 1
  const all = [...byClick.keys()]
  const groups = sameEverywhere(all)
    ? new Map([["any", all]])
    : new Map([...Map.groupBy(all, (click) => click.split("-")[0]!)].flatMap(([side, clicks]): [string, string[]][] => (sameEverywhere(clicks) ? [[side, clicks]] : clicks.map((click) => [click, [click]]))))
  return Object.fromEntries(
    [...groups].flatMap(([name, [click]]) => {
      const byView = [...byClick.get(click!)!]
      return new Set(byView.map(([, text]) => text)).size === 1 ? [[name, byView[0]![1]]] : byView.map(([view, text]) => [`${name}@${view}`, text])
    }),
  )
}
