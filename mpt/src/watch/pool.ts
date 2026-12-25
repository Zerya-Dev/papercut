import { type ChildProcess, fork } from "node:child_process"
import { once } from "node:events"
import { fileURLToPath } from "node:url"
import type { PoolRunnerInitializer, PoolWorker } from "vitest/node"
import { type Engine, hasEarlyPlayer } from "../engines.ts"
import type { EarlyPlayer } from "./entry.ts"

const ENTRY = fileURLToPath(new URL("entry.ts", import.meta.url))

/** Sent to a worker between two runs: these engines have a new program. */
export interface Renew {
  mptRenew: string[]
}

/** Sent to a worker that was started before Vitest knew its environment. */
export interface Environment {
  mptEnvironment: NodeJS.ProcessEnv
}

/**
 * Vitest ends its workers after every run, and the warm servers inside them would end as well. This pool gives the same
 * process to the next run instead.
 */
export class WarmPool implements PoolRunnerInitializer {
  readonly name = "mpt-warm"
  readonly #size: number
  readonly #idle: ChildProcess[] = []
  readonly #early = new Set<ChildProcess>()
  /** Vitest ends a run without waiting for its workers, and a run that begins too early would get other ones. */
  readonly #used = new Set<Promise<void>>()
  readonly #all = new Set<ChildProcess>()

  /** `size` is the most workers that wait for the next run. */
  constructor(size = 1) {
    this.#size = size
  }

  /** Starts all workers now, each with the test players of this engine if it can, while Vitest is still loading. */
  startEarly(engine: Engine): void {
    const player: EarlyPlayer = { engine: engine.name, command: engine.player, cwd: engine.cwd }
    const early = hasEarlyPlayer(engine) && { MPT_EARLY_PLAYER: JSON.stringify(player) }
    for (let index = 0; index < this.#size; index++) {
      const child = this.#fork({ ...process.env, ...early }, [])
      this.#early.add(child)
      this.#idle.push(child)
    }
  }

  createPoolWorker: PoolRunnerInitializer["createPoolWorker"] = ({ env, execArgv, project }) => {
    const { outputStream, errorStream } = project.vitest.logger
    let process: ChildProcess | undefined
    let finished = false
    let giveBack = () => {}
    const died = (code: number | null, signal: string | null) => {
      if (process!.listenerCount("error")) process!.emit("error", new Error(`the worker ended with ${signal ?? code}`))
    }
    const worker: PoolWorker = {
      name: this.name,
      cacheFs: true,
      // Vitest never ends a stop when it hears of an `exit` during it, and then no other run begins. See `died`.
      on: (event, callback) => void (event !== "exit" && process!.on(event, callback)),
      off: (event, callback) => void process?.off(event, callback),
      send: (message) => {
        if (message.type === "stop") finished = true
        if (process?.connected) process.send(message)
      },
      deserialize: (data) => data,
      start: async () => {
        process = this.#take(env) ?? this.#fork(env, execArgv)
        if (process.stdout!.listenerCount("data") === 0) {
          process.stdout!.pipe(outputStream, { end: false })
          process.stderr!.pipe(errorStream, { end: false })
        }
        const returned = new Promise<void>((resolve) => (giveBack = resolve))
        this.#used.add(returned)
        void returned.then(() => this.#used.delete(returned))
        process.once("exit", giveBack)
        process.once("exit", died)
      },
      stop: async () => {
        const used = process!
        used.removeAllListeners("message")
        used.off("exit", giveBack)
        used.off("exit", died)
        if (finished && used.connected && this.#idle.length < this.#size) this.#idle.push(used)
        else await end(used)
        giveBack()
      },
    }
    return worker
  }

  /** The next run starts these engines from their programs as they are then. */
  renew(engines: string[]): void {
    for (const idle of this.#idle) if (idle.connected) idle.send({ mptRenew: engines } satisfies Renew)
  }

  /** Resolves when the workers of the last run are free or gone. */
  get returned(): Promise<unknown> {
    return Promise.all(this.#used)
  }

  async close(): Promise<void> {
    this.#idle.length = 0
    await Promise.all([...this.#all].map(end))
  }

  #take(env: Partial<NodeJS.ProcessEnv>): ChildProcess | undefined {
    let idle = this.#idle.shift()
    while (idle && !idle.connected) idle = this.#idle.shift()
    if (idle && this.#early.delete(idle)) idle.send({ mptEnvironment: env as NodeJS.ProcessEnv } satisfies Environment)
    return idle
  }

  #fork(env: Partial<NodeJS.ProcessEnv>, execArgv: string[]): ChildProcess {
    const child = fork(ENTRY, [], { env: env as NodeJS.ProcessEnv, execArgv, stdio: "pipe", serialization: "advanced" })
    child.setMaxListeners(0)
    this.#all.add(child)
    child.once("exit", () => this.#all.delete(child))
    return child
  }
}

const KILL_AFTER = 1_000

async function end(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) return
  const exited = once(child, "exit")
  child.kill()
  const timer = setTimeout(() => child.kill("SIGKILL"), KILL_AFTER)
  await exited
  clearTimeout(timer)
}
