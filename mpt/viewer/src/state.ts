import type { About, AssetStatus, RunEntry, Tests } from "../shared/api.ts"
import type { Job } from "../shared/job.ts"
import type { TestRef } from "../shared/runner.ts"
import { type Filter, NO_FILTER } from "./model/list.ts"
import type { Opened } from "./model/opened.ts"
import type { Side } from "./model/world.ts"

export const VIEWS = ["changes", "expected", "signals", "source", "log", "engines", "network"] as const
export type View = (typeof VIEWS)[number]

export interface AppState {
  runs: RunEntry[] | undefined
  tests: Tests | undefined
  job: Job | null
  about: About
  connected: boolean
  filter: Filter

  /** The run in the address. It may be gone or broken. */
  runId: string | undefined
  test: TestRef | undefined
  view: View
  opened: Opened | undefined
  /** Why there is no opened run although one is chosen. */
  problem: string | undefined
  tick: number
  /** The step that a person chose, until the tick changes in another way. */
  step: string | undefined
  /** The earlier tick to show in the scene, to see what a step changed. */
  before: number | undefined
  /** The run of another server, next to the open one. */
  beside: { name: string; opened: Opened } | undefined
  /** The server of the open run, where two are shown. */
  name: string | undefined
  /** The open run got longer a moment ago, because somebody is still playing in it. */
  growing: boolean
  /** The open run is a test that runs right now. */
  live: boolean
  side: Side
  selected: string | undefined
  /** A block that the pointer is on in the timeline. */
  hovered: string | undefined
  playing: boolean
  speed: number

  assets: AssetStatus | undefined
  textures: boolean
  consentClosed: boolean
}

export const EMPTY: Readonly<AppState> = {
  runs: undefined,
  tests: undefined,
  job: null,
  about: {},
  connected: true,
  filter: NO_FILTER,
  runId: undefined,
  test: undefined,
  view: "changes",
  opened: undefined,
  problem: undefined,
  tick: 0,
  step: undefined,
  before: undefined,
  beside: undefined,
  name: undefined,
  growing: false,
  live: false,
  side: "actual",
  selected: undefined,
  hovered: undefined,
  playing: false,
  speed: 5,
  assets: undefined,
  textures: true,
  consentClosed: false,
}

type Listener = (state: Readonly<AppState>, changed: (...keys: (keyof AppState)[]) => boolean) => void

export class Store {
  state: Readonly<AppState>
  private readonly listeners: Listener[] = []
  private before: Readonly<AppState>
  private scheduled = false

  constructor(state: AppState) {
    this.state = state
    this.before = state
  }

  /** Listeners run once, after all changes of the current task. */
  set(patch: Partial<AppState>) {
    this.state = { ...this.state, ...patch }
    if (this.scheduled) return
    this.scheduled = true
    queueMicrotask(() => {
      this.scheduled = false
      const { state, before } = this
      this.before = state
      for (const listener of this.listeners) listener(state, (...keys) => keys.some((key) => state[key] !== before[key]))
    })
  }

  listen(listener: Listener) {
    this.listeners.push(listener)
    listener(this.state, () => true)
  }
}
