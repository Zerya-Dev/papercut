import { afterAll, type RunnerTestCase, TestRunner, test as vitestTest } from "vitest"
import { execute, occupy, record, type Report, type Settings, type TestCase } from "./execute.ts"
import { chosenEngines } from "./engines.ts"
import { expectedPath, readDrafts, readExpected, writeDrafts, writeExpected } from "./expected.ts"
import { projectOf, slug } from "./files.ts"
import type { Body, Options } from "./run.ts"
import { senderFor } from "./steps.ts"

declare module "vitest" {
  interface TaskMeta {
    mpt?: Report
  }
}

const GREEN = new Set(["pass", "recorded", "explored"])

const settings: Settings = {
  mode: (process.env.MPT_MODE as Settings["mode"] | undefined) ?? "test",
  engines: chosenEngines(),
  runs: Number(process.env.MPT_RUNS ?? 1),
  project: process.env.MPT_PROJECT ?? projectOf(process.cwd()),
}

const isConfirming = process.env.MPT_CONFIRM === "1"

/** What one test file has registered. Watching collects a file again, which gives a new one. */
interface Collected {
  /** By slug, because two names with the same one would share a run file. */
  cases: Map<string, TestCase>
  recording?: Promise<Map<string, Report>>
}

const files = new WeakMap<object, Collected>()

/** Describes a scene and what players do in it. The expected result comes from vanilla, see `mpt record`. */
export function test<const Name extends string = "Tester">(name: string, body: Body<Name>): void
export function test<const Name extends string = "Tester">(name: string, options: Options<Name>, body: Body<Name>): void
export function test(name: string, second: Options | Body, third?: Body): void {
  if ("mptBenches" in globalThis) return
  const [options, body] = typeof second === "function" ? [{}, second] : [second, third!]
  const collected = collect(name, options, body)
  const testCase = collected.cases.get(slug(name))!
  for (const engine of settings.engines) {
    const title = settings.engines.length > 1 ? `${name} [${engine}]` : name
    // The runner has its own timeout, because one from Vitest could not say what the test was waiting for.
    vitestTest(title, { timeout: 0, retry: 0, skip: isConfirming && !readDrafts(testCase.test.file).has(name) }, async ({ task, signal }) => {
      const steps = senderFor(task, engine)
      const playing = settings.mode === "record" ? recorded(collected, task, engine) : execute(testCase, engine, settings, steps?.send, signal)
      const work = playing.finally(() => steps?.sent())
      if (settings.mode !== "record") occupy(work)
      const report = await work
      task.meta.mpt = report
      if (GREEN.has(report.outcome)) return
      const error = new Error(`${report.outcome}: ${report.reason}\nrun file: ${report.runFile}`)
      error.stack = error.message
      throw error
    })
  }
}

function collect(name: string, options: Options, body: Body): Collected {
  const { file } = TestRunner.getCurrentSuite()
  if (!file) throw new Error("test() belongs at the top level of a test file")
  if (name.trim() !== name || /[\r\n]/.test(name) || !slug(name)) throw new Error(`not a usable test name: ${JSON.stringify(name)}`)
  let collected = files.get(file)
  if (!collected) {
    files.set(file, (collected = { cases: new Map() }))
    const { cases } = collected
    if (settings.mode === "record" && !process.env.MPT_FILTERED && !isConfirming) afterAll(() => forgetRemoved(file.filepath, cases))
  }
  const twin = collected.cases.get(slug(name))
  if (twin) throw new Error(`"${name}" and "${twin.test.name}" would share one run file, rename one of them`)
  collected.cases.set(slug(name), { test: { file: file.filepath, name }, options, body })
  return collected
}

/** The first test of a file records all that are selected, the others only report. */
async function recorded(collected: Collected, task: RunnerTestCase, engine: string): Promise<Report> {
  collected.recording ??= record(
    task.file.tasks.filter(({ mode }) => mode === "run").flatMap(({ name }) => collected.cases.get(slug(name)) ?? []),
    engine,
    settings,
  )
  return (await collected.recording).get(task.name)!
}

function forgetRemoved(file: string, cases: Collected["cases"]): void {
  const path = expectedPath(file)
  const expected = readExpected(path)
  const current = new Set([...cases.values()].map(({ test }) => test.name))
  const kept = new Map([...expected].filter(([name]) => current.has(name)))
  if (kept.size < expected.size) writeExpected(path, kept)
  const drafts = readDrafts(file)
  const wanted = new Map([...drafts].filter(([name]) => current.has(name)))
  if (wanted.size < drafts.size) writeDrafts(file, wanted)
}
