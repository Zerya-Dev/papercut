import type { Event, Probe, RunFile, RunStep } from "../../../src/protocol.ts"
import { ORIGIN } from "../../../src/room.ts"

/** Adds one piece to a run that is still going. Without its `begin` the rest means nothing. */
export function withStep(run: RunFile | undefined, test: RunFile["test"], engineName: string, step: RunStep): RunFile | undefined {
  if (step.kind === "begin") {
    const { engine, players, expected, expectedChecks } = step
    return {
      format: 1, test, engine, engineName, outcome: "explored", origin: ORIGIN, scene: [], checks: [], lastTick: 0,
      operations: players.map((player) => ({ tick: 0, kind: "join", player })),
      observed: Object.fromEntries(players.map((player) => [player, []])),
      ...((expected || expectedChecks) && { comparison: { equal: true, expected: expected ?? {}, ...(expectedChecks && { expectedChecks }) } }),
    }
  }
  if (!run) return undefined
  switch (step.kind) {
    case "scene":
      return { ...run, scene: step.scene }
    case "operation":
      return { ...run, operations: placed(run.operations, step.index, step.operation) }
    case "check":
      return { ...run, checks: placed(run.checks, step.index, step.check) }
    case "tick":
      return { ...run, lastTick: step.tick, observed: joined(run.observed, step.observed), ...(step.probes && { probes: joined(run.probes ?? {}, step.probes) }), operations: waited(run.operations, step.tick) }
    default:
      return run
  }
}

/** Many pieces at once. The ticks in a row become one, because each one would copy everything seen before. */
export function withSteps(run: RunFile | undefined, test: RunFile["test"], engineName: string, steps: readonly RunStep[]): RunFile | undefined {
  const start = steps.findLastIndex(({ kind }) => kind === "begin")
  const joinedSteps: RunStep[] = []
  let ticks: Record<string, Event[]> | undefined
  let probes: Record<string, Probe[]> | undefined
  for (const step of start < 0 ? steps : steps.slice(start)) {
    const last = joinedSteps.at(-1)
    if (step.kind !== "tick" || last?.kind !== "tick" || !ticks) {
      if (step.kind === "tick") {
        ticks = copied(step.observed)
        probes = step.probes && copied(step.probes)
      }
      joinedSteps.push(step.kind === "tick" ? { ...step, observed: ticks!, ...(probes && { probes }) } : step)
      continue
    }
    for (const [player, events] of Object.entries(step.observed)) for (const event of events) (ticks[player] ??= []).push(event)
    for (const [player, noticed] of Object.entries(step.probes ?? {})) if (probes) for (const probe of noticed) (probes[player] ??= []).push(probe)
    joinedSteps[joinedSteps.length - 1] = { ...last, tick: step.tick }
  }
  return joinedSteps.reduce((now, step) => withStep(now, test, engineName, step), run)
}

/** Joins can come as operations too, so the index decides and not the order. */
function placed<T>(list: readonly T[], index: number, item: T): T[] {
  const next = [...list]
  next[index] = item
  return next.filter((each) => each !== undefined)
}

const copied = <T>(lists: Record<string, T[]>): Record<string, T[]> => Object.fromEntries(Object.entries(lists).map(([player, list]) => [player, [...list]]))

function joined<T>(seen: Record<string, T[]>, more: Record<string, T[]>): Record<string, T[]> {
  return { ...seen, ...Object.fromEntries(Object.entries(more).map(([player, events]) => [player, [...(seen[player] ?? []), ...events]])) }
}

/** An operation with `until` starts with 0 ticks, and its final number of ticks is not reported. */
function waited(operations: RunFile["operations"], tick: number): RunFile["operations"] {
  const last = operations.at(-1)
  if (last?.kind !== "step" || !last.until || tick <= last.tick + last.ticks) return operations
  return operations.with(-1, { ...last, ticks: tick - last.tick })
}
