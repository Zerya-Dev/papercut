import { existsSync, readFileSync } from "node:fs"
import { basename, dirname, join, relative } from "node:path"
import { loadEngines } from "./engines.ts"
import { DEFAULT_TESTS } from "./paths.ts"
import type { Outcome } from "./protocol.ts"
import type { Finished } from "./reporter.ts"

const MPT = dirname(DEFAULT_TESTS)
const SUPPORTED: Outcome[] = ["pass", "fail", "flaky"]
const FAILS = "fails: "

/**
 * The tests that an engine is known not to support, one `file > test` in each line, and with `fails: ` in front those
 * that it is known to fail. The list may only get shorter.
 */
export class Gaps {
  readonly #lists = new Map<string, { path: string; tests: string[] }>()
  readonly #folder: string
  readonly #isWhole: boolean

  /** `isWhole` says that every test in `folder` runs, so that a name on a list without a test is a mistake too. */
  constructor(engines: readonly string[], folder: string, isWhole: boolean) {
    this.#folder = folder
    this.#isWhole = isWhole
    const known = loadEngines()
    for (const name of engines) {
      const path = known.get(name)?.unsupported
      if (!path || !existsSync(path)) continue
      const lines = readFileSync(path, "utf8").split("\n").map((line) => line.trim())
      this.#lists.set(name, { path, tests: lines.filter((line) => line && !line.startsWith("#")) })
    }
  }

  isKnown({ file, name, report }: Finished): boolean {
    const { outcome, engine } = report
    if (outcome !== "unsupported" && outcome !== "fail") return false
    const line = `${outcome === "fail" ? FAILS : ""}${this.#key(file, name, engine)}`
    return this.#lists.get(engine)?.tests.includes(line) ?? false
  }

  problems(finished: readonly Finished[]): string[] {
    return [...this.#lists].flatMap(([engine, { path, tests }]) => {
      const ran = new Map(finished.filter(({ report }) => report.engine === engine).map((test) => [this.#key(test.file, test.name, engine), test.report.outcome]))
      return tests.flatMap((line) => {
        const isFailure = line.startsWith(FAILS)
        const test = isFailure ? line.slice(FAILS.length) : line
        const outcome = ran.get(test)
        const remove = `remove "${line}" from ${basename(path)}`
        if (!outcome) return this.#isWhole && this.#belongsHere(test) ? [`${remove}: there is no such test`] : []
        if (!isFailure) return SUPPORTED.includes(outcome) ? [`${remove}: the test is supported now (${outcome})`] : []
        if (outcome === "pass") return [`${remove}: the test passes now (pass)`]
        return outcome === "unsupported" ? [`${remove}: the test does not fail now (unsupported)`] : []
      })
    })
  }

  /** A run of one folder says nothing about the tests of another. */
  #belongsHere(test: string): boolean {
    const file = test.split(" > ")[0]!
    if (this.#folder === DEFAULT_TESTS) return existsSync(join(DEFAULT_TESTS, file)) || !existsSync(join(MPT, file))
    return existsSync(join(this.#isBesideTests ? MPT : this.#folder, file))
  }

  /** The tests in `mpt/saving` are on the list as `saving/world.test.ts > ...`. */
  get #isBesideTests(): boolean {
    return dirname(this.#folder) === MPT && this.#folder !== DEFAULT_TESTS
  }

  #key(file: string, name: string, engine: string): string {
    const suffix = ` [${engine}]`
    return `${relative(this.#isBesideTests ? MPT : this.#folder, file)} > ${name.endsWith(suffix) ? name.slice(0, -suffix.length) : name}`
  }
}
