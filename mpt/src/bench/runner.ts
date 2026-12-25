import { spawn } from "node:child_process"
import { existsSync } from "node:fs"
import { join, resolve } from "node:path"
import { createInterface } from "node:readline"
import { loadEngines } from "../engines.ts"
import { type Need, needOf } from "../needs.ts"
import { MACHINE_LOCK } from "./lock.ts"
import { PACKAGE } from "../paths.ts"
import { Supervised } from "../process.ts"

export type BenchProgress =
  /** `left` says how long the rest takes. */
  | { kind: "phase"; name: string; left?: string }
  | { kind: "log"; text: string }

export type WorkerMessage = Extract<BenchProgress, { kind: "phase" }> | { kind: "problem"; message: string }

export interface BenchWish {
  engines: string[]
  /** Whole names of scenes. */
  scenes: string[]
  rounds: number
}

/** Measures servers for the page, in the same way as `just mpt-bench`. */
export class BenchRunner {
  readonly #repository = resolve(PACKAGE, "..")
  readonly #worker: string

  constructor(worker = join(import.meta.dirname, "worker.ts")) {
    this.#worker = worker
  }

  /** What stands between each server and its first round. It may be another program than the one that tests use. */
  needs(): Record<string, Need> {
    return Object.fromEntries([...loadEngines().values()].filter(({ internal }) => !internal).map((engine) => [engine.name, needOf({ ...engine, ...engine.measured })]))
  }

  isMachineTaken(): Promise<boolean> {
    return new Promise((done) => {
      const look = spawn("flock", ["-n", MACHINE_LOCK, "true"], { stdio: "ignore" })
      look.once("error", () => done(false)).once("exit", (code) => done(code === 1))
    })
  }

  /** Ends when everything was measured. Fails with one sentence for people. `"continue"` goes on with the newest stopped run. */
  async run(wish: BenchWish | "continue", onProgress: (progress: BenchProgress) => void, signal: AbortSignal): Promise<void> {
    const request = wish === "continue" ? wish : { engines: wish.engines, names: wish.scenes, rounds: wish.rounds, files: [], full: false }
    const queue = join(this.#repository, ".blood/dev")
    const command = [process.execPath, this.#worker, JSON.stringify(request)]
    if (existsSync(queue)) onProgress({ kind: "phase", name: "Waiting for its turn, other heavy commands go first" })
    const worker = new Supervised({
      command: existsSync(queue) ? [queue, "queue", "mpt-bench", ...command] : command,
      cwd: this.#repository,
      onOutput: (text) => onProgress({ kind: "log", text }),
    })
    const stop = () => void worker.stop().catch(() => {})
    signal.addEventListener("abort", stop)
    let problem: string | undefined
    createInterface({ input: worker.stdout }).on("line", (line) => {
      const message = parse(line)
      if (message?.kind === "problem") problem = message.message
      else onProgress(message ?? { kind: "log", text: `${line}\n` })
    })
    try {
      const code = await worker.exited
      await worker.stop()
      await worker.closed
      if (!signal.aborted && code !== "0") throw new Error(problem ?? "The benchmark broke. The output says why.")
    } finally {
      signal.removeEventListener("abort", stop)
    }
  }
}

function parse(line: string): WorkerMessage | undefined {
  try {
    const message = JSON.parse(line) as WorkerMessage
    return message.kind === "phase" || message.kind === "problem" ? message : undefined
  } catch {
    return undefined
  }
}
