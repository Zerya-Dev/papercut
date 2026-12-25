import type { ServerEvent } from "../shared/api.ts"
import { advance, type Job, type JobUpdate, sameTest } from "../shared/job.ts"
import type { RunProgress, RunRequest, TestRef, TestRunner } from "../shared/runner.ts"

/** A job whose progress comes from outside. What arrives after another job took its place is ignored. */
export interface ShownJob {
  progress(progress: RunProgress): void
  end(status: Exclude<Job["status"], "running">, message?: string): void
}

export class Jobs {
  current: Job | null = null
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
  start(request: RunRequest, tests: readonly TestRef[]): boolean {
    const { runner } = this
    return runner !== undefined && this.begin(request, tests, (signal) => runner.run({ ...request, steps: true }, signal))
  }

  record(...job: Parameters<Jobs["begin"]>): boolean {
    const started = this.begin(...job)
    if (started) this.recording = this.abort
    return started
  }

  private begin(request: RunRequest, tests: readonly TestRef[], run: (signal: AbortSignal) => AsyncIterable<RunProgress>): boolean {
    if (this.current?.status === "running") return false
    this.open(request, tests)
    this.abort = new AbortController()
    void this.follow(this.current!.id, run, this.abort.signal)
    return true
  }

  show(request: RunRequest, stop: () => void): ShownJob {
    if (this.current?.status === "running") this.update({ id: this.current.id, kind: "end", status: "stopped" })
    // Nobody could stop its servers any more once another job has its place.
    this.recording?.abort()
    this.abort = new AbortController()
    this.abort.signal.addEventListener("abort", stop)
    this.open(request, [])
    const { id } = this.current!
    return {
      progress: (progress) => this.update({ id, kind: "progress", progress }),
      end: (status, message) => this.update({ id, kind: "end", status, ...(message && { message }) }),
    }
  }

  /** What a new page has to hear first. */
  news(): ServerEvent[] {
    return [{ kind: "job", job: this.current }, ...this.steps.map(({ update }): ServerEvent => ({ kind: "job-update", update }))]
  }

  private open(request: RunRequest, tests: readonly TestRef[]) {
    this.steps = []
    this.current = { id: (this.current?.id ?? 0) + 1, request, status: "running", tests: tests.map(({ file, name }) => ({ file, name, state: "queued" })), log: [] }
    this.send({ kind: "job", job: this.current })
  }

  stop() {
    this.abort?.abort()
  }

  private async follow(id: number, run: (signal: AbortSignal) => AsyncIterable<RunProgress>, signal: AbortSignal) {
    try {
      for await (const progress of run(signal)) this.update({ id, kind: "progress", progress })
      this.update({ id, kind: "end", status: signal.aborted ? "stopped" : "done" })
    } catch (error) {
      if (signal.aborted) this.update({ id, kind: "end", status: "stopped" })
      else this.update({ id, kind: "end", status: "broken", message: error instanceof Error ? error.message : String(error) })
    }
  }

  private update(update: JobUpdate) {
    if (update.id !== this.current?.id || this.current.status !== "running") return
    this.current = advance(this.current, update)
    this.remember(update)
    this.send({ kind: "job-update", update })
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
