import { mkdir, readdir, readFile, rename, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import { setTimeout as wait } from "node:timers/promises"
import type { RunFile, RunStep } from "../../src/protocol.ts"
import type { Need, RunProgress, RunRequest, TestInfo, TestRunner } from "../shared/runner.ts"
import { fixtureRun, runId } from "./runs.ts"

const SOURCES = join(import.meta.dirname, "source")

const NEEDS: Record<string, Need> = {
  papercut: { state: "ready", text: "Ready. It is built again if its code changed." },
  vanilla: { state: "ready", text: "Ready." },
  "demo-engine": { state: "prepares", text: "First it downloads the server, 12 MB and builds its driver." },
  "broken-engine": { state: "prepares", text: "First it builds the server." },
}

/** Behaves like the real runner from the outside: it takes its time, writes run files and reports what it does. */
export function fakeRunner(runs: string, pace = 400): TestRunner {
  const source = (file: string) => readFile(join(SOURCES, `${file}.txt`), "utf8")

  async function tests(): Promise<TestInfo[]> {
    const files = (await readdir(SOURCES)).map((name) => name.replace(/\.txt$/, "")).sort()
    const found = await Promise.all(files.map(async (file) => testsIn(file, await source(file))))
    return found.flat()
  }

  async function* run(request: RunRequest, signal: AbortSignal): AsyncGenerator<RunProgress> {
    const chosen = (await tests())
      .filter((test) => (!request.file || test.file === request.file) && (!request.name || test.name === request.name))
      .map(({ file, name }) => ({ file, name }))
    yield { kind: "queued", tests: chosen }
    yield { kind: "phase", name: `Building ${request.engine}` }
    yield { kind: "log", text: "compiling 3 files\n" }
    await wait(pace, undefined, { signal })
    if (request.engine === "broken-engine") {
      yield { kind: "log", text: "error: line 7: a word is missing\n" }
      throw new Error("Building broken-engine failed, so no test ran. The output says why.")
    }
    yield { kind: "phase", name: `Starting ${request.engine}` }
    await wait(pace, undefined, { signal })
    yield { kind: "phase", name: "Running the tests" }
    for (const test of chosen) {
      yield { kind: "started", test }
      await wait(pace, undefined, { signal })
      const result = fixtureRun(request.engine, test)
      if (request.steps) for (const step of stepsIn(result)) {
        yield { kind: "step", test, engine: request.engine, step }
        if (step.kind === "tick") await wait(pace / 8, undefined, { signal })
      }
      await save(runs, result)
      yield { kind: "finished", test, outcome: result.outcome, ...(result.reason && { reason: result.reason }) }
    }
  }

  return { list: async () => ({ engines: ["papercut", "vanilla", "demo-engine", "broken-engine"], needs: NEEDS, tests: await tests() }), source, run }
}

/** What the real runner would have told while this run was made. */
export function* stepsIn({ engine, comparison, observed, probes, operations, scene, checks, lastTick }: RunFile): Generator<RunStep> {
  const players = Object.keys(observed)
  yield { kind: "begin", engine, players, ...(comparison && { expected: comparison.expected, ...(comparison.expectedChecks && { expectedChecks: comparison.expectedChecks }) }) }
  for (let tick = 0; tick <= lastTick; tick++) {
    const now = <T extends { tick: number }>(lists: Record<string, T[]>) => Object.fromEntries(players.map((player) => [player, (lists[player] ?? []).filter((each) => each.tick === tick)]))
    if (tick > 0) yield { kind: "tick", tick, observed: now(observed), ...(probes && { probes: now(probes) }) }
    if (tick === Math.min(1, lastTick)) yield { kind: "scene", scene }
    for (const [index, check] of checks.entries()) if (check.tick === tick) yield { kind: "check", index, check }
    for (const [index, operation] of operations.entries()) if (operation.tick === tick) yield { kind: "operation", index, operation }
  }
}

export async function save(folder: string, run: RunFile): Promise<void> {
  const path = join(folder, runId(run))
  await mkdir(dirname(path), { recursive: true })
  await writeFile(`${path}.tmp`, JSON.stringify(run))
  await rename(`${path}.tmp`, path)
}

function testsIn(file: string, source: string): TestInfo[] {
  return source.split("\n").flatMap((text, index) => {
    const name = /^test\("([^"]+)"/.exec(text)?.[1]
    return name ? [{ file, name, line: index + 1 }] : []
  })
}
