import { expect, test } from "vitest"
import { covers, type Job, type JobTest } from "../shared/job.ts"
import { durationOf, endsOf, progressOf } from "../src/model/job.ts"

const job = (engine: string, tests: JobTest[] = [], ...phases: string[]): Job =>
  ({ id: 1, request: { engine }, status: "running", began: 0, tests, phases: phases.map((name) => ({ name, began: 0 })), log: [], earlier: [] })
const tests: JobTest[] = [{ file: "a", name: "one", state: "pass" }, { file: "a", name: "two", state: "running" }, { file: "a", name: "three", state: "queued" }]

test("a job says what it does, and never an internal name", () => {
  expect(progressOf(job("pumpkin", tests, "Building pumpkin"))).toBe("Building pumpkin")
  expect(progressOf(job("pumpkin", tests, "Starting pumpkin", "Running the tests"))).toBe("Test 2 of 3 on pumpkin: two")
  expect(progressOf(job("papercut-recorded", tests))).toBe("Recording the packets on papercut")
  expect(endsOf({ ...job("papercut-recorded", tests), status: "done" })).toEqual([{ server: "papercut", counts: [], words: "The packets are recorded." }])
  expect(endsOf({ ...job("pumpkin", tests), status: "done" })).toEqual([{ server: "pumpkin", counts: [["pass", 1]], words: undefined }])
  expect(endsOf({ ...job("pumpkin"), status: "done" })).toEqual([{ server: "pumpkin", counts: [], words: "Nothing had to run" }])
})

test("a job on several servers says which one is next, and at the end how it went on each", () => {
  const several = job("papercut", tests, "Building papercut")
  expect(progressOf({ ...several, request: { engine: "papercut", more: ["pumpkin", "vanilla"] } })).toBe("Building papercut, then pumpkin, then vanilla")
  const { request: _, ...ended } = { ...several, status: "done" as const }
  const all: Job = {
    ...ended, request: { engine: "vanilla" }, status: "stopped", tests: tests.slice(0, 1),
    earlier: [{ ...ended, request: { engine: "papercut" } }, { ...ended, request: { engine: "pumpkin" }, status: "broken", tests: [], message: "No cargo." }],
  }
  expect(endsOf(all)).toEqual([
    { server: "papercut", counts: [["pass", 1]], words: undefined },
    { server: "pumpkin", counts: [], words: "No cargo." },
    { server: "vanilla", counts: [["pass", 1]], words: "Stopped" },
  ])
})

test("a phase tells how long it took, or takes so far", () => {
  expect(durationOf({ name: "", began: 1000, ended: 4900 }, 99_000)).toBe("3 s")
  expect(durationOf({ name: "", began: 0 }, 125_000)).toBe("2 min 5 s")
})

test("a run is about a test before the runner has named its tests", () => {
  const [one, two] = [{ file: "a", name: "one" }, { file: "a", name: "two" }]
  const about = (request: object) => [one, two].map((each) => covers({ engine: "papercut", ...request }, each))
  expect(about(one)).toEqual([true, false])
  expect(about({ tests: [two] })).toEqual([false, true])
  expect(about({ file: "b" })).toEqual([false, false])
  expect(about({})).toEqual([true, true])
})
