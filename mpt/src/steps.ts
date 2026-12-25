import { inject, recordArtifact, type RunnerTestCase, type TestArtifactBase } from "vitest"
import type { Reporter, TestCase } from "vitest/node"
import type { RunStep } from "./protocol.ts"

const TYPE = "mpt:steps"

interface StepsArtifact extends TestArtifactBase {
  type: typeof TYPE
  engine: string
  steps: RunStep[]
}

declare module "vitest" {
  interface TestArtifactRegistry {
    [TYPE]: StepsArtifact
  }
  interface ProvidedContext {
    mptSteps?: boolean
  }
}

/** A part of a reporter that asks the workers for the steps inside each test. Without it they send none. */
export function listenToSteps(onStep: (test: TestCase, engine: string, step: RunStep) => void): Reporter {
  return {
    onInit: (vitest) => vitest.provide("mptSteps", true),
    onTestCaseArtifactRecord: (test, artifact) => {
      if (artifact.type === TYPE) for (const step of artifact.steps) onStep(test, artifact.engine, step)
    },
  }
}

export interface Sender {
  send(step: RunStep): void
  /** Resolves when everything has left this process. */
  sent(): Promise<unknown>
}

/** Nothing if nobody listens. A worker can outlive a run, so every test asks again. */
export function senderFor(task: RunnerTestCase, engine: string): Sender | undefined {
  if (!inject("mptSteps")) return undefined
  let waiting: RunStep[] = []
  let sending: Promise<unknown> = Promise.resolve()
  return {
    send(step) {
      if (waiting.push(step) > 1) return
      // Whatever comes until the last message has left goes together, so a slow reader does not slow the test down.
      sending = sending.then(() => recordArtifact(task, { type: TYPE, engine, steps: waiting.splice(0) })).catch(() => {})
    },
    sent: () => sending,
  }
}
