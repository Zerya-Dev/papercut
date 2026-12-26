import { existsSync } from "node:fs"
import { join } from "node:path"
import { createVitest, type PoolRunnerInitializer, type Reporter, type TestModule } from "vitest/node"
import { loadEngines } from "./engines.ts"
import type { Mode } from "./execute.ts"
import { Failure } from "./failure.ts"
import { projectOf, scenesOf, testFiles } from "./files.ts"
import { PACKAGE } from "./paths.ts"
import { recordingWorkers, workersFor } from "./workers.ts"

export interface Request {
  mode: Mode
  engines: string[]
  runs?: number
  /** The folder with tests, or one scene file of any name. */
  from: string
  /** Paths or parts of paths. */
  files?: string[]
  /** A part of the test name, or the whole name in full when `exact`. Any of several. */
  name?: string | string[] | undefined
  /** Only the tests that have a draft. */
  confirm?: boolean
  exact?: boolean
  /** Its workers are used instead of new ones. */
  pool?: PoolRunnerInitializer
  /** Each worker has one server for each engine. */
  workers?: number
  /** The caller has already called `prepare` for each engine. */
  isPrepared?: boolean
}

export async function runTests(request: Request, reporter: Reporter, signal?: AbortSignal): Promise<void> {
  const stop = () => {
    // Once is only a message, which a worker that is still loading loses. Twice ends the workers.
    for (const _ of ["ask", "force"]) void vitest.instance.cancelCurrentRun("keyboard-input")
  }
  // Vitest forgets a stop from before it has set up the run.
  const stopLate: Reporter = { onTestModuleQueued: () => void (signal?.aborted && stop()) }
  await using vitest = await open(request, reporter, stopLate)
  signal?.addEventListener("abort", stop)
  try {
    if (!signal?.aborted) await vitest.instance.start(request.files)
  } finally {
    signal?.removeEventListener("abort", stop)
  }
}

/** Loads the test files without running anything. */
export async function collectTests<T>(from: string, read: (modules: TestModule[]) => T): Promise<T> {
  // A test file registers its tests for an engine, so there has to be one. It does not start.
  const [engine] = loadEngines().keys()
  await using vitest = await open({ mode: "explore", engines: [engine!], from }, {})
  process.env.MPT_COLLECT = "1"
  // Names such as `a pulse of ${ticks}` are known only once the file has run.
  const { testModules, unhandledErrors } = await vitest.instance.collect(undefined, { staticParse: false }).finally(() => delete process.env.MPT_COLLECT)
  const [broken] = [...testModules.flatMap((module) => module.errors()), ...(unhandledErrors as { message: string }[])]
  if (broken) throw new Failure("error", broken.message)
  return read(testModules)
}

export async function open({ mode, engines, runs = 1, from, files, name, exact, confirm, pool, workers, isPrepared }: Request, ...reporters: Reporter[]) {
  if (!existsSync(from)) throw new Failure("error", `${from} does not exist`)
  const { root, include } = scenesOf(from)
  const project = projectOf(root)
  Object.assign(process.env, {
    MPT_MODE: mode,
    MPT_ENGINE: [...new Set(engines)].join(","),
    MPT_RUNS: String(runs),
    MPT_PROJECT: project,
    MPT_FILTERED: name?.toString() ?? "",
    MPT_CONFIRM: confirm ? "1" : "",
    MPT_PREPARED: isPrepared ? "1" : "",
  })
  const instance = await createVitest(
    "test",
    {
      config: join(PACKAGE, "vitest.config.ts"),
      root,
      include: [include],
      ...(name && { testNamePattern: exact ? `^(${[name].flat().map(RegExp.escape).join("|")})( \\[[^\\]]*\\])?$` : [name].flat().map(RegExp.escape).join("|") }),
      ...(pool && { pool }),
      maxWorkers: workers ?? (mode === "record" ? recordingWorkers() : workersFor(testFiles(from, files).length, engines)),
      reporters,
      watch: false,
      passWithNoTests: true,
      includeTaskLocation: true,
      // It would be written next to the tests, and parallel runs would share it.
      fsModuleCache: false,
    },
    { cacheDir: join(project, ".mpt/cache") },
  )
  return { instance, [Symbol.asyncDispose]: () => instance.close() }
}
