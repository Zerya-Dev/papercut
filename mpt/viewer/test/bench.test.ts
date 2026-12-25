import { expect, test } from "vitest"
import type { Sample } from "../../src/bench/live.ts"
import { conclude } from "../../src/bench/conclude.ts"
import type { BenchFile } from "../../src/bench/result.ts"
import type { Benches, BenchEntry, BenchJob } from "../shared/bench.ts"
import { benchToShow, caveatsOf, isGoingOn, tablesOf } from "../src/model/bench.ts"

const SAMPLE: Sample = { ticksPerSecond: 20, lateMs: 1, cpuMsPerTick: 4, memoryMb: 900, clickMs: 30, slowClickMs: 50, changesPerTick: 10, clicks: 9, unanswered: 0, othersCores: 0.1 }

function bench(played: number, change: (sample: Sample, round: number, engine: string) => Partial<Sample> = () => ({}), more: Partial<BenchFile> = {}): BenchFile {
  const engines = ["vanilla", "papercut"]
  const rounds = Array.from({ length: played }, (_, round) => round)
  const file: BenchFile = {
    format: 1, started: "2026-12-25T12:00:00.000Z", isEnded: played === 8, mode: "quick", rounds: 8, played, warmUpSeconds: 3, seconds: 4, least: 0.25,
    asked: { files: [] }, fingerprint: "x", machine: { processor: "p", cores: 16, memoryGb: 32 }, calm: true, leftOut: [], missed: [], comparisons: [],
    engines: engines.map((name) => ({ name, engine: name, version: "1" })),
    sessions: rounds.flatMap((round) => engines.map((engine) => ({ round, engine, load: 0, startMs: 1000, joinMs: 100 }))),
    scenes: [{
      name: "bench: idle server", players: 10, correct: { vanilla: { same: true }, papercut: { same: true } }, comparisons: [],
      samples: rounds.flatMap((round) => engines.map((engine) => ({ round, engine, retaken: 0, ...SAMPLE, ...(engine === "papercut" && { memoryMb: 90 + round }), ...change(SAMPLE, round, engine) }))),
    }],
    ...more,
  }
  conclude(file)
  return file
}

const verdicts = (file: BenchFile) => Object.fromEntries(tablesOf(file)[0]!.measures.map(({ name, verdicts }) => [name, verdicts[0]!.text]))

test("each measure has the servers beside each other and says who is better, or that nothing can be seen", () => {
  const [idle, start] = tablesOf(bench(8))
  expect(idle).toMatchObject({ title: "idle server", players: 10, problems: [] })
  expect(idle!.measures.find(({ name }) => name === "memory")).toMatchObject({
    cells: [{ engine: "vanilla", middle: 900 }, { engine: "papercut", middle: 93.5 }],
    verdicts: [{ kind: "better", text: "papercut is better", change: "papercut −90 %, surely between −90 % and −89 %" }],
  })
  expect(idle!.measures.find(({ name }) => name === "click to answer")!.verdicts).toMatchObject([{ kind: "same", text: "no visible difference" }])
  expect(start).toMatchObject({ title: "starting the server", measures: [{ name: "start" }, { name: "join" }] })
})

test("too few rounds are no answer", () => {
  expect(verdicts(bench(3)).memory).toBe("too few rounds to compare, 3 of 8")
  expect(caveatsOf(bench(3), false)[0]).toEqual({ isProblem: true, text: "It was stopped after 3 of 8 rounds. Servers can be compared after 8." })
  expect(caveatsOf(bench(3), true).filter(({ isProblem }) => isProblem)).toEqual([])
})

test("a short run shows its numbers without a verdict, and says so once", () => {
  const short = bench(2, undefined, { rounds: 2, isEnded: true })
  expect(tablesOf(short)[0]!.measures.find(({ name }) => name === "memory")!.cells).toMatchObject([{ middle: 900 }, { middle: 90.5 }])
  expect(new Set(Object.values(verdicts(short)))).toEqual(new Set([""]))
  expect(caveatsOf(short, false)[0]).toEqual({ isProblem: false, text: "2 rounds are too few to say which server is better. That needs 8." })
})

test("nobody is better on a busy machine", () => {
  const busy = bench(8, () => ({ othersCores: 6 }))
  expect(new Set(Object.values(verdicts(busy)))).toEqual(new Set(["does not count, the machine was busy"]))
  expect(caveatsOf(busy, false)[0]).toEqual({ isProblem: true, text: "This run does not count. Other programs used 6.0 to 6.0 of the 16 processor cores while it was measured." })
})

test("a few busy rounds are left out and named", () => {
  const file = bench(12, (_, round) => (round === 2 ? { othersCores: 6, memoryMb: 5000 } : {}), { rounds: 12, isEnded: true })
  const memory = tablesOf(file)[0]!.measures.find(({ name }) => name === "memory")!
  expect(memory.cells[0]).toMatchObject({ middle: 900 })
  expect(memory.cells[0]!.readings.filter(({ isLeftOut }) => isLeftOut)).toEqual([{ round: 2, value: 5000, isLeftOut: true }])
  expect(caveatsOf(file, false)[0]!.text).toMatch(/^Other programs were busy in round 3, so it is not compared/)
})

test("a server that fails a scene is not compared in it", () => {
  const file = bench(8)
  file.scenes[0]!.correct.papercut = { same: false, reason: "fail, tick 4" }
  expect(verdicts(file).memory).toBe("not compared, papercut failed the scene")
  expect(tablesOf(file)[0]!.problems).toEqual(["papercut did not do the same as vanilla here, so its numbers do not count: fail, tick 4"])
})

test("the page opens the chosen run, or the newest", () => {
  const run = (id: string, more: Partial<BenchEntry> = {}): BenchEntry => ({ id, modified: 1, started: `2026-12-25T12:0${id}:00.000Z`, mode: "quick", rounds: 8, played: 1, isEnded: false, engines: [], scenes: [], isNext: false, ...more })
  const benches: Benches = { isMachineTaken: false, runs: [run("3"), run("2", { isNext: true })] }
  expect(benchToShow(benches, undefined)?.id).toBe("3")
  expect(benchToShow(benches, "2")?.id).toBe("2")
  expect(benchToShow(benches, "gone")).toBeUndefined()

  const job = (wish: BenchJob["wish"], began: string): BenchJob => ({ id: 1, wish, status: "running", began: Date.parse(began), phases: [], log: [] })
  const wish = { engines: [], scenes: [], rounds: 2 }
  const belongs = (shown: number, to: BenchJob) => isGoingOn(benches.runs[shown], to, benches)
  expect(belongs(0, job(wish, "2026-12-25T12:02:30.000Z"))).toBe(true)
  expect(belongs(0, job(wish, "2026-12-25T12:04:00.000Z"))).toBe(false)
  expect(belongs(1, job("continue", "2026-12-25T12:04:00.000Z"))).toBe(true)
  // One that somebody started in a terminal.
  expect([true, false].map((isMachineTaken) => isGoingOn(benches.runs[1], null, { ...benches, isMachineTaken }))).toEqual([true, false])
})
