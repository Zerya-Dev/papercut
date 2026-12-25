import { readFileSync } from "node:fs"
import { readFile } from "node:fs/promises"
import { join, relative } from "node:path"
import type { TestCase, TestModule } from "vitest/node"
import type { Outcome, RunStep } from "./protocol.ts"
import { findEngine, loadEngines, prepare, Unprepared } from "./engines.ts"
import { Failure, messageOf } from "./failure.ts"
import { projectOf } from "./files.ts"
import { explain, type Need, needOf } from "./needs.ts"
import { DEFAULT_TESTS } from "./paths.ts"
import { collectTests, runTests } from "./start.ts"
import { listenToSteps } from "./steps.ts"

// These shapes are the ones that `mpt/viewer/shared/runner.ts` asks for.
export interface TestRef {
  file: string
  name: string
}

export type RunProgress =
  | { kind: "phase"; name: string }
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

  async list(): Promise<{ engines: string[]; internal: string[]; needs: Record<string, Need>; tests: (TestRef & { line?: number })[] }> {
    const tests = await collectTests(this.#tests, (modules) =>
      modules.flatMap((module) =>
        [...module.children.allTests()].map((test) => ({
          ...this.#ref(test),
          ...(test.location && { line: test.location.line }),
        })),
      ),
    )
    const engines = [...loadEngines().values()]
    return {
      engines: engines.map(({ name }) => name),
      internal: engines.filter(({ internal }) => internal).map(({ name }) => name),
      needs: Object.fromEntries(engines.map((engine) => [engine.name, needOf(engine)])),
      tests,
    }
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
    const engine = findEngine(request.engine)
    const outcomes: { outcome: Outcome; reason: string | undefined }[] = []
    const problems: string[] = []
    let isPlaying = false
    const playing = () => {
      if (!isPlaying) push({ kind: "phase", name: "Running the tests" })
      isPlaying = true
    }
    const reporter = {
      ...(request.steps && listenToSteps((test, engine, step) => {
        playing()
        push({ kind: "step", test: this.#ref(test), engine, step })
      })),
      onTestModuleCollected: (module: TestModule) => {
        const tests = [...module.children.allTests()].filter((test) => test.options.mode === "run")
        push({ kind: "queued", tests: tests.map((test) => this.#ref(test)) })
      },
      onTestCaseReady: (test: TestCase) => {
        if (test.options.mode === "run") push({ kind: "started", test: this.#ref(test) })
      },
      onTestCaseResult: (test: TestCase) => {
        const report = test.meta().mpt
        if (!report) {
          if (test.result().state === "failed") problems.push(`${test.name}: ${test.result().errors?.[0]?.message}`)
          return
        }
        outcomes.push({ outcome: report.outcome, reason: report.reason })
        if (report.outcome !== "error") playing()
        if (report.log) push({ kind: "log", text: readFileSync(report.log, "utf8") })
        push({ kind: "finished", test: this.#ref(test), outcome: report.outcome, ...(report.reason && { reason: report.reason }) })
      },
      onTestRunEnd: (modules: readonly TestModule[], errors: readonly { message?: string }[]) => {
        for (const module of modules) for (const error of module.errors()) problems.push(`${relative(this.project, module.moduleId)}: ${error.message}`)
        for (const error of errors) problems.push(error.message ?? String(error))
      },
    }
    const files = request.tests ? [...new Set(request.tests.map(({ file }) => file))] : request.file ? [request.file] : []
    let ended: { error?: unknown } | undefined
    const play = async () => {
      await prepare(engine, {
        onStep: (doing) => push({ kind: "phase", name: doing }),
        onOutput: (text) => push({ kind: "log", text }),
        signal,
      })
      if (signal.aborted) return
      push({ kind: "phase", name: `Starting ${engine.name}` })
      await runTests(
        {
          mode: "test",
          engines: [engine.name],
          from: this.#tests,
          name: request.tests?.map(({ name }) => name) ?? request.name,
          exact: true,
          isPrepared: true,
          ...(files.length > 0 && { files: files.map((file) => join(this.project, file)) }),
        },
        reporter,
        signal,
      )
      if (!signal.aborted) check()
    }
    const check = () => {
      for (const problem of problems) push({ kind: "log", text: `${problem}\n` })
      const [first] = outcomes
      if (problems.length > 0) throw new Failure("error", first ? `Not everything ran. ${problems[0]}` : `No test ran. ${problems[0]}`)
      if (first && request.steps && !isPlaying && outcomes.every(({ reason }) => reason === first.reason)) {
        push({ kind: "log", text: `${first.reason}\n` })
        throw new Failure("error", `${engine.name} did not start, so no test ran: ${first.reason?.split("\n")[0]}`)
      }
    }
    const running = play().then(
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
    const { error } = ended
    if (error instanceof Unprepared) throw new Error(explain(error.doing, error.output))
    if (error) throw new Error(messageOf(error))
  }

  #ref(test: TestCase): TestRef {
    return { file: relative(this.project, test.module.moduleId), name: test.name }
  }
}
