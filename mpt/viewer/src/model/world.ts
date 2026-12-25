import type { BlockState, Event, Operation, Pos, RunFile } from "../../../src/protocol.ts"

export type Side = "actual" | "expected"
export type World = ReadonlyMap<string, BlockState>

export interface Change {
  key: string
  before: BlockState
  after: BlockState
}

/** What one player saw of the scene, or should have seen. */
export interface Timeline {
  /** For each position its states in order. The scene itself is at `SCENE_TICK`. */
  history: ReadonlyMap<string, { tick: number; state: BlockState }[]>
  events: ReadonlyMap<number, Event[]>
  /** For each tick what is different than before, by position. */
  changes: ReadonlyMap<number, Change[]>
  /** Ticks after which at least one block is different than before. */
  changeTicks: number[]
}

export const AIR = "air"
export const SCENE_TICK = -1
/** Block events of this tick are the previous test being cleared away, before the scene was placed. */
const RESET_TICK = 0

export const keyOf = (pos: Pos): string => pos.join(" ")
export const posOf = (key: string): Pos => key.split(" ").map(Number) as Pos

export const byPosition = (a: string, b: string): number => comparePositions(posOf(a), posOf(b))

const comparePositions = ([ax, ay, az]: Pos, [bx, by, bz]: Pos): number => ay - by || az - bz || ax - bx

const timelines = new WeakMap<readonly Event[], { scene: RunFile["scene"]; timeline: Timeline }>()

/** The steps, the signals and the scene all need the one of the same player. */
export function timeline(scene: RunFile["scene"], events: readonly Event[]): Timeline {
  const known = timelines.get(events)
  if (known?.scene === scene) return known.timeline
  const made = makeTimeline(scene, events)
  timelines.set(events, { scene, timeline: made })
  return made
}

function makeTimeline(scene: RunFile["scene"], events: readonly Event[]): Timeline {
  const history = new Map(scene.map(({ pos, state }) => [keyOf(pos), [{ tick: SCENE_TICK, state }]]))
  const byTick = [...Map.groupBy(events, (event) => event.tick)].sort(([a], [b]) => a - b)
  const changes = new Map<number, Change[]>()
  for (const [tick, seen] of byTick) {
    if (tick <= RESET_TICK) continue
    const changed: Change[] = []
    for (const [key, after] of finalStates(seen)) {
      const states = history.get(key) ?? []
      const before = states.at(-1)?.state ?? AIR
      if (before === after) continue
      states.push({ tick, state: after })
      history.set(key, states)
      changed.push({ key, before, after })
    }
    if (changed.length > 0) changes.set(tick, inOrder(changed))
  }
  return { history, events: new Map(byTick), changes, changeTicks: [...changes.keys()] }
}

/** Reads each position only once, which counts when thousands of blocks move in one tick. */
function inOrder(changes: Change[]): Change[] {
  return changes.map((change) => ({ change, pos: posOf(change.key) })).sort((a, b) => comparePositions(a.pos, b.pos)).map(({ change }) => change)
}

function finalStates(events: Event[]): Map<string, BlockState> {
  return new Map(events.filter((event) => event.kind === "block").map(({ pos, state }) => [keyOf(pos), state]))
}

export function stateAt(timeline: Timeline, key: string, tick: number): BlockState {
  return timeline.history.get(key)?.findLast((step) => step.tick <= tick)?.state ?? AIR
}

/** Every part of the page asks for the same moment, and the pointer asks again with every move. */
const lastWorlds = new WeakMap<Timeline, { tick: number; world: World }>()

export function worldAt(timeline: Timeline, tick: number): World {
  const last = lastWorlds.get(timeline)
  if (last?.tick === tick) return last.world
  const world = new Map<string, BlockState>()
  for (const key of timeline.history.keys()) {
    const state = stateAt(timeline, key, tick)
    if (state !== AIR) world.set(key, state)
  }
  lastWorlds.set(timeline, { tick, world })
  return world
}

export const changesAt = ({ changes }: Timeline, tick: number): readonly Change[] => changes.get(tick) ?? []

export function differences(a: World, b: World): string[] {
  return [...new Set([...a.keys(), ...b.keys()])].filter((key) => a.get(key) !== b.get(key)).sort(byPosition)
}

/** The nearest tick after (or before) `from`. `ticks` is sorted. */
export function jump(ticks: readonly number[], from: number, direction: 1 | -1): number | undefined {
  return direction === 1 ? ticks.find((tick) => tick > from) : ticks.findLast((tick) => tick < from)
}

const WIDEST_WINDOW = 240

/** The first of the ticks to show. A long run does not fit, so the window stays until `tick` leaves it, and ends at the last tick. */
export function windowFrom(before: number, tick: number, lastTick: number): number {
  const furthest = Math.max(0, lastTick + 1 - WIDEST_WINDOW)
  if (tick === lastTick) return furthest
  if (tick >= before && tick < before + WIDEST_WINDOW) return Math.min(before, furthest)
  const margin = Math.round(WIDEST_WINDOW * (tick < before ? 0.75 : 0.25))
  return Math.min(furthest, Math.max(0, tick - margin))
}

export const windowWidth = (lastTick: number): number => Math.min(lastTick + 1, WIDEST_WINDOW)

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
