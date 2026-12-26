import type { About, RunEntry, Tests } from "../shared/api.ts"
import type { BenchFile } from "../../src/bench/result.ts"
import { type Benches, type BenchJob, ROUNDS } from "../shared/bench.ts"
import type { Job } from "../shared/job.ts"
import { plainName } from "../shared/network.ts"
import type { Need, TestRef } from "../shared/runner.ts"
import { type Filter, NO_FILTER } from "./model/list.ts"
import { type Range, rangeAfter } from "./model/range.ts"
import type { Opened } from "./model/opened.ts"
import { catalog } from "./model/catalog.ts"
import { lastOf } from "./model/once.ts"
import { RECORDING, serversOn } from "./model/servers.ts"
import { type Step, stepsOfBoth } from "./model/steps.ts"

export const VIEWS = ["changes", "signals", "source", "log", "servers", "network"] as const
export type View = (typeof VIEWS)[number]

export interface AppState extends GameState {
  runs: RunEntry[] | undefined
  tests: Tests | undefined
  job: Job | null
  about: About
  connected: boolean
  /** `mpt worldgen` saved chunks, which have a page of their own. */
  hasChunks: boolean
  filter: Filter
  /** The server that a person chose for the page. */
  main: string | undefined
  /** The page compares with these. Without any, it is about one server. */
  others: readonly string[]

  /** The run in the address. It may be gone or broken. */
  runId: string | undefined
  test: TestRef | undefined
  /** The server that a person chose for the open test, although it has not run there. */
  server: string | undefined
  /** The open run stands for what was recorded, and not for what its server did. */
  isRecording: boolean
  /** A person asked for this run of the open test, and it is not there yet. */
  awaited: { engine: string; since: number } | undefined
  view: View
  opened: Opened | undefined
  /** Why there is no opened run although one is chosen. */
  problem: string | undefined
  tick: number
  /** The part of the run that the timeline shows. Whoever sets it wants exactly that, otherwise it goes with the tick. */
  range: Range
  /** The step that a person chose, until the tick changes in another way. */
  step: string | undefined
  /** The server of the open run, as people call it. */
  name: string | undefined
  /** The run of another server, in a scene of its own next to the open one. */
  beside: { name: string; opened: Opened; modified?: number } | undefined
  /** What a person chose for the second scene. */
  compared: string | undefined
  /** The open run got longer a moment ago, because somebody is still playing in it. */
  growing: boolean
  /** The open run is a test that runs right now. */
  live: boolean
  selected: string | undefined
  /** A block that the pointer is on in the timeline. */
  hovered: string | undefined
  playing: boolean
  /** How much of the time to the next tick is over while the run plays, from 0 to below 1. */
  part: number
  speed: number

  /** The page shows benchmarks in the place of tests. */
  isBench: boolean
  benches: Benches | undefined
  benchJob: BenchJob | null
  /** Without one, the newest is open. */
  benchId: string | undefined
  bench: { id: string; modified: number; file: BenchFile } | undefined
  /** Those to measure. The first one until a person chose. */
  benchScenes: readonly string[] | undefined
  benchServers: readonly string[] | undefined
  benchRounds: number

}

/** What the page has of Minecraft. */
export interface GameState {
  assets: {
    /** Blocks and items have their pictures. */
    blocks: boolean
    client: { state: "missing" | "ready" } | { state: "downloading"; received: number; total: number } | { state: "failed"; message: string }
  } | undefined
  textures: boolean
  consentClosed: boolean
}

export const EMPTY: Readonly<AppState> = {
  runs: undefined,
  tests: undefined,
  job: null,
  about: {},
  connected: true,
  hasChunks: false,
  filter: NO_FILTER,
  main: undefined,
  others: [],
  runId: undefined,
  test: undefined,
  server: undefined,
  isRecording: false,
  awaited: undefined,
  view: "changes",
  opened: undefined,
  problem: undefined,
  tick: 0,
  range: { from: 0, ticks: 1 },
  step: undefined,
  name: undefined,
  beside: undefined,
  compared: undefined,
  growing: false,
  live: false,
  selected: undefined,
  hovered: undefined,
  playing: false,
  part: 0,
  speed: 5,
  isBench: false,
  benches: undefined,
  benchJob: null,
  benchId: undefined,
  bench: undefined,
  benchScenes: undefined,
  benchServers: undefined,
  benchRounds: ROUNDS[0],
  assets: undefined,
  textures: true,
  consentClosed: false,
}

/** What stands between a server and its first test, as far as the page knows. */
export const needOf = ({ tests }: AppState, engine: string): Need | undefined => (tests?.runner ? tests.needs?.[engine] : undefined)

export const isRunnable = (state: AppState, engine: string): boolean =>
  state.tests?.runner === true && state.tests.engines.includes(engine) && needOf(state, engine)?.state !== "impossible"

/** Tests and benchmarks would disturb each other. */
export const isBusy = ({ job, benchJob }: AppState): boolean => job?.status === "running" || benchJob?.status === "running"

/** The server of the page, and those that it is compared with. */
export const pageServers = ({ tests, runs, main, others }: AppState): string[] => serversOn(catalog(tests, runs).engines, main, others)

/** Where the open test runs when a person asks for it. Without a run, that is the server of the page. */
export function serversToRun(state: AppState): string[] {
  const { test, tests, runs } = state
  if (!test || !catalog(tests, runs).find(test)?.listed) return []
  const servers = pageServers(state)
  const shown = serverShown(state)
  return (servers.length > 1 || shown === undefined ? servers : [shown]).filter((name) => isRunnable(state, name))
}

/** The server that the first scene is about, also before it has run the test. */
export function serverShown({ awaited, live, opened, runs, runId, server }: AppState): string | undefined {
  if (awaited) return awaited.engine
  const run = runs?.find(({ id }) => id === runId)
  return live ? opened?.run.engineName : run && !("broken" in run) ? plainName(run.engine) : server
}

const bothSteps = lastOf((opened: Opened, name: string, beside: Opened, other: string) => stepsOfBoth({ name, steps: opened.steps }, { name: other, steps: beside.steps }))

/** The steps that the page lists: those of the open run, and while it compares what failed on the other server. */
export function stepsShown({ opened, name, beside }: Pick<AppState, "opened" | "name" | "beside">): readonly Step[] {
  if (!opened) return []
  return beside && name !== undefined && name !== RECORDING && beside.name !== RECORDING ? bothSteps(opened, name, beside.opened, beside.name) : opened.steps
}

/** For the store of the page with tests. */
export function withRange(state: Readonly<AppState>, before: Readonly<AppState>): Readonly<AppState> {
  const range = rangeAfter(state, before)
  return range === state.range ? state : { ...state, range }
}

type Listener<State> = (state: Readonly<State>, changed: (...keys: (keyof State)[]) => boolean) => void

export class Store<State extends object = AppState> {
  state: Readonly<State>
  private readonly listeners: Listener<State>[] = []
  private before: Readonly<State>
  private scheduled = false
  private readonly settle: (state: Readonly<State>, before: Readonly<State>) => Readonly<State>

  /** `settle` works out what depends on the rest, before anybody hears of the change. */
  constructor(state: State, settle: Store<State>["settle"] = (state) => state) {
    this.state = state
    this.before = state
    this.settle = settle
  }

  /** Listeners run once, after all changes of the current task. */
  set(patch: Partial<State>) {
    this.state = { ...this.state, ...patch }
    if (this.scheduled) return
    this.scheduled = true
    queueMicrotask(() => {
      this.scheduled = false
      const { before } = this
      const state = (this.before = this.state = this.settle(this.state, before))
      for (const listener of this.listeners) listener(state, (...keys) => keys.some((key) => state[key] !== before[key]))
    })
  }

  listen(listener: Listener<State>) {
    this.listeners.push(listener)
    listener(this.state, () => true)
  }
}
