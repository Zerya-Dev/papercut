import { basename } from "node:path"
import { setTimeout as sleep } from "node:timers/promises"
import { isDeepStrictEqual } from "node:util"
import type { Difference, Hello, Outcome, RunFile, RunStep, Source } from "./protocol.ts"
import { type Engine, findEngine } from "./engines.ts"
import { expectedPath, readDrafts, readExpected, saveDraft, toExpected, writeDrafts, writeExpected } from "./expected.ts"
import { Failure, messageOf } from "./failure.ts"
import { runFilePath, writeWhole } from "./files.ts"
import { describeDifference, firstDifference, judge, showsNothing } from "./judge.ts"
import { requireTrust } from "./outside/trust.ts"
import { resultOf } from "./result.ts"
import { type Body, Cancelled, DEFAULT_PLAYERS, emptyRunFile, type Listener, type Options, type Pause, run, type Trial } from "./run.ts"
import { Sessions } from "./sessions.ts"

const SHOWN_RESULTS = 3

export type Mode = "test" | "record" | "draft" | "explore"

export interface Settings {
  mode: Mode
  engines: string[]
  /** How often one test runs: fresh processes for `record`, one warm server otherwise. */
  runs: number
  /** The folder that gets `.mpt`. */
  project: string
}

export interface Report {
  outcome: Outcome
  engine: string
  reason?: string
  difference?: Difference
  /** It was compared with a draft and not with a confirmed result. */
  draft?: true
  runFile: string
  /** See `RunFile`. */
  notes?: string[]
  /** What the server and the player printed, kept only when something broke. */
  log?: string
}

export interface Finished {
  file: RunFile
  log?: string
}

export interface TestCase {
  test: RunFile["test"]
  options: Options
  body: Body
}

/** Vitest may load this module again for the next test file, while the server should stay warm. */
export interface SharedByTests {
  mptSessions?: Sessions
  mptPlaying?: Promise<unknown>
}

const shared = globalThis as SharedByTests
const warm = (shared.mptSessions ??= new Sessions())

/** Resolves when no test uses the servers any more, also not one that was stopped. */
const idle = (): Promise<unknown> => Promise.resolve(shared.mptPlaying)

/** `work` is a test together with everything that it still has to send. */
export function occupy(work: Promise<unknown>): void {
  shared.mptPlaying = work.catch(() => {})
}

export async function execute(
  testCase: TestCase,
  engineName: string,
  settings: Settings,
  onStep?: Listener,
  signal?: AbortSignal,
): Promise<Report> {
  // Vitest does not wait for a test that it cancels, but the next one needs the same server.
  const playing = idle()
    .then(() => runWarm(testCase, findEngine(engineName), settings, onStep, signal))
    .catch((error: unknown) => failed(testCase, engineName, error))
  occupy(playing)
  const finished = await playing
  if (signal?.aborted) throw new Cancelled("the test was stopped")
  return save(finished, engineName, settings)
}

/**
 * Records tests together: every run starts fresh processes and plays all of them, each time in another order, so a
 * result that depends on the tests before it shows up as a difference.
 */
export async function record(testCases: TestCase[], engineName: string, settings: Settings): Promise<Map<string, Report>> {
  const reports = new Map<string, Report>()
  const finish = (testCase: TestCase, finished: Finished) => {
    if (!reports.has(testCase.test.name)) reports.set(testCase.test.name, save(finished, engineName, settings))
  }
  const firstRuns = new Map<TestCase, RunFile>()
  const engine = findEngine(engineName)
  const progress = progressOf(testCases[0], engineName)
  for (let index = 0; index < settings.runs; index++) {
    const open = testCases.filter(({ test }) => !reports.has(test.name))
    const start = Math.floor((index * open.length) / settings.runs)
    const sessions = new Sessions()
    for (const [done, testCase] of [...open.slice(start), ...open.slice(0, start)].entries()) {
      progress(`run ${index + 1} of ${settings.runs}, ${done} of ${open.length} tests done`, done === 0)
      try {
        if (!engine.reference) throw new Failure("error", `${engine.name} is not a reference, so nothing is recorded from it`)
        const session = await sessions.get(engine, testCase.options.players ?? DEFAULT_PLAYERS, testCase.options.room, testCase.options.compression)
        const problem = compareWithFirst(testCase, await run(session, testCase.test, testCase.options, testCase.body, delays(index)))
        if (problem) finish(testCase, { file: problem, ...(session.broken && session.log && { log: session.log }) })
      } catch (error) {
        finish(testCase, failed(testCase, engineName, error))
      }
    }
    await sessions.close()
  }
  for (const testCase of testCases) if (!reports.has(testCase.test.name)) finish(testCase, saveExpected(testCase, firstRuns.get(testCase)))
  return reports

  function compareWithFirst(testCase: TestCase, { file, stopped }: Trial): RunFile | undefined {
    if (stopped) {
      const outcome = stopped instanceof Failure ? stopped.outcome : "error"
      return Object.assign(file, { outcome, reason: `not recorded: ${messageOf(stopped)}` })
    }
    const first = firstRuns.get(testCase)
    if (!first) {
      firstRuns.set(testCase, file)
      return undefined
    }
    const difference = firstDifference(counted(first), counted(file))
    if (!difference) {
      // Every recording of a repeated test adds to the values that others are compared with.
      if (first.repeat !== undefined) {
        first.checks = first.checks.map((check, index) => ({ ...check, value: [check.value, file.checks[index]!.value].flat() }))
      }
      return undefined
    }
    return Object.assign(file, { outcome: "flaky", reason: `not recorded, two runs differ: ${describeDifference(difference)}` })
  }
}

/** What a recorded result keeps of a run. Block changes do not count beside checks, and some of them are random. */
const counted = (file: RunFile): RunFile => (file.checks.length ? { ...file, observed: {} } : file)

const PROGRESS_INTERVAL = 5_000

/** Fresh servers take a while, and silence looks like a hang. */
function progressOf(testCase: TestCase | undefined, engine: string): (text: string, always: boolean) => void {
  const file = testCase && basename(testCase.test.file)
  let last = 0
  return (text, always) => {
    if (!always && Date.now() - last < PROGRESS_INTERVAL) return
    last = Date.now()
    console.error(`${file} on ${engine}: ${text}`)
  }
}

const NOTHING = "no block changed and no check shows that one did, so a server that does nothing would pass"

function saveExpected({ test }: TestCase, file: RunFile | undefined): Finished {
  if (!file) throw new Failure("error", "recording needs at least one run")
  if (showsNothing(file)) {
    return { file: Object.assign(file, { outcome: "error", reason: `not recorded: ${NOTHING}` }) }
  }
  const path = expectedPath(test.file)
  const recorded = toExpected(file.engine, resultOf(file))
  writeExpected(path, readExpected(path).set(test.name, recorded))
  const drafts = readDrafts(test.file)
  const draft = drafts.get(test.name)
  if (draft) {
    if (!isDeepStrictEqual(draft, recorded)) console.error(`"${test.name}": the draft was different, the recorded result counts`)
    drafts.delete(test.name)
    writeDrafts(test.file, drafts)
  }
  return { file: Object.assign(file, { outcome: "recorded" }) }
}

function failed({ test }: TestCase, engine: string, error: unknown): Finished {
  const outcome = error instanceof Failure ? error.outcome : "error"
  const file = Object.assign(emptyRunFile(test, unknownEngine(engine)), { outcome, reason: messageOf(error) })
  return { file, ...(error instanceof Error && "log" in error && { log: String(error.log) }) }
}

async function runWarm(
  testCase: TestCase,
  engine: Engine,
  { mode, runs, project }: Settings,
  onStep?: Listener,
  signal?: AbortSignal,
): Promise<Finished> {
  if (engine.withoutDriver && mode === "test") requireTrust(testCase.test, engine.name)
  const finished: Finished[] = []
  for (let index = 0; index < runs; index++) {
    if (signal?.aborted) throw new Cancelled("the test was stopped")
    const session = await warm.get(engine, testCase.options.players ?? DEFAULT_PLAYERS, testCase.options.room, testCase.options.compression)
    const listener = onStep && listenerFor(testCase, session.hello, mode, project, onStep)
    const trial = await run(session, testCase.test, testCase.options, testCase.body, undefined, listener, signal)
    const file = finish(trial, testCase.test, engine, mode)
    finished.push({ file, ...(session.broken && session.log && { log: session.log }) })
  }
  return finished.length === 1 ? finished[0]! : together(finished)
}

/** Adds what a run does not know, the expected result, and writes files like a run file does. */
function listenerFor({ test, options }: TestCase, engine: Hello, mode: Mode, project: string, onStep: Listener): Listener {
  const expected = mode === "test" ? expectedFor(test)?.expected : undefined
  const checks = expected?.checks.length ? expected.checks : undefined
  const players = [...(options.players ?? DEFAULT_PLAYERS)]
  onStep({ kind: "begin", engine, players, ...(expected && { expected: expected.changes }), ...(checks && { expectedChecks: checks }) })
  return (step: RunStep) => {
    if (step.kind === "operation") onStep({ ...step, operation: outside(step.operation, project) })
    else if (step.kind === "check") {
      const { name, value } = step.check
      const equal = checks && { equal: isDeepStrictEqual(checks[step.index], { name, value }) }
      onStep({ ...step, check: outside(step.check, project), ...equal })
    } else onStep(step)
  }
}

/** What a test is compared with, a draft before a confirmed result. */
function expectedFor(test: TestCase["test"]) {
  const draft = readDrafts(test.file).get(test.name)
  const expected = draft ?? readExpected(expectedPath(test.file)).get(test.name)
  return expected && { expected, isDraft: draft !== undefined }
}

function finish(trial: Trial, test: TestCase["test"], engine: Engine, mode: Mode): RunFile {
  if (mode === "test") {
    const known = expectedFor(test)
    return judge(trial, known?.expected, howToRecord(test), known?.isDraft)
  }
  const file = explored(trial)
  if (mode !== "draft" || file.outcome !== "explored") return file
  const problem = !engine.reference ? `${engine.name} is not a reference` : showsNothing(file) ? NOTHING : undefined
  if (problem) return Object.assign(file, { outcome: "error", reason: `no draft: ${problem}` })
  saveDraft(test.file, test.name, file)
  return Object.assign(file, { outcome: "unconfirmed", reason: `a draft from one run, ${howToRecord(test)}` })
}

/** The same result every time, or `flaky`. Failing in two ways is not one failure. */
function together(runs: Finished[]): Finished {
  const results: { first: Finished; count: number }[] = []
  for (const finished of runs) {
    const same = results.find(({ first }) => isSameResult(first.file, finished.file))
    if (same) same.count++
    else results.push({ first: finished, count: 1 })
  }
  const wrong = results.filter(({ first }) => first.file.outcome !== "pass" && first.file.outcome !== "explored")
  const worst = wrong[0]?.first ?? runs[0]!
  if (results.length > 1) {
    const outcomes = Map.groupBy(runs, ({ file }) => file.outcome)
    const counts = [...outcomes].map(([outcome, { length }]) => `${length} ${outcome}`).join(", ")
    const shown = wrong.slice(0, SHOWN_RESULTS).map(({ first, count }) => `${count === 1 ? "once" : `${count} times`} ${first.file.outcome}: ${first.file.reason}`)
    Object.assign(worst.file, { outcome: "flaky", reason: [`${counts} in ${runs.length} runs`, ...shown].join("\n  ") })
  }
  return worst
}

function isSameResult(a: RunFile, b: RunFile): boolean {
  if (a.outcome !== b.outcome) return false
  if (a.outcome === "pass") return true
  // With checks, the blocks may change from run to run.
  return a.comparison?.expectedChecks ? a.reason === b.reason : !firstDifference(a, b)
}

function explored({ file, stopped }: Trial): RunFile {
  if (!stopped) return file
  return Object.assign(file, { outcome: stopped instanceof Failure ? stopped.outcome : "error", reason: messageOf(stopped) })
}

/** Every recording spreads its operations differently over real time, which must not matter. */
export function delays(run: number): Pause {
  let operation = 0
  return () => {
    const milliseconds = run === 0 ? 0 : ((operation++ * 7 + run * 3) % 5) * run * 5
    return milliseconds ? sleep(milliseconds) : undefined
  }
}

const howToRecord = (test: RunFile["test"]): string => `record it with: mpt record ${basename(test.file)} -t "${test.name}"`

const unknownEngine = (name: string): Hello => ({
  protocol: 0,
  engine: name,
  engineVersion: "unknown",
  minecraft: "unknown",
  capabilities: [],
  extensions: [],
})

/** A run file may leave this machine, so it does not name the folder it came from. */
const inProject = (text: string, project: string): string => text.replaceAll(`${project}/`, "")

const outside = <T extends { source?: Source }>(entry: T, project: string): T =>
  entry.source ? { ...entry, source: { ...entry.source, file: inProject(entry.source.file, project) } } : entry

export function save({ file, log }: Finished, engine: string, { project }: Pick<Settings, "project">): Report {
  const path = runFilePath(project, file.test, engine)
  const [operations, checks] = [file.operations.map((entry) => outside(entry, project)), file.checks.map((entry) => outside(entry, project))]
  const test = { ...file.test, file: inProject(file.test.file, project) }
  const reason = file.reason && inProject(file.reason, project)
  writeWhole(path, `${JSON.stringify({ ...file, ...(reason && { reason }), operations, checks, engineName: engine, date: new Date().toISOString(), test } satisfies RunFile)}\n`)
  const report: Report = { outcome: file.outcome, engine, runFile: path }
  if (reason) report.reason = reason
  if (file.notes) report.notes = file.notes
  if (file.comparison?.first) report.difference = file.comparison.first
  if (file.comparison?.draft) report.draft = true
  if (log) writeWhole((report.log = path.replace(/json$/, "log")), `${log}\n`)
  return report
}
