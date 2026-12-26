import { statSync } from "node:fs"
import { resolve } from "node:path"
import type { RunFile } from "../protocol.ts"
import type { Engine } from "../engines.ts"
import { type Report, save } from "../execute.ts"
import { Failure, messageOf } from "../failure.ts"
import { DEFAULT_TIMEOUT, emptyRunFile, openRun, type Run } from "../run.ts"
import type { Session } from "../session.ts"
import { Sessions } from "../sessions.ts"
import type { Script, Step } from "./script.ts"

/** A slow server is no broken one, so a long wait may take this long for every tick. */
const SLOWEST_TICK = 2_000

/** One engine that plays a script, all of it or step by step. */
export class Side {
  readonly engine: Engine
  file: RunFile
  /** Why this engine stopped. It stays that way until the script is played again. */
  trouble: string | undefined
  report: Report | undefined
  #run: Run | undefined
  #session: Session | undefined
  #programTime: number | undefined
  readonly #test: RunFile["test"]
  readonly #project: string
  readonly #sessions: Sessions

  constructor(engine: Engine, test: RunFile["test"], project: string, sessions = new Sessions()) {
    this.engine = engine
    this.#test = test
    this.#project = project
    this.#sessions = sessions
    this.file = this.#emptyFile()
  }

  /** Plays the script from an empty world. */
  async play(script: Script, { saved = true, test = this.#test } = {}): Promise<void> {
    this.#run = undefined
    this.#session = undefined
    this.trouble = undefined
    this.file = this.#emptyFile(test)
    try {
      const session = await this.#sessions.get(this.engine, script.players, script.room)
      this.#session = session
      this.#programTime ??= this.#modified()
      this.file = emptyRunFile(test, session.hello)
      const run = await openRun(session, this.file, { players: script.players, ...(script.room && { room: script.room }) })
      this.#run = run
      await run.limit(DEFAULT_TIMEOUT, async () => {
        await run.begin()
        run.place(script.scene)
        await run.setUp()
      })
      this.#notice(run.failure)
      for (const step of script.steps) await this.#apply(run, step)
    } catch (error) {
      this.#notice(error)
    }
    if (saved) this.#save()
  }

  /** Does one more step. Returns false if an `until` waited in vain. */
  async apply(step: Step): Promise<boolean> {
    if (!this.#run || this.trouble) return true
    const met = await this.#apply(this.#run, step)
    this.#save()
    return met
  }

  /** Copies the recording of a server that makes one. Nothing can be applied after it. */
  async keepRecording(path: string): Promise<void> {
    if (!this.#session) throw new Failure("error", this.trouble ?? "nothing was played")
    this.#run = undefined
    await this.#session.keepRecording(path)
  }

  view(player: string): Map<string, string> {
    return this.#run?.view(player) ?? new Map()
  }

  /** The server program changed since it was started, so it does not show the latest code. */
  get outdated(): boolean {
    return this.#programTime !== undefined && this.#modified() !== this.#programTime
  }

  async restart(): Promise<void> {
    this.#programTime = undefined
    await this.#sessions.restart(this.engine).catch(() => {})
  }

  close(): Promise<void> {
    return this.#sessions.close()
  }

  async #apply(run: Run, step: Step): Promise<boolean> {
    let met = true
    if (this.trouble) return met
    const patience = step.kind === "step" ? Math.max(DEFAULT_TIMEOUT, step.ticks * SLOWEST_TICK) : DEFAULT_TIMEOUT
    await run.limit(patience, async () => {
      if (step.kind === "act") await run.act(step.player, step.action)
      else if (step.kind === "step") await run.step(step.ticks)
      else met = await run.tryUntil(step.blocks, step.max)
    })
    this.#notice(run.failure)
    return met
  }

  #notice(failure: unknown): void {
    if (!failure) return
    this.trouble = messageOf(failure)
    this.file.outcome = failure instanceof Failure ? failure.outcome : "error"
  }

  #save(): void {
    if (this.trouble) this.file.reason = this.trouble
    this.report = save({ file: this.file }, this.engine.name, { project: this.#project })
  }

  #emptyFile(test = this.#test): RunFile {
    return emptyRunFile(test, {
      protocol: 0,
      engine: this.engine.name,
      engineVersion: "unknown",
      minecraft: "unknown",
      capabilities: [],
      extensions: [],
    })
  }

  #modified(): number | undefined {
    const program = this.engine.server[0]!
    if (!program.includes("/")) return undefined
    return statSync(resolve(this.engine.cwd, program), { throwIfNoEntry: false })?.mtimeMs
  }
}
