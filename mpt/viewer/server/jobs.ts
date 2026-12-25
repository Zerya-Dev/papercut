import type { ServerEvent } from "../shared/api.ts"
import { advance, hasEnded, type Job, type JobUpdate, sameTest, type ServerResult } from "../shared/job.ts"
import type { JobRequest, RunProgress, RunRequest, TestRef, TestRunner } from "../shared/runner.ts"

/** A job whose progress comes from outside. What arrives after another job took its place is ignored. */
export interface ShownJob {
  progress(progress: RunProgress): void
  end(status: Exclude<Job["status"], "running">, message?: string): void
}

type End = { kind: "end"; status: Exclude<Job["status"], "running">; message?: string }
type News = { kind: "progress"; progress: RunProgress } | End
type Run = (request: JobRequest, signal: AbortSignal) => AsyncIterable<RunProgress>

const NOTHING_RAN = "No test ran. It may have been renamed or removed since this list was made: reload the page and try again."

export class Jobs {
  current: Job | null = null
  /** While servers are measured, tests would only disturb. */
  isReserved = false
  private readonly waiting = new Set<() => void>()
  /** The steps of the tests that run now, because a page that opens later needs them from the first one on. */
  private steps: { test: TestRef; update: JobUpdate }[] = []
  private abort: AbortController | undefined
  private recording: AbortController | undefined
  private readonly runner: TestRunner | undefined
  private readonly send: (event: ServerEvent) => void

  constructor(runner: TestRunner | undefined, send: (event: ServerEvent) => void) {
    this.runner = runner
    this.send = send
  }

  /** `tests` is what will probably run, because the runner reports file by file. False when another job is still running. */
  start(request: JobRequest, tests: readonly TestRef[]): boolean {
    const { runner } = this
    return runner !== undefined && this.begin(request, tests, ({ more: _, ...wanted }, signal) => runner.run({ ...wanted, steps: true }, signal))
  }

  record(request: RunRequest, tests: readonly TestRef[], run: (signal: AbortSignal) => AsyncIterable<RunProgress>): boolean {
    const started = this.begin(request, tests, (_, signal) => run(signal))
    if (started) this.recording = this.abort
    return started
  }

  private begin(request: JobRequest, tests: readonly TestRef[], run: Run): boolean {
    if (this.isReserved || this.current?.status === "running") return false
    this.abort = new AbortController()
    void this.followAll(request, tests, run, this.abort.signal)
    return true
  }

  show(request: RunRequest, stop: () => void): ShownJob {
    if (this.current?.status === "running") this.update(this.current.id, { kind: "end", status: "stopped" })
    // Nobody could stop its servers any more once another job has its place.
    this.recording?.abort()
    this.abort = new AbortController()
    this.abort.signal.addEventListener("abort", stop)
    const id = this.open(request, [])
    return {
      progress: (progress) => this.update(id, { kind: "progress", progress }),
      end: (status, message) => this.update(id, { kind: "end", status, ...(message && { message }) }),
    }
  }

  /** What a new page has to hear first. */
  news(): ServerEvent[] {
    return [{ kind: "job", job: this.current }, ...this.steps.map(({ update }): ServerEvent => ({ kind: "job-update", update }))]
  }

  /** One server after another. What breaks on one says nothing about the next. */
  private async followAll(first: JobRequest, tests: readonly TestRef[], run: Run, signal: AbortSignal) {
    const earlier: ServerResult[] = []
    for (let request: JobRequest | undefined = first; request;) {
      const log = this.current && earlier.length > 0 ? [...this.current.log, "", `On ${request.engine}:`, ""] : []
      const id = this.open(request, tests, earlier, log)
      const [next, ...more]: string[] = request.more ?? []
      const end = await this.follow(id, (signal) => run(request!, signal), signal)
      if (this.current?.id !== id) return
      if (signal.aborted || next === undefined) return this.update(id, end)
      const ended = advance(this.current, { id, at: Date.now(), ...end })
      earlier.push({ request, status: ended.status, tests: ended.tests, phases: ended.phases, ...(ended.message && { message: ended.message }) })
      request = { ...request, engine: next, more }
    }
  }

  private open(request: JobRequest, tests: readonly TestRef[], earlier: readonly ServerResult[] = [], log: string[] = []): number {
    this.steps = []
    this.current = { id: (this.current?.id ?? 0) + 1, request, status: "running", began: Date.now(), tests: tests.map(({ file, name }) => ({ file, name, state: "queued" })), phases: [], log, earlier: [...earlier] }
    this.send({ kind: "job", job: this.current })
    return this.current.id
  }

  stop() {
    this.abort?.abort()
  }

  /** Until nothing runs any more, or `signal` aborts. */
  async ended(signal: AbortSignal): Promise<void> {
    while (this.current?.status === "running" && !signal.aborted) {
      await new Promise<void>((done) => {
        this.waiting.add(done)
        signal.addEventListener("abort", () => done(), { once: true })
      })
    }
  }

  private async follow(id: number, run: (signal: AbortSignal) => AsyncIterable<RunProgress>, signal: AbortSignal): Promise<End> {
    try {
      for await (const progress of run(signal)) this.update(id, { kind: "progress", progress })
      if (signal.aborted) return { kind: "end", status: "stopped" }
      if (this.current?.id === id && !this.current.tests.some(hasEnded)) return { kind: "end", status: "broken", message: NOTHING_RAN }
      return { kind: "end", status: "done" }
    } catch (error) {
      if (signal.aborted) return { kind: "end", status: "stopped" }
      return { kind: "end", status: "broken", message: error instanceof Error ? error.message : String(error) }
    }
  }

  private update(id: number, news: News) {
    if (id !== this.current?.id || this.current.status !== "running") return
    const update: JobUpdate = { id, at: Date.now(), ...news }
    this.current = advance(this.current, update)
    this.remember(update)
    this.send({ kind: "job-update", update })
    if (update.kind !== "end") return
    for (const done of this.waiting) done()
    this.waiting.clear()
  }

  private remember(update: JobUpdate) {
    if (update.kind === "end") this.steps = []
    else if (update.progress.kind === "step") this.steps.push({ test: update.progress.test, update })
    else if (update.progress.kind === "finished") {
      const { test } = update.progress
      this.steps = this.steps.filter((step) => !sameTest(step.test, test))
    }
  }
}
