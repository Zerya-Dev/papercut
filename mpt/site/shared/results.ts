import type { Outcome, RunFile } from "../../src/protocol.ts"

export type Result = Exclude<Outcome, "explored"> | "not-run"

/** One letter for each server, in the order of `servers`, keeps the list of thousands of tests small. */
export const LETTERS: Record<string, Result> = {
  p: "pass",
  f: "fail",
  u: "unsupported",
  s: "setup-failed",
  e: "error",
  k: "flaky",
  r: "recorded",
  o: "unconfirmed",
  "-": "not-run",
}

export const letterOf = (result: Result): string => Object.keys(LETTERS).find((letter) => LETTERS[letter] === result)!

/** `data/results.json`: everything the table needs. */
export interface Results {
  format: 1
  made: string
  /** The results are made up. */
  sample?: true
  /** The server that all others are compared with. */
  reference: string
  servers: Server[]
  /** The same servers in an earlier set of results. Nothing for a server that was not in it. */
  before?: (Pick<Server, "versions" | "dates"> | null)[]
  /** Files of one category stand together, in the order of the page. */
  files: TestFile[]
}

export interface Server {
  name: string
  /** More than one when the results come from several builds. */
  versions: string[]
  minecraft: string[]
  /** Nothing when no run says so. */
  driver?: boolean
  /** The oldest and the newest result, in ISO 8601. */
  dates: [string, string]
}

export interface TestFile {
  path: string
  category: string
  tests: Test[]
}

export interface Test {
  id: string
  name: string
  /** One of LETTERS for each server. */
  results: string
  /** What went wrong, by the name of the server. */
  problems?: Record<string, string>
  /** The letters of the earlier results. */
  before?: string
}

/** `data/tests/<id>.json`: everything about one test. */
export interface TestDetail {
  file: string
  name: string
  line?: number
  /** Path of the source in `data`, when it is known. */
  source?: string
  runs: { server: string; date: string; run: RunFile }[]
}

export const BROKEN: ReadonlySet<Result> = new Set(["fail", "error", "setup-failed", "flaky"])

export function resultsOf({ results }: Pick<Test, "results">): Result[] {
  return [...results].map((letter) => LETTERS[letter] ?? "not-run")
}

/** All tests of a group in all states. Nothing is left out, so the parts always add up to the number of tests. */
export function countResults(tests: readonly Pick<Test, "results">[], server: number): Map<Result, number> {
  const counts = new Map<Result, number>()
  for (const { results } of tests) {
    const result = LETTERS[results[server] ?? "-"] ?? "not-run"
    counts.set(result, (counts.get(result) ?? 0) + 1)
  }
  return counts
}

export type Change = "broke" | "fixed"

/** Only between two results: a test that was not run before or is not run now has not changed. */
export function changeOf({ results, before }: Pick<Test, "results" | "before">, server: number): Change | undefined {
  const [was, is] = [before?.[server], results[server]].map((letter) => LETTERS[letter ?? "-"] ?? "not-run")
  if (was === "not-run" || is === "not-run" || was === "recorded" || is === "recorded" || (was === "pass") === (is === "pass")) return undefined
  return is === "pass" ? "fixed" : "broke"
}

// ---- Filters

export const SHOWS = ["all", "broke", "fixed", "broken-here", "disagree", "broken", "unsupported", "not-run"] as const
export type Show = (typeof SHOWS)[number]

export interface Filter {
  text: string
  show: Show
  /** Nothing means any server. */
  server: string | undefined
}

export function matcher(filter: Filter, { servers, reference }: Pick<Results, "servers" | "reference">): (test: Test, file: Pick<TestFile, "path" | "category">) => boolean {
  const words = filter.text.toLowerCase().split(/\s+/).filter(Boolean)
  const vanilla = servers.findIndex(({ name }) => name === reference)
  const chosen = servers.findIndex(({ name }) => name === filter.server)
  return (test, file) => {
    if (words.length > 0) {
      const text = `${file.category} ${file.path} ${test.name}`.toLowerCase()
      if (!words.every((word) => text.includes(word))) return false
    }
    if (filter.show === "all") return true
    const all = resultsOf(test)
    const here = chosen < 0 ? all : [all[chosen]!]
    switch (filter.show) {
      case "broke":
      case "fixed":
        return servers.some((_, index) => (chosen < 0 || index === chosen) && changeOf(test, index) === filter.show)
      case "broken-here":
        return (all[vanilla] === "pass" || all[vanilla] === "recorded") && here.some((result) => BROKEN.has(result))
      case "disagree":
        return all.includes("pass") && all.some((result) => BROKEN.has(result))
          && (chosen < 0 || here[0] === "pass" || BROKEN.has(here[0]!))
      case "broken":
        return here.some((result) => BROKEN.has(result))
      case "unsupported":
      case "not-run":
        return here.includes(filter.show)
    }
  }
}
