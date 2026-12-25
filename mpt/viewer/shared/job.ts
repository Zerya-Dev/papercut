import type { Outcome } from "../../src/protocol.ts"
import type { RunProgress, RunRequest, TestRef } from "./runner.ts"

export interface JobTest extends TestRef {
  state: "queued" | "running" | Outcome
  reason?: string
}

/** One press of a run button, from start to end. */
export interface Job {
  id: number
  request: RunRequest
  status: "running" | "done" | "stopped" | "broken"
  tests: JobTest[]
  log: string[]
  /** Why the run itself broke. */
  message?: string
}

export type JobUpdate =
  | { id: number; kind: "progress"; progress: RunProgress }
  | { id: number; kind: "end"; status: Exclude<Job["status"], "running">; message?: string }

const LOG_LINES = 200

export function advance(job: Job, update: JobUpdate): Job {
  if (update.id !== job.id) return job
  if (update.kind === "end") {
    const tests = job.tests.filter(({ state }) => state !== "queued" && state !== "running")
    return { ...job, status: update.status, tests, ...(update.message && { message: update.message }) }
  }
  const { progress } = update
  switch (progress.kind) {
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
      return { ...job, log: [...job.log, progress.text].slice(-LOG_LINES) }
  }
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
