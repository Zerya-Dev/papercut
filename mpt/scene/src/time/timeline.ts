import type { BlockState, Event, Pos } from "../../../src/protocol.ts"

/** What a recording has before its first tick. */
export type Start = readonly { pos: Pos; state: BlockState }[]

export type World = ReadonlyMap<string, BlockState>

export interface Change {
  key: string
  before: BlockState
  after: BlockState
}

type History = readonly { tick: number; state: BlockState }[]

/** What one player saw of the scene, or should have seen. */
export interface Timeline {
  /** For each position its states in order. The scene itself is at `SCENE_TICK`. */
  history: ReadonlyMap<string, History>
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

const timelines = new WeakMap<readonly Event[], { scene: Start; timeline: Timeline }>()

/** The steps, the signals and the scene all need the one of the same player. */
export function timeline(scene: Start, events: readonly Event[]): Timeline {
  const known = timelines.get(events)
  if (known?.scene === scene) return known.timeline
  const made = makeTimeline(scene, events)
  timelines.set(events, { scene, timeline: made })
  return made
}

function makeTimeline(scene: Start, events: readonly Event[]): Timeline {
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

export function worldAt(timeline: Timeline, tick: number): World {
  const world = new Map<string, BlockState>()
  for (const key of timeline.history.keys()) {
    const state = stateAt(timeline, key, tick)
    if (state !== AIR) world.set(key, state)
  }
  return world
}

export const changesAt = ({ changes }: Timeline, tick: number): readonly Change[] => changes.get(tick) ?? []

export function differences(a: World, b: World): string[] {
  return [...new Set([...a.keys(), ...b.keys()])].filter((key) => a.get(key) !== b.get(key)).sort(byPosition)
}

const partings = new WeakMap<Timeline, WeakMap<Timeline, string[]>>()

/** The same as `differences` of both worlds in this tick, without going through all of their blocks. */
export function differencesAt(a: Timeline, b: Timeline, tick: number): string[] {
  const known = partings.get(a) ?? new WeakMap<Timeline, string[]>()
  partings.set(a, known)
  let keys = known.get(b)
  if (!keys) {
    keys = [...new Set([...a.history.keys(), ...b.history.keys()])].filter((key) => !isSameHistory(a.history.get(key), b.history.get(key))).sort(byPosition)
    known.set(b, keys)
  }
  return keys.filter((key) => stateAt(a, key, tick) !== stateAt(b, key, tick))
}

function isSameHistory(a: History | undefined, b: History | undefined): boolean {
  return a?.length === b?.length && (a ?? []).every(({ tick, state }, index) => tick === b![index]!.tick && state === b![index]!.state)
}
