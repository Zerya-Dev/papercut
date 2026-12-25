import { readdir, readFile, stat } from "node:fs/promises"
import { join } from "node:path"
import type { RunFile } from "../../src/protocol.ts"
import { slug } from "../../src/files.ts"
import { contrast } from "@mpt/viewer/block"
import { BrokenRunFile, NotARunFile, parseRunFile } from "@mpt/viewer/run-file"
import { shortName } from "./names.ts"
import { BROKEN, letterOf, type Result, type Results, type Server, type Test, type TestDetail, type TestFile } from "./results.ts"

export interface Run {
  server: string
  date: string
  run: RunFile
}

export interface ListedTest {
  file: string
  name: string
  line?: number
}

export interface Collected {
  runs: Run[]
  /** Files that look like runs but cannot be read. */
  broken: string[]
}

/** Reads all run files below some folders. The newest run of a test on a server counts. */
export async function readRuns(folders: readonly string[]): Promise<Collected> {
  const newest = new Map<string, Run>()
  const broken: string[] = []
  for (const folder of folders) {
    const names = (await readdir(folder, { recursive: true })).filter((name) => name.endsWith(".json"))
    await Promise.all(names.map(async (name) => {
      const path = join(folder, name)
      try {
        const run = parseRunFile(await readFile(path, "utf8"))
        if (run.outcome === "explored") return
        const server = run.engineName ?? run.engine.engine
        const date = run.date ?? (await stat(path)).mtime.toISOString()
        const key = JSON.stringify([run.test.file, run.test.name, server])
        if ((newest.get(key)?.date ?? "") < date) newest.set(key, { server, date, run })
      } catch (error) {
        if (error instanceof BrokenRunFile) broken.push(`${path}: ${error.message}`)
        else if (!(error instanceof NotARunFile)) throw error
      }
    }))
  }
  return { runs: [...newest.values()], broken: broken.sort() }
}

const REFERENCE = "vanilla"
/** The reference without its driver. It shows what can be found out through commands at all. */
const CONTROL = "vanilla-commands"
const OTHER = "Other"
const LONGEST_PROBLEM = 300

export interface Site {
  results: Results
  details: Map<string, TestDetail>
  /** Runs of tests that are not in the suite any more. */
  outdated: number
}

/**
 * Without a driver, a block that is placed in the tick in which the player turns can look either way: Mojang's own server
 * gave both results. So a difference there does not show which server is wrong.
 */
function turnsAndClicksAtOnce({ operations }: RunFile): boolean {
  const acts = operations.filter((operation) => operation.kind === "act")
  return acts.some((turn, index) => turn.action.kind === "move" && turn.action.yaw !== undefined
    && acts.slice(index + 1).some(({ action, player, tick }) => action.kind === "use" && player === turn.player && tick === turn.tick))
}

/** On a server without a driver a verdict counts only where the reference passes in the same way. */
function trusted(runs: readonly Run[]): Run[] {
  const control = runs.find(({ server }) => server === CONTROL)?.run.outcome
  return runs.map((entry) => {
    const { outcome, engine } = entry.run
    const failed = BROKEN.has(outcome as Result)
    if (engine.capabilities.includes("exact-step") || (outcome !== "pass" && !failed)) return entry
    const unclear = failed && turnsAndClicksAtOnce(entry.run)
    if (control === "pass" && !unclear) return entry
    const reason = unclear
      ? "Not counted without the MPT driver: the player turns and clicks in the same tick, and the direction then varies from run to run, on vanilla too."
      : control === undefined
      ? `Not verified without the MPT driver: there is no ${CONTROL} run of this test to compare with.`
      : "Needs the MPT driver: vanilla itself, driven through commands, does not reproduce the recorded result."
    return { ...entry, run: { ...entry.run, outcome: "unsupported", reason } }
  })
}

/** `listed` is the suite. Without it, the tests are those that have a run. */
export function arrange(runs: readonly Run[], categories: Record<string, string[]>, listed?: readonly ListedTest[]): Site {
  const keyOf = (file: string, name: string) => JSON.stringify([file, name])
  const byTest = Map.groupBy(runs, ({ run }) => keyOf(run.test.file, run.test.name))
  const suite: ListedTest[] = [...(listed ?? [...byTest.values()].map(([first]) => first!.run.test).sort((a, b) => a.name.localeCompare(b.name)))]
  const known = new Set(suite.map(({ file, name }) => keyOf(file, name)))
  const current = runs.filter(({ run }) => known.has(keyOf(run.test.file, run.test.name)))
  const servers = serversOf(current)

  const order = Object.entries(categories).flatMap(([category, files]) => files.map((file) => ({ category, file })))
  const placeOf = (path: string) => {
    const index = order.findIndex(({ file }) => file === shortName(path))
    return index < 0 ? order.length : index
  }

  const details = new Map<string, TestDetail>()
  const files = [...Map.groupBy(suite, ({ file }) => file)]
    .sort(([a], [b]) => placeOf(a) - placeOf(b) || a.localeCompare(b))
    .map(([path, tests]): TestFile => ({
      path,
      category: order[placeOf(path)]?.category ?? OTHER,
      tests: tests.map(({ name, line }): Test => {
        const inside = trusted(byTest.get(keyOf(path, name)) ?? [])
        const id = freeId(`${slug(shortName(path))}/${slug(name)}`.toLowerCase(), details)
        for (const { run } of inside) run.reason &&= run.reason.replace(`${run.outcome}: `, "")
        details.set(id, { file: path, name, ...(line !== undefined && { line }), runs: servers.flatMap((server) => inside.find((run) => run.server === server.name) ?? []) })
        const problems = Object.fromEntries(inside.flatMap(({ server, run }) => BROKEN.has(run.outcome as Result) ? [[server, problemOf(run)]] : []))
        return {
          id,
          name,
          results: servers.map((server) => letterOf((inside.find((run) => run.server === server.name)?.run.outcome ?? "not-run") as Result)).join(""),
          ...(Object.keys(problems).length > 0 && { problems }),
        }
      }),
    }))
  return {
    results: { format: 1, made: new Date().toISOString(), reference: REFERENCE, servers, files },
    details,
    outdated: runs.length - current.length,
  }
}

/** One line about what went wrong, without the parts of a block that are right. */
function problemOf({ reason = "", comparison }: RunFile): string {
  const first = comparison?.first
  if (!first) return reason.slice(0, LONGEST_PROBLEM)
  const text = (value: unknown) => (typeof value === "string" ? value : value === undefined ? "nothing" : JSON.stringify(value))
  const { expected, actual } = contrast(text(first.expected), text(first.actual))
  return `tick ${first.tick}, ${first.where}: expected ${expected}, got ${actual}`.slice(0, LONGEST_PROBLEM)
}

/** Adds what an earlier set of runs said about the same tests and servers. */
export function addBefore(results: Results, runs: readonly Run[]) {
  const earlier = arrange(runs, {}, results.files.flatMap(({ path, tests }) => tests.map(({ name }) => ({ file: path, name })))).results
  const places = results.servers.map(({ name }) => earlier.servers.findIndex((server) => server.name === name))
  results.before = places.map((place) => {
    const { versions, dates } = earlier.servers[place] ?? {}
    return versions && dates ? { versions, dates } : null
  })
  const letters = new Map(earlier.files.flatMap(({ path, tests }) => tests.map((test) => [JSON.stringify([path, test.name]), test.results] as const)))
  for (const { path, tests } of results.files) {
    for (const test of tests) {
      const old = letters.get(JSON.stringify([path, test.name])) ?? ""
      test.before = places.map((place) => old[place] ?? "-").join("")
    }
  }
}

function freeId(wanted: string, taken: ReadonlyMap<string, unknown>): string {
  let id = wanted
  for (let number = 2; taken.has(id); number++) id = `${wanted}-${number}`
  return id
}

/** The reference comes first, then servers with a driver, then those that are tested through commands. */
function serversOf(runs: readonly Run[]): Server[] {
  const servers = [...Map.groupBy(runs, ({ server }) => server)].map(([name, inside]): Server => {
    const values = (value: (run: RunFile) => string) => [...new Set(inside.map(({ run }) => value(run)))].filter((text) => text !== "unknown").sort()
    const abilities = new Set(inside.flatMap(({ run }) => run.engine.capabilities ?? []))
    const dates = inside.map(({ date }) => date).sort()
    return {
      name,
      versions: values((run) => run.engine.engineVersion),
      minecraft: values((run) => run.engine.minecraft),
      ...(abilities.has("exact-step") ? { driver: true } : abilities.has("command-step") ? { driver: false } : {}),
      dates: [dates[0]!, dates.at(-1)!],
    }
  })
  const rank = ({ name, driver }: Server) => (name === REFERENCE ? 0 : driver ? 1 : name.startsWith(REFERENCE) ? 2 : 3)
  return servers.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name))
}
