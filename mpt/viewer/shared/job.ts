import type { Outcome } from "../../src/protocol.ts"
import type { JobRequest, RunProgress, RunRequest, TestRef } from "./runner.ts"

export interface JobTest extends TestRef {
  state: "queued" | "running" | Outcome
  reason?: string
}

/** A part of a job. It ends when the next one begins. */
export interface Phase {
  name: string
  /** Milliseconds since 1970, by the clock of the viewer's server. */
  began: number
  ended?: number
}

/** How it went on a server. */
export type ServerResult = Pick<Job, "request" | "status" | "tests" | "phases" | "message">

/** The tests on one server. */
export interface Job {
  id: number
  request: JobRequest
  status: "running" | "done" | "stopped" | "broken"
  began: number
  tests: JobTest[]
  phases: Phase[]
  /** Lines of output. The last one may still grow. */
  log: string[]
  /** Why the run itself broke, in words for people. */
  message?: string
  /** The servers before this one, when a person asked for several. */
  earlier: ServerResult[]
}

export type JobUpdate =
  | { id: number; at: number; kind: "progress"; progress: RunProgress }
  | { id: number; at: number; kind: "end"; status: Exclude<Job["status"], "running">; message?: string }

const LOG_LINES = 5000

export function advance(job: Job, update: JobUpdate): Job {
  if (update.id !== job.id) return job
  if (update.kind === "end") {
    return { ...job, status: update.status, tests: job.tests.filter(hasEnded), phases: endLast(job.phases, update.at), ...(update.message && { message: update.message }) }
  }
  const { progress } = update
  switch (progress.kind) {
    case "phase":
      return { ...job, phases: beginPhase(job.phases, progress.name, update.at) }
    case "queued":
      return { ...job, tests: progress.tests.reduce((tests, test) => put(tests, { ...test, state: "queued" }), job.tests) }
    case "started":
      return { ...job, tests: put(job.tests, { ...progress.test, state: "running" }) }
    case "finished": {
      const { test, outcome, reason } = progress
      return { ...job, tests: put(job.tests, { ...test, state: outcome, ...(reason && { reason }) }) }
    }
    case "step":
      return job
    case "log":
      return { ...job, log: withOutput(job.log, progress.text) }
  }
}

export const hasEnded = ({ state }: JobTest): boolean => state !== "queued" && state !== "running"

export const beginPhase = (phases: readonly Phase[], name: string, at: number): Phase[] => [...endLast(phases, at), { name, began: at }]

export const endLast = (phases: readonly Phase[], at: number): Phase[] =>
  phases.map((phase, index) => (index === phases.length - 1 ? { ...phase, ended: at } : phase))

const COLOURS = /\u001b\[[\d;]*m/g

/** Programs that draw a progress bar go back to the start of the line, and only what they wrote last is left. */
export function withOutput(log: readonly string[], text: string): string[] {
  const [first, ...rest] = `${log.at(-1) ?? ""}${text.replace(COLOURS, "")}`.split("\n")
  return [...log.slice(0, -1), first!, ...rest].map((line) => line.replace(/^.*\r(?!$)/, "")).slice(-LOG_LINES)
}

export function covers({ file, name, tests }: RunRequest, test: TestRef): boolean {
  if (tests) return tests.some((each) => sameTest(each, test))
  return (file === undefined || test.file === file) && (name === undefined || test.name === name)
}

export function sameTest(a: TestRef, b: TestRef): boolean {
  return a.file === b.file && a.name === b.name
}

function put(tests: JobTest[], next: JobTest): JobTest[] {
  const { file, name } = next
  const clean: JobTest = { file, name, state: next.state, ...(next.reason && { reason: next.reason }) }
  const index = tests.findIndex((test) => sameTest(test, next))
  return index < 0 ? [...tests, clean] : tests.with(index, clean)
}
