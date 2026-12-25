import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { Benches } from "../../viewer/server/benches.ts"
import { Jobs } from "../../viewer/server/jobs.ts"
import type { ServerEvent } from "../../viewer/shared/api.ts"
import { type BenchProgress, BenchRunner, type BenchWish } from "./runner.ts"

let folder: string
beforeEach(() => {
  // Without it, the test would wait until other heavy commands of this machine have ended.
  vi.stubEnv("PAPERCUT_SLOTS", "0")
  folder = mkdtempSync(join(tmpdir(), "mpt-bench-"))
})
afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(folder, { recursive: true })
})

const WISH: BenchWish = { engines: ["vanilla", "papercut"], scenes: ["bench: idle server"], rounds: 2 }

function run(worker: string, wish: BenchWish | "continue" = WISH, signal = new AbortController().signal) {
  const path = join(folder, "worker.mjs")
  writeFileSync(path, worker)
  const heard: BenchProgress[] = []
  return { heard, ended: new BenchRunner(path).run(wish, (progress) => heard.push(progress), signal) }
}

test("a benchmark tells what it does, and passes on what programs write", async () => {
  const { heard, ended } = run(`
    console.log(JSON.stringify({ kind: "phase", name: process.argv[2], left: "about 9 minutes" }))
    console.error("compiling")
  `)
  await ended
  expect(heard).toContainEqual({ kind: "phase", name: '{"engines":["vanilla","papercut"],"names":["bench: idle server"],"rounds":2,"files":[],"full":false}', left: "about 9 minutes" })
  expect(heard).toContainEqual({ kind: "log", text: "compiling\n" })
})

test("a problem is one sentence", async () => {
  await expect(run(`console.log(JSON.stringify({ kind: "problem", message: "No bench has this name." })); process.exitCode = 1`, "continue").ended).rejects.toThrow("No bench has this name.")
  await expect(run("process.exitCode = 1").ended).rejects.toThrow("The benchmark broke. The output says why.")
})

test("a stopped benchmark ends soon and is no problem", async () => {
  const stop = new AbortController()
  const { heard, ended } = run(`console.log(JSON.stringify({ kind: "phase", name: "Round 1 of 8" })); setInterval(() => {}, 1000)`, WISH, stop.signal)
  await vi.waitFor(() => expect(heard).toContainEqual({ kind: "phase", name: "Round 1 of 8" }), { timeout: 10_000 })
  stop.abort()
  await ended
})

test("a server can need something else for benchmarks than for tests", () => {
  expect(new BenchRunner().needs()).toMatchObject({ papercut: { state: expect.any(String) }, vanilla: { text: expect.any(String) } })
})

const PROCESS = join(import.meta.dirname, "../process.ts")
/** What a worker starts in each stage: a build is its own child, servers and players are groups of their own. */
const STAGES = {
  "before it says anything": "",
  "while it builds": `say("Building", spawn("sleep", ["600"], { stdio: ["ignore", "inherit", "inherit"] }).pid)`,
  "while a server runs": `say("Round 1 of 2", new Supervised({ command: ["sleep", "600"], cwd: "/" }).pid, new Supervised({ command: ["bash", "-c", "trap '' TERM; sleep 600 & wait"], cwd: "/" }).pid)`,
}

test.each(Object.entries(STAGES))("stopping %s ends the job once and leaves no process", async (_, code) => {
  const path = join(folder, "worker.mjs")
  writeFileSync(path, `
    import { spawn } from "node:child_process"
    import { Supervised } from ${JSON.stringify(PROCESS)}
    const say = (name, ...pids) => console.log(JSON.stringify({ kind: "phase", name: [name, ...pids].join(" ") }))
    ${code}
    setInterval(() => {}, 1000)
  `)
  const sent: ServerEvent[] = []
  const send = (event: ServerEvent) => void sent.push(event)
  const benches = new Benches(folder, new BenchRunner(path), new Jobs(undefined, send), send)
  benches.start(WISH)
  let pids: number[] = []
  if (code) {
    await vi.waitFor(() => {
      pids = [...(benches.current?.phases.at(-1)?.name.matchAll(/ (\d{2,})\b/g) ?? [])].map(([, pid]) => Number(pid))
      expect(pids.length).toBeGreaterThan(0)
    }, { timeout: 10_000 })
  }
  benches.stop()
  benches.stop()
  await vi.waitFor(() => expect(benches.current?.status).toBe("stopped"), { timeout: 5000 })
  await vi.waitFor(() => expect(pids.filter(isAlive)).toEqual([]), { timeout: 5000 })
  expect(sent.filter((event) => event.kind === "bench" && event.job?.status !== "running")).toHaveLength(1)
}, 20_000)

function isAlive(pid: number): boolean {
  try {
    return !/^State:\tZ/m.test(readFileSync(`/proc/${pid}/status`, "utf8"))
  } catch {
    return false
  }
}
