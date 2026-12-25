import type { TestCase, TestModule, Vitest } from "vitest/node"
import type { Report } from "../execute.ts"
import type { RunStep } from "../protocol.ts"
import { open } from "../start.ts"
import { listenToSteps } from "../steps.ts"
import { WarmPool } from "./pool.ts"

/** Titles are the names that Vitest shows. With several engines they end with the engine. */
export interface Selected {
  file: string
  /** Without it, the whole file. */
  titles?: string[]
}

export interface Listener {
  collected(file: string, titles: string[], chosen: string[]): void
  started(file: string, title: string): void
  /** Something inside the running test, see `RunStep`. */
  step(file: string, title: string, engine: string, step: RunStep): void
  finished(file: string, title: string, report: Report): void
  /** Something outside of any test went wrong. */
  problem(text: string): void
  log(text: string): void
}

/** What the reporter needs to know about the run that is going on. */
interface Current {
  listener?: Listener
  signal?: AbortSignal
  playing?: () => void
}

/** The test files, loaded once and played again and again on servers that stay up. */
export class Suite {
  /** Tests send their steps only when somebody shows them. */
  hasSteps = false
  readonly #vitest: Vitest
  readonly #pool: WarmPool
  readonly #current: Current

  static async open(from: string, engines: string[]): Promise<Suite> {
    const pool = new WarmPool()
    const current: Current = {}
    const { instance } = await open({ mode: "test", engines, from, pool, workers: 1 }, reporterFor(current))
    return new Suite(instance, pool, current)
  }

  private constructor(vitest: Vitest, pool: WarmPool, current: Current) {
    this.#vitest = vitest
    this.#pool = pool
    this.#current = current
  }

  async files(filters: string[]): Promise<string[]> {
    this.#vitest.clearSpecificationsCache()
    const found = await this.#vitest.globTestSpecifications(filters)
    return found.map(({ moduleId }) => moduleId).sort()
  }

  changed(paths: Iterable<string>): void {
    for (const path of paths) this.#vitest.invalidateFile(path)
  }

  renew(engines: string[]): void {
    this.#pool.renew(engines)
  }

  /** Resolves when nothing runs any more, also after `signal`. */
  async play(selected: Selected[], name: string | undefined, listener: Listener, signal: AbortSignal): Promise<void> {
    if (selected.length === 0 || signal.aborted) return
    const project = this.#vitest.getRootProject()
    const pattern = name === undefined ? undefined : new RegExp(RegExp.escape(name))
    const specifications = selected.map(({ file, titles }) =>
      project.createSpecification(file, titles ? { testNames: titles } : pattern ? { testNamePattern: pattern } : undefined),
    )
    this.#vitest.provide("mptSteps", this.hasSteps)
    // Vitest forgets a stop that comes before the worker has the first file.
    let isPlaying = false
    let isStopped = false
    const stop = () => {
      if (!isPlaying || isStopped) return
      isStopped = true
      void this.#vitest.cancelCurrentRun("keyboard-input")
    }
    signal.addEventListener("abort", stop)
    Object.assign(this.#current, {
      listener,
      signal,
      playing: () => {
        isPlaying = true
        if (signal.aborted) stop()
      },
    })
    try {
      await this.#vitest.runTestSpecifications(specifications, false)
      await this.#pool.returned
    } finally {
      signal.removeEventListener("abort", stop)
      delete this.#current.listener
    }
  }

  async close(): Promise<void> {
    await this.#pool.close()
    await this.#vitest.close()
  }
}

function reporterFor(current: Current) {
  const tell = (event: (listener: Listener) => void) => {
    if (current.listener && !current.signal?.aborted) event(current.listener)
  }
  return {
    ...listenToSteps((test, engine, step) => tell((listener) => listener.step(test.module.moduleId, test.name, engine, step))),
    onTestModuleQueued: () => current.playing?.(),
    onTestModuleCollected: (module: TestModule) => {
      const tests = [...module.children.allTests()]
      const chosen = tests.filter((test) => test.options.mode === "run")
      tell((listener) => listener.collected(module.moduleId, tests.map(({ name }) => name), chosen.map(({ name }) => name)))
    },
    onTestCaseReady: (test: TestCase) => {
      if (test.options.mode === "run") tell((listener) => listener.started(test.module.moduleId, test.name))
    },
    onTestCaseResult: (test: TestCase) => {
      const report = test.meta().mpt
      if (report) tell((listener) => listener.finished(test.module.moduleId, test.name, report))
      else if (test.result().state === "failed") tell((listener) => listener.problem(`${test.name}: ${test.result().errors?.[0]?.message}`))
    },
    onUserConsoleLog: ({ content }: { content: string }) => tell((listener) => listener.log(content.trimEnd())),
    onTestRunEnd: (modules: readonly TestModule[], errors: readonly { message?: string }[]) => {
      const problems = [...modules.flatMap((module) => module.errors().map(({ message }) => `${module.moduleId}: ${message}`)), ...errors.map((error) => error.message ?? String(error))]
      for (const problem of problems) tell((listener) => listener.problem(problem))
    },
  }
}
