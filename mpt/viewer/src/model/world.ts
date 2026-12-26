import { keyOf } from "@mpt/scene/time"
import type { Event, Operation, RunFile } from "../../../src/protocol.ts"

export type Side = "actual" | "expected"

/** The nearest tick after (or before) `from`. `ticks` is sorted. */
export function jump(ticks: readonly number[], from: number, direction: 1 | -1): number | undefined {
  return direction === 1 ? ticks.find((tick) => tick > from) : ticks.findLast((tick) => tick < from)
}

export function lastTickOf(run: RunFile): number {
  const seen = [...Object.values(run.observed), ...Object.values(run.comparison?.expected ?? {})].flat()
  return seen.reduce((last, event) => Math.max(last, event.tick), run.lastTick)
}

export function playersOf(run: RunFile): string[] {
  return [...new Set([...Object.keys(run.observed), ...Object.keys(run.comparison?.expected ?? {})])]
}

/** What was done before a tick is shown with that tick, where its effect is seen. Things done after the last tick stay there. */
export function effectTick(operation: Operation, run: RunFile): number {
  return Math.min(operation.tick + 1, Math.max(run.lastTick, 0))
}

export type Verdict = "same" | "missing" | "extra"

export interface JudgedEvent {
  event: Event
  verdict: Verdict
}

/** Pairs the events of one tick, whose order has no meaning. */
export function compareEvents(expected: readonly Event[], actual: readonly Event[]): JudgedEvent[] {
  const waiting = expected.map((event) => ({ event, id: identity(event) }))
  const seen = actual.map((event): JudgedEvent => {
    const index = waiting.findIndex(({ id }) => id === identity(event))
    if (index < 0) return { event, verdict: "extra" }
    waiting.splice(index, 1)
    return { event, verdict: "same" }
  })
  return [...seen, ...waiting.map(({ event }): JudgedEvent => ({ event, verdict: "missing" }))]
}

function identity(event: Event): string {
  if (event.kind === "block") return `block ${keyOf(event.pos)} ${event.state}`
  return `${event.kind} ${event.kind === "message" ? event.text : event.reason}`
}
