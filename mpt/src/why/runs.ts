import { globSync, readdirSync, statSync } from "node:fs"
import { join, resolve } from "node:path"
import type { Outcome, RunFile } from "../protocol.ts"
import type { Engine } from "../engines.ts"
import { expectedPath } from "../expected.ts"
import { readRun } from "../files.ts"

export interface Kept {
  path: string
  file: RunFile
}

/** What other commands leave in the same place, without having judged a test. */
const NOT_JUDGED: Outcome[] = ["explored", "recorded"]

/** The latest run of every test on this engine that is not older than the server's code, the test or its result. */
export class LastRuns {
  readonly #project: string
  readonly #engine: Engine
  readonly #built: number

  constructor(project: string, engine: Engine) {
    this.#project = project
    this.#engine = engine
    this.#built = newest(engine.watch ? engine.watch.flatMap((glob) => globSync(glob, { cwd: engine.cwd })).map((path) => resolve(engine.cwd, path)) : programOf(engine))
  }

  read(): { fresh: Kept[]; outdated: Kept[] } {
    const runs = this.#paths().flatMap((path): Kept[] => {
      try {
        const file = readRun(path)
        return NOT_JUDGED.includes(file.outcome) || file.engineName !== this.#engine.name ? [] : [{ path, file }]
      } catch {
        return []
      }
    })
    const { fresh = [], outdated = [] } = Object.groupBy(runs, (run) => (this.#isFresh(run) ? "fresh" : "outdated"))
    return { fresh, outdated }
  }

  #paths(): string[] {
    const folder = join(this.#project, ".mpt/runs")
    try {
      return readdirSync(folder, { recursive: true, encoding: "utf8" })
        .filter((name) => name.endsWith(`.${this.#engine.name}.json`))
        .sort()
        .map((name) => join(folder, name))
    } catch {
      return []
    }
  }

  #isFresh({ file }: Kept): boolean {
    const test = join(this.#project, file.test.file)
    const written = newest([test])
    return written > 0 && Date.parse(file.date ?? "") > Math.max(this.#built, written, newest([expectedPath(test)]))
  }
}

const programOf = (engine: Engine): string[] => engine.server.filter((part) => part.includes("/")).slice(0, 1).map((path) => resolve(engine.cwd, path))

const newest = (paths: string[]): number => Math.max(0, ...paths.map((path) => statSync(path, { throwIfNoEntry: false })?.mtimeMs ?? 0))
