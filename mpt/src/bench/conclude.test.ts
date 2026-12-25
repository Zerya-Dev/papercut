import { expect, test } from "vitest"
import { conclude } from "./conclude.ts"
import type { Sample } from "./live.ts"
import type { BenchFile } from "./result.ts"

const CORES = 16

function sample(cpuMsPerTick: number, more: Partial<Sample> = {}): Sample {
  const same = { ticksPerSecond: 20, lateMs: 1, memoryMb: 100, clickMs: 30, slowClickMs: 50, changesPerTick: 100, clicks: 20, unanswered: 0, othersCores: 0.1 }
  return { ...same, cpuMsPerTick, ...more }
}

/** Vanilla needs 5 ms per tick and the other server 10, unless a round says something else. */
function played(rounds: number, of: (round: number, engine: string) => Sample | undefined = () => undefined): BenchFile {
  const engines = ["vanilla", "slow"].map((name) => ({ name, engine: name, version: "1" }))
  const all = Array.from({ length: rounds }, (_, round) => engines.map(({ name }) => ({ round, engine: name }))).flat()
  return {
    format: 1,
    started: "2026-01-01T00:00:00.000Z",
    mode: "full",
    rounds,
    played: rounds,
    warmUpSeconds: 60,
    seconds: 60,
    least: 0.05,
    asked: { files: [] },
    fingerprint: "",
    machine: { processor: "test", cores: CORES, memoryGb: 16 },
    calm: true,
    leftOut: [],
    engines,
    sessions: all.map((row) => ({ ...row, load: 1, startMs: 1000, joinMs: 100 })),
    missed: [],
    scenes: [
      {
        name: "clocks",
        players: 1,
        correct: { vanilla: { same: true }, slow: { same: true } },
        samples: all.map((row) => ({ ...row, retaken: 0, ...(of(row.round, row.engine) ?? sample(row.engine === "slow" ? 10 : 5)) })),
        comparisons: [],
      },
    ],
    comparisons: [],
  }
}

const cpu = (file: BenchFile) => file.scenes[0]!.comparisons.find(({ metric }) => metric === "CPU per tick")

test("a round that one server missed is left out for both", () => {
  const file = played(10)
  // Without pairs by round, the extreme round 0 of vanilla would be compared with round 1.
  file.scenes[0]!.samples = file.scenes[0]!.samples.filter(({ round, engine }) => round !== 0 || engine !== "slow")
  file.scenes[0]!.samples[0]!.cpuMsPerTick = 500
  conclude(file)
  expect(cpu(file)).toMatchObject({ verdict: "worse", ratio: 2, from: 2, to: 2 })
})

test("too few rounds give no answer instead of no difference", () => {
  const file = played(7)
  conclude(file)
  expect(file.scenes[0]!.comparisons).toEqual([])
  expect(file.comparisons).toEqual([])
})

test("a few busy rounds are left out, and many make the run no result", () => {
  const busy = (count: number) => played(20, (round) => (round < count ? sample(50, { othersCores: 4 }) : undefined))
  const some = busy(3)
  conclude(some)
  expect(some).toMatchObject({ calm: true, leftOut: [0, 1, 2] })
  expect(cpu(some)).toMatchObject({ verdict: "worse", ratio: 2 })
  const many = busy(6)
  conclude(many)
  expect(many).toMatchObject({ calm: false, leftOut: [] })
})

test("a server that does less at full size does not count, until later rounds show otherwise", () => {
  const file = played(10, (_, engine) => (engine === "slow" ? sample(1, { changesPerTick: 50 }) : undefined))
  conclude(file)
  expect(file.scenes[0]!.correct.slow).toEqual({ same: false, atFullSize: true, reason: "at full size it changes 50.0 blocks per tick, vanilla 100.0" })
  expect(file.scenes[0]!.comparisons).toEqual([])
  for (const row of file.scenes[0]!.samples) row.changesPerTick = 100
  conclude(file)
  expect(file.scenes[0]!.correct.slow).toEqual({ same: true })
  expect(cpu(file)?.verdict).toBe("better")
})
