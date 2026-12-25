import type { Outcome } from "../../src/protocol.ts"
import type { BenchJob } from "./bench.ts"
import type { Job, JobUpdate } from "./job.ts"
import type { TestList } from "./runner.ts"

// GET  /api/runs                 RunEntry[]
// GET  /api/run?id=              RunFile, as it is on disk
// GET  /api/terrain              TerrainEntry[], see terrain.ts
// GET  /api/terrain-file?id=     SavedTerrain, as it is on disk
// GET  /api/tests                Tests
// GET  /api/source?file=         text
// GET  /api/about                About
// POST /api/open                 { file, line }, opens a listed test file in the editor that About names
// GET  /api/network?file=&name=&engine=&player=   Network
// GET  /api/packet?capture=&n=        one packet with its fields, as the recorder wrote it
// GET  /api/packet-bytes?capture=&n=  the same as hexadecimal digits
// POST /api/record               NetworkRequest, runs the test through the proxy as a job
// POST /api/job                  JobRequest, answers 409 while another job runs
// POST /api/job/stop
// GET  /api/benches              Benches
// GET  /api/bench?id=            BenchFile, as it is on disk
// POST /api/bench                BenchWish or "continue", answers 409 while another benchmark runs
// POST /api/bench/stop
// GET  /api/assets?version=      AssetStatus
// GET  /api/assets.zip?version=  blockstates, models and textures of that version
// POST /api/assets/download      { version }, the person's consent
// GET  /api/events               ServerEvent as server-sent events, starting with the current job

/** `id` is the path inside the runs folder, with forward slashes. `before` is what the run before had, if that was something else. */
export type RunEntry = { id: string; modified: number } & ((RunSummary & { before?: Outcome }) | { broken: string })

export interface RunSummary {
  file: string
  name: string
  engine: string
  engineVersion: string
  minecraft: string
  outcome: Outcome
  reason?: string
  difference?: { tick: number; where: string }
  lastTick: number
  changes: number
  /** The names of all blocks that were in the scene. */
  blocks: string[]
  /** Milliseconds since 1970. */
  date?: number
}

export interface Commit {
  hash: string
  /** Milliseconds since 1970. */
  made: number
  isDirty: boolean
}

export interface About {
  /** The code that is checked out where the viewer is. */
  commit?: Commit
  /** The code beside the run files, when that is another commit. */
  runs?: Commit
  /** The program that `/api/open` starts. */
  editor?: string
}

/** Without a runner the viewer only shows files. */
export type Tests = ({ runner: true } & TestList) | { runner: false; error?: string }

export type AssetStatus =
  | { state: "ready"; source: "local" | "downloaded" }
  | { state: "missing" }
  | { state: "downloading"; received: number; total: number }
  | { state: "failed"; message: string }

export type ServerEvent =
  | { kind: "runs" }
  | { kind: "terrain" }
  | { kind: "job"; job: Job | null }
  | { kind: "job-update"; update: JobUpdate }
  /** The files in `.mpt/bench` changed. */
  | { kind: "benches" }
  | { kind: "bench"; job: BenchJob | null }
  | { kind: "assets"; version: string; status: AssetStatus }
