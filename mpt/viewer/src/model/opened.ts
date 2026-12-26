import { keyOf, stateAt, timeline, type Timeline, type Tracks, tracksOf } from "@mpt/scene/time"
import type { BlockState, Probe, RunFile } from "../../../src/protocol.ts"
import { RECORDING } from "./servers.ts"
import { comparesBlocks, type Step, stepsOf } from "./steps.ts"
import { mismatches, type Signal, signals } from "./signal.ts"
import { effectTick, lastTickOf, playersOf } from "./world.ts"

/** A run as one player saw it, with everything that does not depend on the current tick. */
export interface Opened {
  id: string
  minecraft: string
  run: RunFile
  players: string[]
  player: string
  lastTick: number
  actual: Timeline
  expected: Timeline | undefined
  /** Entities are only in the run itself. The recording holds blocks. */
  tracks: Tracks
  signals: Signal[]
  /** For each signal the ranges of ticks in which it is not as expected. */
  wrong: ReadonlyMap<string, [from: number, to: number][]>
  /** Ticks worth stopping at: something changed, or should have. */
  stops: number[]
  difference: FirstDifference | undefined
  steps: Step[]
}

/** The server refused the test before it had a scene, so only the reason is left. */
export function isEmpty({ run }: Opened): boolean {
  const { outcome, scene, observed } = run
  const isRefused = outcome === "unsupported" || outcome === "setup-failed" || outcome === "error"
  return isRefused && scene.length === 0 && !Object.values(observed).flat().some(({ kind }) => kind === "block")
}

/** The runner writes `1 0 0`, or `1 0 0 seen by Sam` when there are several players. Other places have no position. */
const WHERE = /^(-?\d+ -?\d+ -?\d+)(?: seen by (.+))?$/

export interface FirstDifference {
  tick: number
  where: string
  expected: unknown
  actual: unknown
  reads: string | undefined
  /** The position in the scene, when the difference is about a block. */
  key: string | undefined
}

const NOTHING: readonly Probe[] = []

export function openRun(id: string, run: RunFile, wanted?: string): Opened {
  const players = playersOf(run)
  const player = wanted !== undefined && players.includes(wanted) ? wanted : (firstWrongPlayer(run, players) ?? players[0] ?? "")
  const lastTick = lastTickOf(run)
  const actual = timeline(run.scene, run.observed[player] ?? [])
  const expected = comparesBlocks(run) ? timeline(run.scene, run.comparison!.expected[player] ?? []) : undefined
  const lines = signals(expected ? [actual, expected] : [actual])
  const wrong = new Map(lines.map((signal) => [signal.key, expected ? mismatches(signal.lines[0]!, signal.lines[1]!, run.lastTick) : []]))
  const acted = run.operations.filter((operation) => operation.kind !== "step").map((operation) => effectTick(operation, run))
  const stops = [...new Set([...actual.changeTicks, ...(expected?.changeTicks ?? []), ...acted])].sort((a, b) => a - b)
  return {
    id,
    minecraft: run.engine.minecraft,
    run,
    players,
    player,
    lastTick,
    actual,
    expected,
    tracks: tracksOf(run.probes?.[player] ?? NOTHING, actual, lastTick),
    signals: lines.toSorted((a, b) => Number(wrong.get(b.key)!.length > 0) - Number(wrong.get(a.key)!.length > 0)),
    wrong,
    stops,
    difference: firstDifference(run),
    steps: stepsOf(run, players),
  }
}

function firstDifference(run: RunFile): FirstDifference | undefined {
  const first = run.comparison?.first
  if (!first) return undefined
  const key = WHERE.exec(first.where)?.[1]
  return { tick: first.tick, where: first.where, expected: first.expected, actual: first.actual, reads: first.reads, key }
}

function firstWrongPlayer(run: RunFile, players: string[]): string | undefined {
  const first = run.comparison?.first
  return first && players.find((player) => first.where === player || WHERE.exec(first.where)?.[2] === player)
}

/** The first thing that went wrong, or where the run ended when it broke. */
export function troubleOf({ difference, steps }: Opened): { tick: number; key?: string | undefined } | undefined {
  return difference ?? steps.find(({ state }) => state === "fail")
}

/** What the reference did when the test was recorded, as if it were a run. */
export function recordedOf({ id, run, expected, player, lastTick }: Opened): Opened | undefined {
  if (!expected) return undefined
  const { comparison, reason, notes, probes, ...rest } = run
  return openRun(`${id} recorded`, { ...rest, engineName: RECORDING, outcome: "recorded", observed: comparison!.expected, checks: [], lastTick }, player)
}

export function blockBefore(opened: Opened, pos: [number, number, number], tick: number): BlockState {
  return stateAt(opened.actual, keyOf(pos), tick)
}

/** The step to show for a tick: the chosen one, a failed one, or the last that happened. */
export function currentStep(steps: readonly Step[], tick: number, chosen: string | undefined): Step | undefined {
  return steps.find(({ id }) => id === chosen)
    ?? steps.find((step) => step.tick === tick && step.state === "fail")
    ?? steps.findLast((step) => step.tick <= tick && step.state !== "not-reached")
    ?? steps[0]
}
