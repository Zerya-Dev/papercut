import { expect, test } from "vitest"
import type { Sample } from "./live.ts"
import { type BenchFile, describe } from "./result.ts"

const SAMPLE: Sample = {
  ticksPerSecond: 20,
  lateMs: 1,
  cpuMsPerTick: 5,
  memoryMb: 100,
  clickMs: 30,
  slowClickMs: 50,
  changesPerTick: 10,
  clicks: 20,
  unanswered: 0,
  othersCores: 0.2,
}

const file = (calm: boolean): BenchFile => ({
  format: 1,
  started: "2026-01-01T00:00:00.000Z",
  isEnded: true,
  mode: "quick",
  rounds: 1,
  played: 1,
  warmUpSeconds: 3,
  seconds: 4,
  least: 0.25,
  asked: { files: [] },
  fingerprint: "",
  machine: { processor: "test", cores: 8, memoryGb: 16 },
  calm,
  leftOut: [],
  missed: [],
  engines: ["vanilla", "good", "cheat"].map((name) => ({ name, engine: name, version: "1" })),
  sessions: ["vanilla", "good", "cheat"].map((engine) => ({ round: 0, engine, load: 30, startMs: 1000, joinMs: 100 })),
  scenes: [
    {
      name: "clocks",
      players: 10,
      correct: { vanilla: { same: true }, good: { same: true }, cheat: { same: false, reason: "fail, the clock stands still" } },
      samples: ["vanilla", "good", "cheat"].map((engine) => ({ round: 0, engine, retaken: 0, ...SAMPLE })),
      comparisons: [
        { metric: "CPU per tick", engine: "good", base: "vanilla", verdict: "better", ratio: 0.5, from: 0.4, to: 0.6 },
        { metric: "memory", engine: "good", base: "vanilla", verdict: "no visible difference", ratio: 1, from: 0.9, to: 1.1 },
      ],
    },
  ],
  comparisons: [],
})

test("says who is better in what, and that a server which does less does not count", () => {
  const text = describe(file(true))
  expect(text).toContain("CPU per tick: good is better (good -50%, -60% to -40%)")
  expect(text).toContain("no visible difference between vanilla and good: memory")
  expect(text).toContain("cheat has numbers, but does not do this scene right, so they do not count: fail, the clock stands still")
  expect(text).not.toContain("NOT A RESULT")
})

test("says once that a short run gives no verdict", () => {
  const short = file(true)
  short.scenes[0]!.comparisons = []
  expect(describe({ ...short, rounds: 2 }).match(/too few/g)).toHaveLength(1)
})

test("marks numbers from a busy machine", () => {
  expect(describe(file(false))).toContain("NOT A RESULT: other programs used 0.2 to 0.2 of the 8 cores.")
})
