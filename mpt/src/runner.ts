import { readFile } from "node:fs/promises"
import { join, relative } from "node:path"
import type { TestCase, TestModule } from "vitest/node"
import type { Outcome, RunStep } from "./protocol.ts"
import { lacking, loadEngines } from "./engines.ts"
import { messageOf } from "./failure.ts"
import { projectOf } from "./files.ts"
import { DEFAULT_TESTS } from "./paths.ts"
import { collectTests, runTests } from "./start.ts"
import { listenToSteps } from "./steps.ts"

// These shapes are the ones that `mpt/viewer/shared/runner.ts` asks for.
export interface TestRef {
  file: string
  name: string
}

export type RunProgress =
  | { kind: "queued"; tests: TestRef[] }
  | { kind: "started"; test: TestRef }
  /** Only when asked for with `steps`, between `started` and `finished`. A preview: the run file has it all. */
  | { kind: "step"; test: TestRef; engine: string; step: RunStep }
  | { kind: "finished"; test: TestRef; outcome: Outcome; reason?: string }
  | { kind: "log"; text: string }

/** Lists and runs tests for another program, such as the viewer. Files are relative to the project, as in run files. */
export class Runner {
  readonly #tests: string
  readonly project: string

  constructor(tests = DEFAULT_TESTS) {
    this.#tests = tests
    this.project = projectOf(tests)
  }

  async list(): Promise<{ engines: string[]; internal: string[]; tests: (TestRef & { line?: number })[] }> {
    const tests = await collectTests(this.#tests, (modules) =>
      modules.flatMap((module) =>
        [...module.children.allTests()].map((test) => ({
          ...this.#ref(test),
          ...(test.location && { line: test.location.line }),
        })),
      ),
    )
    const engines = [...loadEngines().values()].filter((engine) => !lacking(engine))
    return { engines: engines.map(({ name }) => name), internal: engines.filter(({ internal }) => internal).map(({ name }) => name), tests }
  }

  source(file: string): Promise<string> {
    return readFile(join(this.project, file), "utf8")
  }

  async *run(request: { engine: string; file?: string; name?: string; tests?: TestRef[]; steps?: boolean }, signal: AbortSignal): AsyncGenerator<RunProgress> {
    const ready: RunProgress[] = []
    let wake = () => {}
    const push = (progress: RunProgress) => {
      ready.push(progress)
      wake()
    }
    const reporter = {
      ...(request.steps && listenToSteps((test, engine, step) => push({ kind: "step", test: this.#ref(test), engine, step }))),
      onTestModuleCollected: (module: TestModule) => {
        const tests = [...module.children.allTests()].filter((test) => test.options.mode === "run")
        push({ kind: "queued", tests: tests.map((test) => this.#ref(test)) })
      },
      onTestCaseReady: (test: TestCase) => {
        if (test.options.mode === "run") push({ kind: "started", test: this.#ref(test) })
      },
      onTestCaseResult: (test: TestCase) => {
        const report = test.meta().mpt
        if (report) {
          push({ kind: "finished", test: this.#ref(test), outcome: report.outcome, ...(report.reason && { reason: report.reason }) })
        }
      },
      onTestModuleEnd: (module: TestModule) => {
        for (const error of module.errors()) push({ kind: "log", text: `${module.moduleId}: ${error.message}` })
      },
    }
    const files = request.tests ? [...new Set(request.tests.map(({ file }) => file))] : request.file ? [request.file] : []
    let ended: { error?: unknown } | undefined
    const running = runTests(
      {
        mode: "test",
        engines: [request.engine],
        from: this.#tests,
        name: request.tests?.map(({ name }) => name) ?? request.name,
        exact: true,
        ...(files.length > 0 && { files: files.map((file) => join(this.project, file)) }),
      },
      reporter,
      signal,
    ).then(
      () => (ended = {}),
      (error: unknown) => (ended = { error }),
    )
    void running.then(() => wake())
    while (true) {
      yield* ready.splice(0)
      if (ended && ready.length === 0) break
      await new Promise<void>((resolve) => {
        wake = resolve
        if (ready.length || ended) resolve()
      })
    }
    if (ended.error) throw new Error(messageOf(ended.error))
  }

  #ref(test: TestCase): TestRef {
    return { file: relative(this.project, test.module.moduleId), name: test.name }
  }
}
