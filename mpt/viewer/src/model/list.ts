import type { Job } from "../../shared/job.ts"
import { type Catalog, latestRun, searchable, type State, stateOf, type TestNode } from "./catalog.ts"

/** What a person looks for in a list of results. */
export const KINDS = ["failed", "changed", "passed", "other", "not-run", "unsupported"] as const
export type Kind = (typeof KINDS)[number]

export const BROKEN: readonly State[] = ["fail", "error", "setup-failed", "flaky"]

export interface Filter {
  text: string
  /** Empty means all. */
  kinds: ReadonlySet<Kind>
  /** Only tests with this result on this server. */
  result?: { server: string; state: State } | undefined
}

export const NO_FILTER: Filter = { text: "", kinds: new Set() }

/** By the last result and not by what runs now, so that a test does not jump around while it runs. Without a problem, the first server decides. */
export function kindOf(test: TestNode, engines: readonly string[]): Kind {
  const runs = engines.flatMap((engine) => latestRun(test, engine) ?? [])
  if (runs.some(({ outcome }) => BROKEN.includes(outcome))) return "failed"
  if (runs.some(({ before }) => before !== undefined)) return "changed"
  const [first] = runs
  if (!first) return "not-run"
  return first.outcome === "pass" ? "passed" : first.outcome === "unsupported" ? "unsupported" : "other"
}

export interface Section {
  id: string
  kind: "failed" | "changed" | "subject" | "in-scene" | "unsupported" | "gone"
  /** Only a subject has one of its own. */
  subject?: string
  tests: TestNode[]
}

const PLACES: Partial<Record<Kind, Section["kind"]>> = { failed: "failed", changed: "changed", unsupported: "unsupported" }
const ORDER: Section["kind"][] = ["failed", "changed", "subject", "in-scene", "unsupported", "gone"]

/** What needs attention comes first, then the subjects, and what the server cannot run comes last. */
export function sections(all: Catalog, filter: Filter, engines: readonly string[]): Section[] {
  const words = searchable(filter.text).split(/\s+/).filter(Boolean)
  const found = new Map<string, Section>()
  for (const test of all.tests) {
    const isNamed = words.every((word) => test.text.includes(word))
    if (!isNamed && !words.every((word) => test.text.includes(word) || test.blocks.includes(word))) continue
    const own = kindOf(test, engines)
    if (filter.kinds.size > 0 && !filter.kinds.has(own)) continue
    if (filter.result && latestRun(test, filter.result.server)?.outcome !== filter.result.state) continue
    const kind = PLACES[own] ?? (isNamed ? "subject" : "in-scene")
    const id = kind === "subject" ? `subject ${test.subject}` : kind
    const section = found.get(id) ?? { id, kind, ...(kind === "subject" && { subject: test.subject }), tests: [] }
    found.set(id, section)
    section.tests.push(test)
  }
  const gone = filter.kinds.size > 0 || filter.result ? [] : all.gone.filter(({ text }) => words.every((word) => text.includes(word)))
  if (gone.length > 0) found.set("gone", { id: "gone", kind: "gone", tests: gone })
  // What broke just now is more interesting than what has failed for a long time.
  const isOld = (test: TestNode) => Number(!engines.some((engine) => latestRun(test, engine)?.before !== undefined))
  found.get("failed")?.tests.sort((a, b) => isOld(a) - isOld(b))
  return [...found.values()].sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || (a.subject ?? "").localeCompare(b.subject ?? ""))
}

/** Tests that differ only in the variant stand together, at the place of the first one. */
export function families(tests: readonly TestNode[]): TestNode[][] {
  return [...Map.groupBy(tests, ({ file, subject, statement, variant, key }) => JSON.stringify(variant === undefined ? [key] : [file, subject, statement])).values()]
}

export function countKinds(all: Catalog, engines: readonly string[]): Map<Kind, number> {
  const counts = new Map<Kind, number>()
  for (const test of all.tests) {
    const kind = kindOf(test, engines)
    counts.set(kind, (counts.get(kind) ?? 0) + 1)
  }
  return counts
}

export function countStates({ tests }: Catalog, engine: string, job: Job | null): Map<State, number> {
  const counts = new Map<State, number>()
  for (const test of tests) {
    const state = stateOf(test, engine, job)
    counts.set(state, (counts.get(state) ?? 0) + 1)
  }
  return counts
}
