import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import type { BenchRunner, BenchWish } from "../shared/bench.ts"
import type { ServerEvent } from "../shared/api.ts"
import { Benches } from "../server/benches.ts"
import { Jobs } from "../server/jobs.ts"

const WISH: BenchWish = { engines: ["vanilla", "papercut"], scenes: ["bench: idle server"], rounds: 2 }
const one = { file: "a.test.ts", name: "one" }

let folder: string
beforeEach(() => void (folder = mkdtempSync(join(tmpdir(), "benches-"))))
afterEach(() => rmSync(folder, { recursive: true }))

const untilAborted = (signal: AbortSignal) => new Promise<void>((done) => signal.addEventListener("abort", () => done()))

function setUp(run: BenchRunner["run"], isMachineTaken = async () => false) {
  const sent: ServerEvent[] = []
  const send = (event: ServerEvent) => void sent.push(event)
  const jobs = new Jobs({ list: async () => ({ engines: [], tests: [] }), source: async () => "", async *run(_, signal) { await untilAborted(signal) } }, send)
  return { sent, jobs, benches: new Benches(folder, { needs: () => ({}), isMachineTaken, run }, jobs, send) }
}

test("a benchmark waits for the tests of the page, and no test starts while it runs", async () => {
  const run = vi.fn<BenchRunner["run"]>(async (_, onProgress, signal) => {
    onProgress({ kind: "phase", name: "Round 1 of 8", left: "about 9 minutes" })
    onProgress({ kind: "log", text: "hello\n" })
    await untilAborted(signal)
  })
  const { jobs, benches, sent } = setUp(run)
  jobs.start({ engine: "papercut" }, [one])
  expect(benches.start(WISH)).toBe(true)
  expect(benches.start(WISH)).toBe(false)
  expect(benches.current!.phases.map(({ name }) => name)).toEqual(["Waiting until the tests on this page have ended"])
  expect(run).not.toHaveBeenCalled()

  jobs.stop()
  await vi.waitFor(() => expect(benches.current).toMatchObject({ status: "running", left: "about 9 minutes", log: ["hello", ""], phases: [{ ended: expect.any(Number) }, { name: "Round 1 of 8" }] }))
  expect(jobs.start({ engine: "papercut" }, [one])).toBe(false)

  benches.stop()
  expect(sent.at(-1)).toMatchObject({ kind: "bench", job: { status: "running", isStopping: true } })
  await vi.waitFor(() => expect(sent.at(-1)).toMatchObject({ kind: "bench", job: { status: "stopped" } }))
  expect(benches.current).not.toHaveProperty("left")
  expect(benches.current).not.toHaveProperty("isStopping")
  expect(jobs.start({ engine: "papercut" }, [one])).toBe(true)
  jobs.stop()
})

test("a benchmark that breaks says why, and tests can run again", async () => {
  const { jobs, benches } = setUp(async () => { throw new Error("Building papercut failed.") })
  benches.start("continue")
  await vi.waitFor(() => expect(benches.current).toMatchObject({ status: "broken", message: "Building papercut failed." }))
  expect(jobs.isReserved).toBe(false)
})

test("lists the files of benchmarks, the newest first, and says which one can go on", async () => {
  const { benches } = setUp(async () => {})
  const file = (started: string, more: object) => ({ started, mode: "quick", rounds: 8, played: 3, fingerprint: "x", engines: [{ name: "vanilla" }], scenes: [{ name: "bench: idle server" }], ...more })
  writeFileSync(join(folder, "1.json"), JSON.stringify(file("1", {})))
  writeFileSync(join(folder, "2.json"), JSON.stringify(file("2", {})))
  writeFileSync(join(folder, "3.json"), JSON.stringify(file("3", { isEnded: true })))
  writeFileSync(join(folder, "4.json"), "{ half")
  writeFileSync(join(folder, "5.json"), JSON.stringify(file("5", { played: 0 })))
  expect((await benches.list()).runs.map(({ id, isEnded, isNext }) => [id, isEnded, isNext])).toEqual([["3.json", true, false], ["2.json", false, true], ["1.json", false, false]])
  expect(await benches.read("1.json")).toContain("vanilla")
  expect(await benches.read("../secret.json")).toBeUndefined()
})

test("a benchmark without a finished round is only in the list while it goes on", async () => {
  let isMachineTaken = true
  const { benches } = setUp(async () => {}, async () => isMachineTaken)
  for (const id of ["1", "2"]) writeFileSync(join(folder, `${id}.json`), JSON.stringify({ started: id, mode: "quick", rounds: 2, played: 0, fingerprint: "x", engines: [], scenes: [] }))
  expect((await benches.list()).runs.map(({ id }) => id)).toEqual(["2.json"])
  isMachineTaken = false
  expect((await benches.list()).runs).toEqual([])
})
