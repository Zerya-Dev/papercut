import type { Pos } from "../protocol.ts"
import type { Layer, LayerValues, Value } from "./generator.ts"

const HEIGHTMAPS = ["WORLD_SURFACE", "OCEAN_FLOOR", "MOTION_BLOCKING", "MOTION_BLOCKING_NO_LEAVES"]
const SUBSTANCES = ["air", "solid", "water", "lava"]
const FLUID_UPDATE = 8

export interface LayerDifference {
  /** In the world, or the column and the number of the heightmap. */
  pos: Pos
  /** How many values differ, and of how many. */
  count: number
  total: number
  expected: Run[]
  actual: Run[]
  /** Positions of all values that differ. */
  places: Pos[]
}

/** One value over a part of the column, from the top. */
export interface Run {
  from: number
  to: number
  value: Value
}

/** The first difference in the order of the layer, with the whole column on both sides. */
export function differenceIn(expected: LayerValues, actual: LayerValues): LayerDifference | string | undefined {
  for (const field of ["from", "size", "step"] as const) {
    if (String(expected[field]) !== String(actual[field])) return `${field} is ${actual[field]} and not ${expected[field]}`
  }
  const [right, wrong] = [expand(expected.runs), expand(actual.runs)]
  const [, height, depth] = expected.size
  if (wrong.length !== right.length) return `there are ${wrong.length} values and not ${right.length}`
  const places: Pos[] = []
  let first: number | undefined
  for (let index = 0; index < right.length; index++) {
    if (right[index] === wrong[index]) continue
    first ??= index
    const column = Math.floor(index / height)
    const cell = [Math.floor(column / depth), index % height, column % depth]
    places.push(cell.map((value, axis) => expected.from[axis]! + value * expected.step) as Pos)
  }
  if (first === undefined) return undefined
  const start = first - (first % height)
  const column = (values: Value[]) => runsOf(values.slice(start, start + height), expected.from[1], expected.step)
  return { pos: places[0]!, count: places.length, total: right.length, expected: column(right), actual: column(wrong), places }
}

function expand(runs: Value[]): Value[] {
  const values: Value[] = []
  for (let index = 0; index < runs.length; index += 2) {
    for (let count = runs[index + 1] as number; count > 0; count--) values.push(runs[index]!)
  }
  return values
}

function runsOf(column: Value[], bottom: number, step: number): Run[] {
  const runs: Run[] = []
  for (const [index, value] of column.entries()) {
    const y = bottom + index * step
    const last = runs[0]
    if (last?.value === value) last.to = y + step - 1
    else runs.unshift({ from: y, to: y + step - 1, value })
  }
  return runs
}

const MOST_LINES = 24

/** The first line that differs, with the start and the piece that it belongs to. */
export function describeLines(expected: string[], actual: string[], [right, tested]: [string, string]): string | undefined {
  const at = Array.from({ length: Math.max(expected.length, actual.length) }).findIndex((_, index) => expected[index] !== actual[index])
  if (at < 0) return undefined
  const before = expected.slice(0, at)
  const start = before.findLastIndex((line) => line.startsWith("start "))
  const isPiece = (line: string) => line.startsWith("piece ")
  const piece = before.findLastIndex(isPiece)
  const number = before.slice(Math.max(0, start)).filter(isPiece).length + (isPiece(expected[at] ?? actual[at]!) ? 1 : 0)
  const context = [...(start >= 0 ? [before[start]!] : []), ...(piece > start ? [before[piece]!] : [])]
  const width = Math.max(right.length, tested.length)
  return [
    `line ${at + 1} of ${expected.length} differs${number ? `, in piece ${number}` : ""}`,
    ...context.map((line) => `  ${"".padEnd(width)}  ${line}`),
    `  ${right.padEnd(width)}  ${expected[at] ?? "nothing"}`,
    `  ${tested.padEnd(width)}  ${actual[at] ?? "nothing"}`,
  ].join("\n")
}

/** The first mob that differs: whether one side lacks it, or in which fields. */
export function describeMobs(expected: string[], actual: string[], names: [string, string]): string | undefined {
  const at = Array.from({ length: Math.max(expected.length, actual.length) }).findIndex((_, index) => expected[index] !== actual[index])
  const lines = describeLines(expected, actual, names)
  if (lines === undefined) return undefined
  const [right, wrong] = [expected[at], actual[at]]
  const [, tested] = names
  if (wrong === undefined || (right !== undefined && expected[at + 1] === wrong)) return `${lines}
${tested} lacks this ${right!.split(" ")[0]}`
  if (right === undefined || actual[at + 1] === right) return `${lines}
${tested} has one ${wrong.split(" ")[0]} more`
  const [one, other] = [mobFields(right), mobFields(wrong)]
  const differing = [...new Set([...one.keys(), ...other.keys()])].filter((field) => one.get(field) !== other.get(field))
  return `${lines}
the ${one.get("kind")} differs in ${differing.join(", ")}`
}

/** Only mobs have a bonus and a hand, after the place and the yaw. */
function mobFields(line: string): Map<string, string> {
  const [kind, x, y, z, yaw, ...rest] = line.split(" ")
  const fields = new Map(Object.entries({ kind: kind!, x: x!, y: y!, z: z!, yaw: yaw! }))
  for (const [index, word] of rest.entries()) {
    const equals = word.indexOf("=")
    if (equals < 0) fields.set(index === 0 ? "bonus" : "hand", word)
    else fields.set(word.slice(0, equals), word.slice(equals + 1))
  }
  return fields
}

export function describeDifference(layer: Layer, difference: LayerDifference, names: [right: string, tested: string]): string {
  const { pos, count, total, expected, actual } = difference
  const [x, y, z] = pos
  const at = (runs: Run[]) => show(layer, runs.find(({ from, to }) => y >= from && y <= to)!.value)
  const place = layer === "heightmaps" ? `${HEIGHTMAPS[y]} at x ${x}, z ${z}` : `${x} ${y} ${z}`
  return [
    `first at ${place}, and ${count} of ${total} values differ`,
    `  ${names[0]}: ${at(expected)}`,
    `  ${names[1]}: ${at(actual)}`,
    ...(layer === "heightmaps" ? [] : [`the column at x ${x}, z ${z}, from the top (< is the first difference):`, ...sideBySide(layer, difference, names)]),
  ].join("\n")
}

/** Both columns cut at the same heights. Density changes with every block, so only what is around the difference is shown. */
function sideBySide(layer: Layer, { pos, expected, actual }: LayerDifference, names: [string, string]): string[] {
  const cuts = [...new Set([...expected, ...actual].map(({ from }) => from))].sort((a, b) => b - a)
  const at = (runs: Run[], y: number) => show(layer, runs.find(({ from, to }) => y >= from && y <= to)!.value)
  const top = Math.max(expected[0]!.to, actual[0]!.to)
  const rows = cuts.map((from, index) => ({ from, to: index === 0 ? top : cuts[index - 1]! - 1, right: at(expected, from), tested: at(actual, from) }))
  const here = rows.findIndex(({ from, to }) => pos[1] >= from && pos[1] <= to)
  const start = Math.max(0, Math.min(here - MOST_LINES / 2, rows.length - MOST_LINES))
  const shown = rows.slice(start, start + MOST_LINES)
  const width = Math.max(names[0].length, ...shown.map(({ right }) => right.length))
  const line = (y: string, mark: string, right: string, tested: string) => `  ${y.padStart(10)} ${mark} ${right.padEnd(width)}  ${tested}`
  return [
    line("y", " ", ...names),
    ...(start > 0 ? ["         ..."] : []),
    ...shown.map((row, index) =>
      line(row.from === row.to ? `${row.from}` : `${row.to}..${row.from}`, row.right === row.tested ? " " : start + index === here ? "<" : "!", row.right, row.tested)),
    ...(start + MOST_LINES < rows.length ? ["         ..."] : []),
  ]
}

function show(layer: Layer, value: Value): string {
  if (typeof value === "string") return value.replace("minecraft:", "")
  if (layer === "density") return `${floatOf(value)} (${(value >>> 0).toString(16).padStart(8, "0")})`
  if (layer === "substances") return `${SUBSTANCES[value & ~FLUID_UPDATE] ?? value}${value & FLUID_UPDATE ? ", has to be updated" : ""}`
  if (layer === "carving-mask") return value ? "carved" : "not carved"
  return String(value)
}

function floatOf(bits: number): number {
  const view = new DataView(new ArrayBuffer(4))
  view.setInt32(0, bits)
  return view.getFloat32(0)
}
