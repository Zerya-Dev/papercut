import { existsSync, readdirSync } from "node:fs"
import { mkdir, rename, rm, writeFile } from "node:fs/promises"
import { basename, dirname, join, resolve } from "node:path"
import { build } from "vite"
import categories from "./categories.json" with { type: "json" }
import { addBefore, arrange, type ListedTest, readRuns } from "./shared/collect.ts"
import type { Results, TestDetail } from "./shared/results.ts"

export interface SiteOptions {
  /** The folder to write. It must be new, empty, or an earlier site. */
  out: string
  /** Folders with run files. */
  runs: string[]
  /** Folders with the run files of an earlier set, to show what broke and what got fixed since. */
  before?: string[]
  /** The suite. Tests without a run are shown as not run, and runs of tests that are gone are left out. */
  tests?: { list(): Promise<{ tests: ListedTest[] }>; source(file: string): Promise<string> }
  /** Says on every page that the results are made up. */
  sample?: boolean
}

export interface BuiltSite {
  out: string
  tests: number
  servers: string[]
  outdated: number
  broken: string[]
}

const MARKER = "data/results.json"
const PARTS = ["assets", "data", "index.html"]

/** Writes the public comparison as static files. All links are relative, so any web server and any folder will do. */
export async function buildSite(options: SiteOptions): Promise<BuiltSite> {
  const out = resolve(options.out)
  if (existsSync(out) && readdirSync(out).length > 0 && !existsSync(join(out, MARKER))) {
    throw new Error(`${out} has other files in it, choose a new or empty folder`)
  }
  const { runs, broken } = await readRuns(options.runs)
  if (runs.length === 0) throw new Error(`no results in ${options.runs.join(", ")}, run tests first`)
  const { results, details, outdated } = arrange(runs, categories, (await options.tests?.list())?.tests)
  if (options.before?.length) {
    const earlier = await readRuns(options.before)
    if (earlier.runs.length === 0) throw new Error(`no results in ${options.before.join(", ")}`)
    broken.push(...earlier.broken)
    addBefore(results, earlier.runs)
  }
  if (options.sample) results.sample = true

  // Next to the target, so that a build that fails leaves the old site as it was.
  const fresh = `${out}.${process.pid}.partial`
  try {
    await write(fresh, results, details, options.tests)
    await mkdir(out, { recursive: true })
    for (const part of PARTS) {
      await rm(join(out, part), { recursive: true, force: true })
      await rename(join(fresh, part), join(out, part))
    }
  } finally {
    await rm(fresh, { recursive: true, force: true })
  }
  return { out, tests: details.size, servers: results.servers.map(({ name }) => name), outdated, broken }
}

async function write(folder: string, results: Results, details: Map<string, TestDetail>, tests: SiteOptions["tests"]) {
  await build({
    root: import.meta.dirname,
    configFile: false,
    logLevel: "warn",
    base: "./",
    build: { outDir: folder, emptyOutDir: true, target: "es2024", assetsInlineLimit: 0, chunkSizeWarningLimit: 1000 },
  })

  const save = async (path: string, content: string) => {
    await mkdir(dirname(join(folder, "data", path)), { recursive: true })
    await writeFile(join(folder, "data", path), content)
  }
  if (tests) {
    for (const { path } of results.files) {
      const name = `source/${basename(path)}.txt`
      await save(name, await tests.source(path))
      for (const detail of details.values()) if (detail.file === path) detail.source = name
    }
  }
  for (const [id, detail] of details) await save(`tests/${id}.json`, JSON.stringify(detail))
  await save("results.json", JSON.stringify(results))
}
