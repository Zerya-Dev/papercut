import { expect, test } from "vitest"
import type { RunProgress, RunRequest } from "../shared/runner.ts"
import { Jobs } from "../server/jobs.ts"

const one = { file: "a.test.ts", name: "one" }

async function jobAfter(...steps: (RunProgress | Error)[]) {
  async function* run(): AsyncGenerator<RunProgress> {
    for (const step of steps) {
      if (step instanceof Error) throw step
      yield step
    }
  }
  const jobs = new Jobs({ list: async () => ({ engines: [], tests: [] }), source: async () => "", run }, () => {})
  jobs.start({ engine: "pumpkin" }, [one])
  await expect.poll(() => jobs.current!.status).not.toBe("running")
  return jobs.current!
}

test("a job in which nothing ran is broken, not finished", async () => {
  expect(await jobAfter({ kind: "phase", name: "Building" })).toMatchObject({ status: "broken", tests: [], message: expect.stringMatching(/^No test ran\./) })
  expect(await jobAfter({ kind: "finished", test: one, outcome: "pass" })).toMatchObject({ status: "done", tests: [{ ...one, state: "pass" }] })
})

test("a job remembers each phase with its times, and its output by lines", async () => {
  const job = await jobAfter(
    { kind: "phase", name: "Downloading" },
    { kind: "log", text: "10 %\r20 %\r" },
    { kind: "log", text: "30 %\ndo" },
    { kind: "phase", name: "Building" },
    { kind: "log", text: "ne\n\u001b[31merror\u001b[0m: no\n" },
    new Error("Building failed."),
  )
  expect(job).toMatchObject({ status: "broken", message: "Building failed.", phases: [{ name: "Downloading" }, { name: "Building" }] })
  expect(job.phases.every(({ began, ended }) => ended !== undefined && ended >= began)).toBe(true)
  expect(job.phases[0]!.ended).toBe(job.phases[1]!.began)
  expect(job.log).toEqual(["30 %", "done", "error: no", ""])
})

test("the same tests run on one server after another, also when one of them breaks", async () => {
  const asked: object[] = []
  async function* run({ engine, steps: _, ...request }: RunRequest): AsyncGenerator<RunProgress> {
    asked.push({ engine, ...request })
    yield { kind: "log", text: `${engine} says hello\n` }
    if (engine === "pumpkin") throw new Error("No cargo.")
    yield { kind: "finished", test: one, outcome: "pass" }
  }
  const shown: string[] = []
  const jobs = new Jobs({ list: async () => ({ engines: [], tests: [] }), source: async () => "", run }, (event) => {
    if (event.kind === "job") shown.push(`${event.job!.request.engine}, then ${event.job!.request.more?.join() || "nothing"}`)
    if (event.kind === "job-update" && event.update.kind === "end") shown.push("end")
  })
  jobs.start({ engine: "papercut", tests: [one], more: ["pumpkin", "vanilla"] }, [one])
  await expect.poll(() => jobs.current!.status).not.toBe("running")
  expect(asked).toEqual(["papercut", "pumpkin", "vanilla"].map((engine) => ({ engine, tests: [one] })))
  expect(shown).toEqual(["papercut, then pumpkin,vanilla", "pumpkin, then vanilla", "vanilla, then nothing", "end"])
  expect(jobs.current).toMatchObject({ status: "done", earlier: [{ status: "done", tests: [{ state: "pass" }] }, { status: "broken", message: "No cargo." }] })
  expect(jobs.current!.log.filter(Boolean)).toEqual(["papercut says hello", "On pumpkin:", "pumpkin says hello", "On vanilla:", "vanilla says hello"])
})

test("stop ends all servers that are left", async () => {
  const asked: string[] = []
  async function* run({ engine }: RunRequest, signal: AbortSignal): AsyncGenerator<RunProgress> {
    asked.push(engine)
    await new Promise((done) => signal.addEventListener("abort", done))
  }
  const jobs = new Jobs({ list: async () => ({ engines: [], tests: [] }), source: async () => "", run }, () => {})
  jobs.start({ engine: "papercut", more: ["vanilla"] }, [one])
  jobs.stop()
  await expect.poll(() => jobs.current!.status).toBe("stopped")
  expect(asked).toEqual(["papercut"])
})
