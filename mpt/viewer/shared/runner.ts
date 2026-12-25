import type { Outcome, RunStep } from "../../src/protocol.ts"

/** What the viewer needs from whoever runs tests. The `mpt` CLI implements it; the viewer knows nothing else about running. */
export interface TestRunner {
  list(): Promise<TestList>
  /** Called only with a `file` from the last `list()`. */
  source(file: string): Promise<string>
  /** Ends when everything has finished. Throws when the run itself broke, not when a test failed. Stops soon after `signal` aborts. */
  run(request: RunRequest, signal: AbortSignal): AsyncIterable<RunProgress>
}

export interface TestList {
  /** The same names as `engineName` in the run files. The page starts with the first one chosen. */
  engines: string[]
  /** Those that MPT uses for itself, such as vanilla without a driver. People do not compare servers with them. */
  internal?: string[]
  /** For each engine what stands between it and its first test. */
  needs?: Record<string, Need>
  tests: TestInfo[]
}

export interface Need {
  state: "ready" | "prepares" | "impossible"
  /** A sentence for people. */
  text: string
}

export interface TestRef {
  file: string
  name: string
}

export interface TestInfo extends TestRef {
  /** Counts from 1. */
  line?: number
}

export interface RunRequest {
  engine: string
  /** Without `file` everything runs, without `name` the whole file. */
  file?: string
  name?: string
  /** Only these, in the place of `file` and `name`. */
  tests?: TestRef[]
  /** Asks for the progress of kind `step`. */
  steps?: boolean
}

/** The same on several servers, one after another. */
export interface JobRequest extends RunRequest {
  /** The servers after `engine`. */
  more?: string[]
}

export type RunProgress =
  /** From now on it does this, for example "Building papercut". Failing ends the run with an error. */
  | { kind: "phase"; name: string }
  | { kind: "queued"; tests: TestRef[] }
  | { kind: "started"; test: TestRef }
  /** Only when asked for with `steps`. What a test does right now, a preview: the run file has it all. */
  | { kind: "step"; test: TestRef; engine: string; step: RunStep }
  /** The run file is already on disk when this arrives. */
  | { kind: "finished"; test: TestRef; outcome: Outcome; reason?: string }
  /** Output as it comes, with its line breaks. */
  | { kind: "log"; text: string }
