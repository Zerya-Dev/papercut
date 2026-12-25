import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import type { Outcome, RunFile } from "../../src/protocol.ts"
import { buildSite } from "../build.ts"

export interface Sample {
  driver?: boolean
  date?: string
  version?: string
  operations?: RunFile["operations"]
}

/** A made-up run of a lever and a lamp. A failed one switches the lamp a tick late. */
export function sampleRun(file: string, name: string, server: string, outcome: Outcome, { driver = true, date = "2026-01-02T03:04:05.000Z", version = "1.0", operations }: Sample = {}): RunFile {
  const lamp = (tick: number) => ({ tick, kind: "block" as const, pos: [1, 0, 0] as [number, number, number], state: "redstone_lamp[lit=true]" })
  const late = outcome === "fail"
  const ran = outcome !== "unsupported"
  return {
    format: 1,
    test: { file, name },
    engine: { protocol: 1, engine: server, engineVersion: version, minecraft: "26.4.1", capabilities: [driver ? "exact-step" : "command-step"], extensions: [] },
    engineName: server,
    date,
    outcome,
    ...(late && { reason: "tick 2, 1 0 0: expected redstone_lamp[lit=true], got no change" }),
    ...(!ran && { reason: "cannot do this yet" }),
    origin: [0, 0, 0],
    scene: ran ? [{ pos: [0, 0, 0], state: "lever[face=floor,facing=north,powered=false]" }, { pos: [1, 0, 0], state: "redstone_lamp[lit=false]" }] : [],
    operations: ran ? (operations ?? [{ tick: 0, kind: "join", player: "Tester" }, { tick: 1, kind: "act", player: "Tester", action: { kind: "use", pos: [0, 0, 0], face: "up" } }, { tick: 1, kind: "step", ticks: 4 }]) : [],
    observed: ran ? { Tester: [lamp(late ? 3 : 2)] } : {},
    checks: [],
    lastTick: ran ? 5 : 0,
    ...(ran && {
      comparison: {
        equal: !late,
        expected: { Tester: [lamp(2)] },
        ...(late && { first: { tick: 2, where: "1 0 0", expected: "redstone_lamp[lit=true]", actual: "no change" } }),
      },
    }),
  }
}

export async function writeRuns(folder: string, runs: readonly RunFile[]) {
  for (const [index, run] of runs.entries()) {
    const path = join(folder, run.engineName!, `${index}.json`)
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, JSON.stringify(run))
  }
}

/** `node fixtures/sample.ts <folder> [tests]` builds a page with made-up results, to see how it copes with many tests. */
if (import.meta.main) {
  const [out = ".mpt/sample-site", amount = "5000"] = process.argv.slice(2)
  const runs = await mkdtemp(join(tmpdir(), "mpt-sample-"))
  try {
    const files = ["redstone", "observer", "piston", "openable", "blocks", "timing"]
    const all = Array.from({ length: Number(amount) }, (_, index) => {
      const test = [`mpt/tests/${files[index % files.length]}.test.ts`, `made-up test number ${index + 1}`] as const
      const other: Outcome = index % 17 === 0 ? "fail" : index % 5 === 0 ? "unsupported" : "pass"
      return [sampleRun(...test, "vanilla", "pass"), sampleRun(...test, "sample-a", other), ...(index % 3 === 0 ? [sampleRun(...test, "sample-b", "pass")] : [])]
    }).flat()
    await writeRuns(runs, all)
    const site = await buildSite({ out, runs: [runs], sample: true })
    console.log(`${site.tests} made-up tests: ${join(site.out, "index.html")}`)
  } finally {
    await rm(runs, { recursive: true, force: true })
  }
}
