import type { Pos } from "../protocol.ts"
import { AIR, formatPos, parsePos } from "../blocks.ts"
import { Failure } from "../failure.ts"

const MOST_BLOCKS = 4_000
const LETTERS = [..."abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"]

/** Layers from the top down, x to the right and z down, with one letter for each different block. */
export function look(view: ReadonlyMap<string, string>, corners?: [Pos, Pos]): string {
  const positions = [...view.keys()].map(parsePos)
  if (!corners && !positions.length) return "only air"
  const along = (axis: 0 | 1 | 2) => (corners ?? positions).map((pos) => pos[axis])
  const from = ([0, 1, 2] as const).map((axis) => along(axis).reduce((a, b) => Math.min(a, b))) as Pos
  const to = ([0, 1, 2] as const).map((axis) => along(axis).reduce((a, b) => Math.max(a, b))) as Pos
  const size = to.map((end, axis) => end - from[axis]! + 1)
  if (size[0]! * size[1]! * size[2]! > MOST_BLOCKS) {
    throw new Failure("error", `${size.join(" x ")} blocks are too many, name two corners: look x,y,z x,y,z`)
  }

  const letters = new Map<string, string>([[AIR, "."]])
  const letterOf = (state: string): string => {
    const known = letters.get(state)
    if (known) return known
    const taken = new Set(letters.values())
    const letter = [...state.replace(/\[.*/, "").toLowerCase(), ...LETTERS].find((letter) => /\w/.test(letter) && letter !== "_" && !taken.has(letter)) ?? "?"
    letters.set(state, letter)
    return letter
  }

  const range = (axis: 0 | 1 | 2) => Array.from({ length: size[axis]! }, (_, index) => from[axis] + index)
  const width = Math.max(...range(0).map((x) => String(x).length))
  const margin = Math.max(...range(2).map((z) => `z ${z}`.length))
  const row = (head: string, cells: string[]) => `  ${head.padEnd(margin)}  ${cells.map((cell) => cell.padStart(width)).join(" ")}`
  const lines: string[] = []
  for (const y of range(1).toReversed()) {
    lines.push(`y ${y}`, row("x", range(0).map(String)))
    for (const z of range(2)) lines.push(row(`z ${z}`, range(0).map((x) => letterOf(view.get(formatPos([x, y, z])) ?? AIR))))
  }
  const legend = [...letters].filter(([state]) => state !== AIR).map(([state, letter]) => `  ${letter}  ${state}`)
  return [...lines, ...legend].join("\n")
}
