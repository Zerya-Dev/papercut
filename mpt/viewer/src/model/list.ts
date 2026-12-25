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
  /** The server whose results the list shows. Without one it is the server under development. */
  engine: string | undefined
  /** Whether every server has a column. */
  compare: boolean
}

export const NO_FILTER: Filter = { text: "", kinds: new Set(), engine: undefined, compare: false }

export const engineOf = ({ engines }: Catalog, { engine }: Filter): string | undefined =>
  engine !== undefined && engines.includes(engine) ? engine : engines[0]

export function enginesShown(all: Catalog, filter: Filter): string[] {
  if (filter.compare) return all.engines.filter((engine) => all.tests.some((test) => latestRun(test, engine)))
  const engine = engineOf(all, filter)
  return engine === undefined ? [] : [engine]
}

/** By the last result and not by what runs now, so that a test does not jump around while it runs. */
export function kindOf(test: TestNode, engines: readonly string[]): Kind {
  const runs = engines.flatMap((engine) => latestRun(test, engine) ?? [])
  if (runs.some(({ outcome }) => BROKEN.includes(outcome))) return "failed"
  if (runs.some(({ before }) => before !== undefined)) return "changed"
  if (runs.some(({ outcome }) => outcome === "pass")) return "passed"
  if (runs.some(({ outcome }) => outcome !== "unsupported")) return "other"
  return runs.length > 0 ? "unsupported" : "not-run"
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
export function sections(all: Catalog, filter: Filter): Section[] {
  const engines = enginesShown(all, filter)
  const words = searchable(filter.text).split(/\s+/).filter(Boolean)
  const found = new Map<string, Section>()
  for (const test of all.tests) {
    const isNamed = words.every((word) => test.text.includes(word))
    if (!isNamed && !words.every((word) => test.text.includes(word) || test.blocks.includes(word))) continue
    const own = kindOf(test, engines)
    if (filter.kinds.size > 0 && !filter.kinds.has(own)) continue
    const kind = PLACES[own] ?? (isNamed ? "subject" : "in-scene")
    const id = kind === "subject" ? `subject ${test.subject}` : kind
    const section = found.get(id) ?? { id, kind, ...(kind === "subject" && { subject: test.subject }), tests: [] }
    found.set(id, section)
    section.tests.push(test)
  }
  const gone = filter.kinds.size > 0 ? [] : all.gone.filter(({ text }) => words.every((word) => text.includes(word)))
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

export function countKinds(all: Catalog, filter: Filter): Map<Kind, number> {
  const engines = enginesShown(all, filter)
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
