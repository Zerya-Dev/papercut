import type { Outcome } from "../../../src/protocol.ts"
import type { About, Commit, RunEntry, RunSummary, Tests } from "../../shared/api.ts"
import type { Job, JobTest } from "../../shared/job.ts"
import { RECORDED } from "../../shared/network.ts"
import type { TestRef } from "../../shared/runner.ts"
import { lastOf } from "./once.ts"
import { type TestName, readName } from "./name.ts"

export type Run = RunSummary & { id: string; modified: number; before?: Outcome }
export type Broken = Extract<RunEntry, { broken: string }>
export type State = JobTest["state"] | "not-run"

export interface TestNode extends TestRef, TestName {
  key: string
  /** False when only an old run file knows this test. */
  listed: boolean
  line?: number
  /** Newest first. */
  runs: Run[]
  /** What a search looks at, and what it looks at last. */
  text: string
  blocks: string
}

export interface Catalog {
  tests: TestNode[]
  /** Old results of tests that are not there any more, often because they or their file got another name. */
  gone: TestNode[]
  /** The servers that people compare, the one under development first. */
  engines: string[]
  broken: Broken[]
  find(test: TestRef): TestNode | undefined
}

export const keyOfTest = ({ file, name }: TestRef): string => JSON.stringify(["test", file, name])

const TEST_FILE = /\.test\.[cm]?tsx?$/
const folderOf = (file: string): string => file.slice(0, file.lastIndexOf("/") + 1)

/** Words in a search mean the same with a space, a line or an underscore between them. */
export const searchable = (text: string): string => text.toLowerCase().replaceAll(/[_-]/g, " ")

/** Every part of the page asks for it, so it is made only once for the same tests and runs. */
export const catalog = lastOf((tests: Tests | undefined, entries: readonly RunEntry[] | undefined): Catalog => {
  const known = new Map<string, { test: TestRef & { line?: number }; listed: boolean; runs: Run[] }>()
  for (const test of tests?.runner ? tests.tests : []) known.set(keyOfTest(test), { test, listed: true, runs: [] })
  const add = (run: Run) => {
    const key = keyOfTest(run)
    const node = known.get(key) ?? { test: { file: run.file, name: run.name }, listed: false, runs: [] }
    known.set(key, node)
    node.runs.push(run)
  }
  const all = (entries ?? []).filter((entry): entry is Run => !("broken" in entry))
  const [recordings, runs] = [all.filter(({ engine }) => engine.endsWith(RECORDED)), all.filter(({ engine }) => !engine.endsWith(RECORDED))]
  runs.forEach(add)
  // A recording of packets is not another result of the test, but some tests have no other.
  const lonely = recordings.filter((run) => !known.has(keyOfTest(run)))
  for (const run of lonely) add({ ...run, engine: run.engine.slice(0, -RECORDED.length) })

  const nodes = [...known].map(([key, { test, listed, runs }]): TestNode => {
    const name = readName(test)
    const blocks = [...new Set(runs.flatMap((run) => run.blocks))].join(" ")
    return { ...test, ...name, key, listed, runs, text: searchable(`${name.subject} ${test.name} ${test.file}`), blocks: searchable(blocks) }
  })
  const internal = new Set(tests?.runner ? tests.internal : [])
  const engines = [...new Set([...(tests?.runner ? tests.engines : []), ...nodes.flatMap(({ runs }) => runs.map(({ engine }) => engine)).sort()])]
  // A scene that a person played, or a test from another folder, was never in the list.
  const folders = new Set(nodes.filter(({ listed }) => listed).map(({ file }) => folderOf(file)))
  const isGone = ({ listed, file }: TestNode) => !listed && TEST_FILE.test(file) && folders.has(folderOf(file))
  const byKey = new Map(nodes.map((node) => [node.key, node]))
  return {
    tests: nodes.filter((node) => !isGone(node)),
    gone: nodes.filter(isGone),
    engines: engines.filter((engine) => !internal.has(engine)),
    broken: (entries ?? []).filter((entry): entry is Broken => "broken" in entry),
    find: (test) => byKey.get(keyOfTest(test)),
  }
})

export function latestRun(test: Pick<TestNode, "runs">, engine: string): Run | undefined {
  return test.runs.find((run) => run.engine === engine)
}

/** Whether the result that `stateOf` shows is from before this commit. */
export function isOld(test: TestNode, engine: string, job: Job | null, code: Commit | undefined): boolean {
  const run = latestRun(test, engine)
  return code !== undefined && run !== undefined && (run.date ?? run.modified) < code.made && stateOf(test, engine, job) === run.outcome
}

/** The code that the results in the folder come from. */
export const codeOf = ({ commit, runs }: About): Commit | undefined => runs ?? commit

const liveStates = lastOf((job: Job | null): Map<string, State> =>
  new Map(job?.status === "running" ? job.tests.map((test) => [keyOfTest(test), test.state]) : []))

/** What to show for a test on an engine: a run that is going on counts more than an old result. */
export function stateOf(test: TestNode, engine: string, job: Job | null): State {
  const live = job?.request.engine === engine ? liveStates(job).get(test.key) : undefined
  if (live === "queued" || live === "running") return live
  return latestRun(test, engine)?.outcome ?? "not-run"
}

/** Without one there is nothing to look at but the reason. */
export const hasResult = ({ outcome }: Pick<Run, "outcome">): boolean => outcome !== "unsupported"

/** The run to open for a test: of the wanted engine, or of the first one in `engines` that could run it. */
export function runToOpen({ runs }: Pick<TestNode, "runs">, engines: readonly string[], wanted?: string): Run | undefined {
  const order = wanted === undefined ? engines : [wanted, ...engines]
  const latest = order.flatMap((engine) => runs.find((run) => run.engine === engine) ?? [])
  return latest.find(hasResult) ?? latest[0] ?? runs[0]
}
