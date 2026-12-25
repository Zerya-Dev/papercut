import type { Job } from "./job.ts"
import type { Need } from "./runner.ts"

/** What the viewer needs from whoever measures servers. `mpt/src/bench/runner.ts` implements it. */
export interface BenchRunner {
  needs(): Record<string, Need>
  /** Whether anybody measures on this machine right now, also in a terminal. */
  isMachineTaken(): Promise<boolean>
  /** Fails when the benchmark itself broke, with a sentence for people. Ends soon after `signal` aborts. */
  run(wish: BenchWish | "continue", onProgress: (progress: BenchProgress) => void, signal: AbortSignal): Promise<void>
}

/** A quick benchmark. A full one takes hours, so it is started in a terminal. */
export interface BenchWish {
  /** The others are compared with the first one. */
  engines: string[]
  scenes: string[]
  rounds: number
}

/** How long to measure. The first one is the fast choice, and those from 8 on say which server is better. */
export const ROUNDS = [2, 5, 10, 20] as const

export type BenchProgress =
  | { kind: "phase"; name: string; left?: string }
  | { kind: "log"; text: string }

export interface BenchJob extends Pick<Job, "id" | "status" | "began" | "phases" | "log" | "message"> {
  wish: BenchWish | "continue"
  /** How long the rest takes, in words. */
  left?: string
  /** A person stopped it, and its programs are ending. */
  isStopping?: true
}

/** One file in `.mpt/bench`. */
export interface BenchEntry {
  id: string
  modified: number
  started: string
  mode: "quick" | "full"
  rounds: number
  played: number
  isEnded: boolean
  engines: string[]
  scenes: string[]
  /** `mpt bench --continue` would take this one. */
  isNext: boolean
}

export interface Benches {
  /** Without a runner the page only shows files. */
  needs?: Record<string, Need>
  isMachineTaken: boolean
  runs: BenchEntry[]
}

/** The name of every scene that can be measured begins with it. */
export const SCENE = "bench: "
export const titleOf = (scene: string): string => (scene.startsWith(SCENE) ? scene.slice(SCENE.length) : scene)
