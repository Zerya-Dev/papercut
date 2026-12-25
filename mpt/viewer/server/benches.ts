import { type FSWatcher, watch } from "node:fs"
import { mkdir, readdir, readFile, stat } from "node:fs/promises"
import { join } from "node:path"
import type { BenchFile } from "../../src/bench/result.ts"
import type { ServerEvent } from "../shared/api.ts"
import type { BenchEntry, Benches as Listed, BenchJob, BenchProgress, BenchRunner, BenchWish } from "../shared/bench.ts"
import { beginPhase, endLast, withOutput } from "../shared/job.ts"
import type { Jobs } from "./jobs.ts"
import { COLLECT_MS } from "./runs.ts"

export class Benches {
  current: BenchJob | null = null
  private abort: AbortController | undefined
  private watcher: FSWatcher | undefined
  private sending: NodeJS.Timeout | undefined
  private readonly folder: string | undefined
  private readonly runner: BenchRunner | undefined
  private readonly jobs: Jobs
  private readonly send: (event: ServerEvent) => void

  constructor(folder: string | undefined, runner: BenchRunner | undefined, jobs: Jobs, send: (event: ServerEvent) => void) {
    this.folder = folder
    this.runner = runner
    this.jobs = jobs
    this.send = send
  }

  /** Newest first. */
  async list(): Promise<Listed> {
    const files = (await this.names()).sort().reverse()
    const runs = (await Promise.all(files.map(async (id) => {
      const [text, info] = await Promise.all([this.read(id), stat(join(this.folder!, id)).catch(() => undefined)])
      return text === undefined || !info ? [] : entryOf(id, info.mtimeMs, text)
    }))).flat()
    const next = runs.find(({ isNext }) => isNext)
    const isMachineTaken = (await this.runner?.isMachineTaken()) ?? false
    // Whatever ended before its first round has nothing to show.
    const kept = runs.filter((run, index) => run.played > 0 || run.isEnded || (index === 0 && isMachineTaken))
    return { ...(this.runner && { needs: this.runner.needs() }), isMachineTaken, runs: kept.map((run) => ({ ...run, isNext: run === next })) }
  }

  async read(id: string): Promise<string | undefined> {
    return (await this.names()).includes(id) ? readFile(join(this.folder!, id), "utf8").catch(() => undefined) : undefined
  }

  /** False when one is still going on. Tests that run on this page end first, and no new ones begin meanwhile. */
  start(wish: BenchWish | "continue"): boolean {
    if (!this.runner || this.current?.status === "running") return false
    this.abort = new AbortController()
    this.jobs.isReserved = true
    this.current = { id: (this.current?.id ?? 0) + 1, wish, status: "running", began: Date.now(), phases: [], log: [] }
    void this.follow(this.runner, wish, this.abort.signal)
    return true
  }

  stop() {
    if (this.current?.status !== "running" || this.current.isStopping) return
    this.current = { ...this.current, isStopping: true }
    this.tell()
    this.abort?.abort()
  }

  async watch(): Promise<void> {
    if (this.folder === undefined) return
    await mkdir(this.folder, { recursive: true })
    let timer: NodeJS.Timeout | undefined
    this.watcher = watch(this.folder, () => {
      timer ??= setTimeout(() => {
        timer = undefined
        this.send({ kind: "benches" })
      }, COLLECT_MS)
    })
  }

  close() {
    this.stop()
    this.watcher?.close()
    clearTimeout(this.sending)
  }

  private async follow(runner: BenchRunner, wish: BenchWish | "continue", signal: AbortSignal) {
    const took = (progress: BenchProgress) => this.took(progress)
    try {
      if (this.jobs.current?.status === "running") took({ kind: "phase", name: "Waiting until the tests on this page have ended" })
      await this.jobs.ended(signal)
      if (!signal.aborted) await runner.run(wish, took, signal)
      this.end(signal.aborted ? { status: "stopped" } : { status: "done" })
    } catch (error) {
      this.end(signal.aborted ? { status: "stopped" } : { status: "broken", message: error instanceof Error ? error.message : String(error) })
    }
  }

  private took(progress: BenchProgress) {
    const job = this.current!
    if (job.status !== "running") return
    const { left: _, ...rest } = job
    this.current = progress.kind === "log"
      ? { ...job, log: withOutput(job.log, progress.text) }
      : { ...rest, phases: beginPhase(job.phases, progress.name, Date.now()), ...(progress.left && { left: progress.left }) }
    this.sending ??= setTimeout(() => this.tell(), COLLECT_MS)
  }

  private end(how: Pick<BenchJob, "status" | "message">) {
    const { left: _, isStopping: __, ...job } = this.current!
    this.jobs.isReserved = false
    this.current = { ...job, ...how, phases: endLast(job.phases, Date.now()) }
    this.tell()
  }

  private tell() {
    clearTimeout(this.sending)
    this.sending = undefined
    this.send({ kind: "bench", job: this.current })
  }

  private async names(): Promise<string[]> {
    if (this.folder === undefined) return []
    return (await readdir(this.folder).catch(() => [])).filter((name) => name.endsWith(".json"))
  }
}

function entryOf(id: string, modified: number, text: string): BenchEntry[] {
  try {
    const { started, mode, rounds, played, isEnded = false, fingerprint, engines, scenes } = JSON.parse(text) as BenchFile
    return [{ id, modified, started, mode, rounds, played, isEnded, engines: engines.map(({ name }) => name), scenes: scenes.map(({ name }) => name), isNext: !isEnded && played > 0 && Boolean(fingerprint) }]
  } catch {
    // Some other file, or one that is just being written.
    return []
  }
}
