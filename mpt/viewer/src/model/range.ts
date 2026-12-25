import type { AppState } from "../state.ts"

/** The ticks that the timeline shows: `ticks` of them, the first one is `from`. */
export interface Range {
  from: number
  ticks: number
}

/** More pictures and marks than for this many ticks are too narrow to read at first. */
const USUAL = 240
const NARROWEST = 8
/** How much of the range stays behind the tick that it follows. */
const BEHIND = 0.25

export const wholeOf = (lastTick: number): Range => ({ from: 0, ticks: lastTick + 1 })
export const isWhole = ({ from, ticks }: Range, lastTick: number): boolean => from === 0 && ticks > lastTick
export const holds = ({ from, ticks }: Range, tick: number): boolean => tick >= from && tick < from + ticks

export function clamp({ from, ticks }: Range, lastTick: number): Range {
  const all = lastTick + 1
  const width = Math.round(Math.min(all, Math.max(Math.min(NARROWEST, all), ticks)))
  return { from: Math.round(Math.min(all - width, Math.max(0, from))), ticks: width }
}

export const moved = ({ from, ticks }: Range, by: number, lastTick: number): Range => clamp({ from: from + by, ticks }, lastTick)

/** More than 1 shows more ticks. The place `at` stays where it is: a tick, with its part in the fraction. */
export function zoomed({ from, ticks }: Range, factor: number, at: number, lastTick: number): Range {
  const { ticks: width } = clamp({ from, ticks: factor < 1 ? Math.floor(ticks * factor) : Math.ceil(ticks * factor) }, lastTick)
  return clamp({ from: at - ((at - from) / ticks) * width, ticks: width }, lastTick)
}

/** One press of a button or key. */
export const ZOOM = 1.5
export const MOVE = 0.25

/** Around the current tick, or the middle when that is out of sight. */
export const zoomedAround = (range: Range, factor: number, tick: number, lastTick: number): Range =>
  zoomed(range, factor, holds(range, tick) ? tick + 0.5 : range.from + range.ticks / 2, lastTick)

export function reaching(range: Range, tick: number, lastTick: number): Range {
  if (holds(range, tick)) return range
  return moved(range, tick - range.from - range.ticks * (tick < range.from ? 1 - BEHIND : BEHIND), lastTick)
}

/** What the timeline shows after a change: what somebody just chose, or else a part of the run with the current tick in it. */
export function rangeAfter(state: Readonly<AppState>, before: Readonly<AppState>): Range {
  const { opened, range, tick } = state
  if (!opened) return range
  const { lastTick } = opened
  if (range !== before.range) return clamp(range, lastTick)
  if (opened === before.opened && tick === before.tick) return range
  const last = before.opened
  const isSameTest = last && last.run.test.name === opened.run.test.name && last.run.test.file === opened.run.test.file
  const isGrowing = isSameTest && isWhole(range, last.lastTick) && lastTick < USUAL
  const start = isSameTest && !isGrowing ? clamp(range, lastTick) : { from: 0, ticks: Math.min(lastTick + 1, USUAL) }
  const next = reaching(start, tick, lastTick)
  return next.from === range.from && next.ticks === range.ticks ? range : next
}
