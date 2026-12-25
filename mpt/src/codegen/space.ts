import type { Pos } from "../protocol.ts"
import { formatPos } from "../blocks.ts"

const WIDTH = 0.6
const HEIGHT = 1.8
const EYES = 1.62

/** Less than any server allows, because a click from too far away does nothing and says nothing. */
const REACH = 5

/** Blocks that notice who stands in or on them. */
const SENSITIVE = /(pressure_plate|tripwire|sculk_sensor|sculk_shrieker|redstone_ore|big_dripleaf|farmland|turtle_egg|powder_snow)(\[|$)/

type Box = [from: Pos, to: Pos]

const body = ([x, y, z]: Pos): Box => [
  [x - WIDTH / 2, y, z - WIDTH / 2],
  [x + WIDTH / 2, y + HEIGHT, z + WIDTH / 2],
]

/** Whether a body at this place takes up some of a block. */
export function overlaps(place: Pos, block: Pos): boolean {
  const [from, to] = body(place)
  return block.every((start, axis) => from[axis]! < start + 1 && to[axis]! > start)
}

export function reaches([x, y, z]: Pos, block: Pos): boolean {
  const eyes = [x, y + EYES, z]
  return Math.hypot(...block.map((start, axis) => Math.max(start - eyes[axis]!, 0, eyes[axis]! - start - 1))) <= REACH
}

/** The blocks in or right under the feet that notice them. */
export function sensitiveCells(place: Pos, stateAt: (pos: string) => string | undefined): string[] {
  const [from, to] = body(place)
  const cells: string[] = []
  for (let x = Math.floor(from[0]); x < to[0]; x++) {
    for (let y = Math.floor(from[1] - 0.01); y < to[1]; y++) {
      for (let z = Math.floor(from[2]); z < to[2]; z++) {
        const pos = formatPos([x, y, z])
        if (SENSITIVE.test(stateAt(pos)?.replace(/\[.*/, "") ?? "")) cells.push(pos)
      }
    }
  }
  return cells
}
