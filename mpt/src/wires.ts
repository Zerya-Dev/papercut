import type { Pos } from "./protocol.ts"
import { add, formatPos, parsePos, parseState } from "./blocks.ts"

type Side = "east" | "south" | "west" | "north"
type Blocks = Record<string, string>

const SIDES: Record<Side, { step: Pos; opposite: Side }> = {
  east: { step: [1, 0, 0], opposite: "west" },
  south: { step: [0, 0, 1], opposite: "north" },
  west: { step: [-1, 0, 0], opposite: "east" },
  north: { step: [0, 0, -1], opposite: "south" },
}
const ON_EVERY_SIDE =
  /^(redstone_wire|redstone_block|lever|comparator|target|daylight_detector|lightning_rod|trapped_chest|detector_rail)$|redstone(_wall)?_torch$|_button$|_pressure_plate$/

const nameAt = (blocks: Blocks, pos: Pos) => (blocks[formatPos(pos)] ?? "air").replace(/\[.*/, "")

function connectsTo(state: string, side: Side): boolean {
  const { name, properties } = parseState(state)
  if (name === "repeater") return [side, SIDES[side].opposite].includes(properties.get("facing") as Side)
  if (name === "observer") return properties.get("facing") === side
  return ON_EVERY_SIDE.test(name)
}

/** Slopes count only when nothing is in the way, because some blocks cut the wire there and others do not. */
function connectionsOf(blocks: Blocks, pos: Pos): Map<Side, "side" | "up"> {
  const isWire = (at: Pos) => nameAt(blocks, at) === "redstone_wire"
  const isFree = (at: Pos) => nameAt(blocks, at) === "air"
  const found = new Map<Side, "side" | "up">()
  for (const [side, { step }] of Object.entries(SIDES) as [Side, { step: Pos }][]) {
    const beside = add(pos, step)
    if (isFree(add(pos, [0, 1, 0])) && isWire(add(beside, [0, 1, 0]))) found.set(side, "up")
    else if (connectsTo(blocks[formatPos(beside)] ?? "air", side)) found.set(side, "side")
    else if (isFree(beside) && isWire(add(beside, [0, -1, 0]))) found.set(side, "side")
  }
  return found
}

const wiresIn = (blocks: Blocks) => Object.entries(blocks).filter(([, state]) => parseState(state).name === "redstone_wire")

/** The wires that do not name a side to which they would connect. `scene.place` leaves that side open. */
export function looseWires(blocks: Blocks): string[] {
  return wiresIn(blocks)
    .filter(([pos, state]) => [...connectionsOf(blocks, parsePos(pos)).keys()].some((side) => !parseState(state).properties.has(side)))
    .map(([pos]) => pos)
}

/** Gives wires that name no side the shape they have in a game. A single connection makes a straight line. */
export function connectWires(blocks: Blocks): Blocks {
  const shaped = wiresIn(blocks).flatMap(([pos, state]) => {
    const { properties } = parseState(state)
    const sides = connectionsOf(blocks, parsePos(pos))
    if (sides.size === 0 || Object.keys(SIDES).some((side) => properties.has(side))) return []
    const [only] = sides.keys()
    if (sides.size === 1) sides.set(SIDES[only!].opposite, "side")
    return [[pos, `redstone_wire[${[...properties, ...sides].map((pair) => pair.join("=")).join(",")}]`]]
  })
  return { ...blocks, ...Object.fromEntries(shaped) }
}
