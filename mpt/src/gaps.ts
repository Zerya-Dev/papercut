import { existsSync, readFileSync } from "node:fs"
import { basename, join, relative } from "node:path"
import { loadEngines } from "./engines.ts"
import { DEFAULT_TESTS } from "./paths.ts"
import type { Outcome } from "./protocol.ts"
import type { Finished } from "./reporter.ts"

const SUPPORTED: Outcome[] = ["pass", "fail", "flaky"]

/** The tests that an engine is known not to support, one `file > test` in each line. The list may only get shorter. */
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
    return report.outcome === "unsupported" && (this.#lists.get(report.engine)?.tests.includes(this.#key(file, name, report.engine)) ?? false)
  }

  problems(finished: readonly Finished[]): string[] {
    return [...this.#lists].flatMap(([engine, { path, tests }]) => {
      const ran = new Map(finished.filter(({ report }) => report.engine === engine).map((test) => [this.#key(test.file, test.name, engine), test.report.outcome]))
      return tests.flatMap((test) => {
        const outcome = ran.get(test)
        if (!outcome && this.#isWhole && this.#belongsHere(test)) return [`remove "${test}" from ${basename(path)}: there is no such test`]
        return outcome && SUPPORTED.includes(outcome) ? [`remove "${test}" from ${basename(path)}: the test is supported now (${outcome})`] : []
      })
    })
  }

  /** Another folder with a few scenes, given with `--dir`, says nothing about the rest of the list. */
  #belongsHere(test: string): boolean {
    return this.#folder === DEFAULT_TESTS || existsSync(join(this.#folder, test.split(" > ")[0]!))
  }

  #key(file: string, name: string, engine: string): string {
    const suffix = ` [${engine}]`
    return `${relative(this.#folder, file)} > ${name.endsWith(suffix) ? name.slice(0, -suffix.length) : name}`
  }
}
