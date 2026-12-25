import { existsSync, globSync } from "node:fs"
import { join, relative, resolve } from "node:path"
import type { Outcome, RunStep } from "../protocol.ts"
import { type Engine, findEngine, prepare } from "../engines.ts"
import type { Report } from "../execute.ts"
import { messageOf } from "../failure.ts"
import { projectOf, readRun } from "../files.ts"
import { Gaps } from "../gaps.ts"
import { Supervised } from "../process.ts"
import { FileWatcher, type Source, sourceOf } from "./files.ts"
import { type Selected, Suite } from "./suite.ts"

export interface Entry {
  /** An absolute path. */
  file: string
  title: string
  report: Report
}

export type Cause = "start" | "save" | "key" | "viewer"

export interface Round {
  id: number
  cause: Cause
  /** Files whose change started it, relative to the project. */
  changed: string[]
  began: number
}

export type WatchEvent =
  | { kind: "round"; round: Round }
  | { kind: "build"; engine: string }
  | { kind: "built"; engine: string; ms: number; error?: string }
  | { kind: "queued"; tests: { file: string; title: string }[] }
  | { kind: "started"; file: string; title: string }
  | { kind: "step"; file: string; title: string; engine: string; step: RunStep }
  | { kind: "finished"; entry: Entry; before: Entry | undefined }
  | { kind: "problem"; text: string }
  | { kind: "log"; text: string }
  /** `broken` means that an engine could not be built or started, so nothing was played. */
  | { kind: "end"; round: Round; status: "done" | "stopped" | "broken"; ms: number }

export interface WatchOptions {
  engines: string[]
  /** The folder with tests. */
  from: string
  /** Parts of paths. */
  files: string[]
  name?: string | undefined
}

/** What is still to do. Saves add to it, and only a round that reached its end removes something. */
interface Todo {
  cause: Cause
  builds: Set<string>
  changed: Set<string>
  /** Test files to play before anything else. */
  files: Set<string>
  failed: boolean
  all: boolean
  /** Files are relative to the project. */
  only?: Selected[]
}

export const keyOf = ({ file, title }: { file: string; title: string }): string => `${file}\n${title}`
export const isGreen = (outcome: Outcome): boolean => outcome === "pass"

/** `known` is on the engine's list of unsupported tests: neither a pass nor a failure. */
export type Verdict = "bad" | "good" | "known"
const VERDICTS: Verdict[] = ["bad", "good", "known"]

/** Plays the tests that a change concerns. It decides what runs and when, and others show what it says. */
export class Watch {
  readonly engines: Engine[]
  readonly project: string
  readonly results = new Map<string, Entry>()
  /** Engines that cannot be played now, and why. */
  readonly broken = new Map<string, string>()
  readonly problems: string[] = []
  name: string | undefined
  /** Whether events of the kind `step` are wanted, from the next group of tests on. */
  hasSteps = false
  readonly #options: WatchOptions
  readonly #listeners = new Set<(event: WatchEvent) => void>()
  readonly #titles = new Map<string, string[]>()
  /** From the run files of an earlier session, until these tests have run in this one. */
  readonly #failedBefore: Map<string, Set<string>>
  readonly #prepared = new Set<string>()
  #gaps: Gaps
  #suite: Suite | undefined
  #watcher: FileWatcher | undefined
  #todo: Todo | undefined
  #last: Pick<Todo, "failed" | "all" | "only"> = { failed: false, all: true }
  #stop: AbortController | undefined
  #wake = () => {}
  #rounds = 0
  #closed = false
  #loop: Promise<void> | undefined

  constructor(options: WatchOptions) {
    this.#options = { ...options, from: resolve(options.from) }
    this.engines = [...new Set(options.engines)].map(findEngine)
    this.project = projectOf(this.#options.from)
    this.name = options.name
    this.#gaps = this.#readGaps(false)
    this.#failedBefore = this.#readFailures()
  }

  listen(listener: (event: WatchEvent) => void): () => void {
    this.#listeners.add(listener)
    return () => this.#listeners.delete(listener)
  }

  async start(): Promise<void> {
    this.#suite = await Suite.open(this.#options.from, this.engines.map(({ name }) => name))
    this.#watcher = new FileWatcher(this.#sources(), (paths) => this.#saved(paths))
    this.#add({ cause: "start", builds: new Set(this.engines.filter(({ build }) => build).map(({ name }) => name)), all: true })
    this.#loop = this.#work()
  }

  all(): void {
    this.#play({ failed: false, all: true })
  }

  failed(): void {
    this.#play({ failed: true, all: false })
  }

  again(): void {
    this.#play(this.#last)
  }

  /** Plays some files or tests, for the viewer, or all of them when none are chosen. */
  only(only: Selected[]): void {
    this.#play(only.length > 0 ? { failed: false, all: false, only } : { failed: false, all: true }, "viewer")
  }

  filter(name: string): void {
    this.name = name || undefined
    this.all()
  }

  stop(): void {
    this.#todo = undefined
    this.#stop?.abort()
  }

  async close(): Promise<void> {
    this.#closed = true
    this.#watcher?.close()
    this.stop()
    this.#wake()
    await this.#loop
    await this.#suite?.close()
  }

  verdictOf({ file, title, report }: Entry): Verdict {
    if (isGreen(report.outcome)) return "good"
    return this.#gaps.isKnown({ file, name: title, report }) ? "known" : "bad"
  }

  /** Nothing is wrong and something passed. */
  get isGood(): boolean {
    const verdicts = this.visible().map((entry) => this.verdictOf(entry))
    return this.broken.size === 0 && this.problems.length === 0 && verdicts.includes("good") && !verdicts.includes("bad")
  }

  /** The results that the filters select, broken tests first. */
  visible(): Entry[] {
    return [...this.results.values()]
      .filter(({ title }) => this.name === undefined || title.includes(this.name))
      .sort((a, b) => VERDICTS.indexOf(this.verdictOf(a)) - VERDICTS.indexOf(this.verdictOf(b)) || a.file.localeCompare(b.file))
  }

  #play(plan: Pick<Todo, "failed" | "all" | "only">, cause: Cause = "key"): void {
    this.#last = plan
    this.#todo = undefined
    this.#add({ cause, ...plan })
  }

  #tell(event: WatchEvent): void {
    for (const listener of this.#listeners) listener(event)
  }

  #add(more: Partial<Todo> & Pick<Todo, "cause">): void {
    const old = this.#todo
    this.#todo = {
      cause: more.cause,
      builds: new Set([...(old?.builds ?? []), ...this.#unbuilt, ...(more.builds ?? [])]),
      changed: new Set([...(old?.changed ?? []), ...(more.changed ?? [])]),
      files: new Set([...(old?.files ?? []), ...(more.files ?? [])]),
      failed: (old?.failed || more.failed) ?? false,
      all: (old?.all || more.all) ?? false,
      ...((more.only ?? old?.only) && { only: more.only ?? old!.only! }),
    }
    this.#stop?.abort()
    this.#wake()
  }

  /** Engines whose sources have changed since their last good build. */
  readonly #unbuilt = new Set<string>()

  #sources(): Source[] {
    const from = this.#options.from
    const tests: Source = { folder: from, deep: true, wants: (path) => /\.(expected|draft|json|schem|litematic|nbt|[cm]?[jt]sx?)$/.test(path) }
    return [tests, ...this.engines.flatMap(({ watch = [], cwd }) => watch.map((glob) => sourceOf(glob, cwd)))]
  }

  #saved(paths: Set<string>): void {
    const [tests, ...programs] = this.#sources()
    const files = new Set<string>()
    let all = false
    for (const path of paths) {
      if (!path.startsWith(`${tests!.folder}/`) || !tests!.wants(path)) continue
      const file = path.replace(/\.(expected|draft)$/, ".test.ts")
      // Any test may import another file.
      if (file.endsWith(".test.ts")) files.add(file)
      else all = true
    }
    const builds = new Set(
      this.engines.filter(({ build, watch = [], cwd }) => build && watch.some((glob) => [...paths].some(sourceOf(glob, cwd).wants))).map(({ name }) => name),
    )
    // A program without a build command is started again as it is.
    const replaced = this.engines.filter(({ build, watch = [], cwd }) => !build && watch.some((glob) => [...paths].some(sourceOf(glob, cwd).wants)))
    if (replaced.length) this.#suite!.renew(replaced.map(({ name }) => name))
    if (!programs.length && !files.size && !all) return
    this.#suite!.changed(paths)
    this.#add({ cause: "save", changed: new Set([...paths].map((path) => relative(this.project, path))), files, builds, all: all || builds.size > 0 || replaced.length > 0 })
  }

  async #work(): Promise<void> {
    while (!this.#closed) {
      const todo = this.#todo
      if (!todo) {
        await new Promise<void>((wake) => (this.#wake = wake))
        continue
      }
      const stop = (this.#stop = new AbortController())
      const round: Round = { id: ++this.#rounds, cause: todo.cause, changed: [...todo.changed], began: Date.now() }
      this.problems.length = 0
      this.#tell({ kind: "round", round })
      let isBroken = false
      try {
        isBroken = !(await this.#build(todo.builds, stop.signal))
        if (!isBroken) await this.#playTodo(todo, stop.signal)
      } catch (error) {
        this.#problem(messageOf(error))
      }
      const status = stop.signal.aborted ? "stopped" : isBroken ? "broken" : "done"
      if (status !== "stopped" && this.#todo === todo) this.#todo = undefined
      this.#stop = undefined
      this.#tell({ kind: "end", round, status, ms: Date.now() - round.began })
    }
  }

  /** False when an engine cannot be started. Then nothing is played, because the results would be from an old program. */
  async #build(names: Set<string>, signal: AbortSignal): Promise<boolean> {
    for (const name of names) this.#unbuilt.add(name)
    for (const engine of this.engines) {
      if (signal.aborted) return true
      let error: string | undefined
      if (this.#unbuilt.has(engine.name)) {
        const began = Date.now()
        this.#tell({ kind: "build", engine: engine.name })
        error = await runBuild(engine, signal)
        if (signal.aborted) return true
        if (error === undefined) {
          this.#unbuilt.delete(engine.name)
          // The next round takes over what this one has not finished, and the build is done.
          names.delete(engine.name)
          this.#suite!.renew([engine.name])
        }
        this.#tell({ kind: "built", engine: engine.name, ms: Date.now() - began, ...(error !== undefined && { error }) })
      }
      if (error === undefined && !this.#prepared.has(engine.name)) {
        await prepare(engine).then(
          () => this.#prepared.add(engine.name),
          (reason: unknown) => (error = messageOf(reason)),
        )
      }
      if (error === undefined) this.broken.delete(engine.name)
      else this.broken.set(engine.name, error)
    }
    return this.broken.size === 0
  }

  async #playTodo(todo: Todo, signal: AbortSignal): Promise<void> {
    const isWhole = todo.all && this.#options.files.length === 0 && this.name === undefined
    this.#gaps = this.#readGaps(isWhole)
    await this.#playInOrder(todo, signal)
    if (signal.aborted) return
    const finished = this.visible().map(({ file, title, report }) => ({ file, name: title, report }))
    for (const problem of this.#gaps.problems(finished)) this.#problem(problem)
  }

  /** What changed comes first, then what failed last time, then the rest. */
  async #playInOrder(todo: Todo, signal: AbortSignal): Promise<void> {
    const files = await this.#suite!.files(this.#options.files)
    this.#forget(files)
    const done = new Set<string>()
    const play = (selected: Selected[]) => this.#playSome(selected, done, signal)
    const changed = files.filter((file) => todo.files.has(file))
    for (const file of changed) this.#titles.delete(file)
    await play(changed.map((file) => ({ file })))
    if (todo.only) {
      await play(todo.only.flatMap(({ file, titles }) => {
        const wanted = files.find((path) => relative(this.project, path) === file)
        return wanted ? [{ file: wanted, ...(titles && { titles }) }] : []
      }))
    }
    if (!todo.failed && !todo.all) return
    await play(files.flatMap((file) => this.#some(file, this.#failuresIn(file), done)))
    if (!todo.all) return
    await play(files.flatMap((file) => (this.#titles.has(file) ? this.#some(file, this.#titles.get(file)!, done) : [{ file }])))
  }

  #some(file: string, titles: string[], done: Set<string>): Selected[] {
    const left = titles.filter((title) => (this.name === undefined || title.includes(this.name)) && !done.has(keyOf({ file, title })))
    return left.length ? [{ file, titles: left }] : []
  }

  #failuresIn(file: string): string[] {
    const now = [...this.results.values()].filter((entry) => entry.file === file && this.verdictOf(entry) === "bad")
    return [...new Set([...now.map(({ title }) => title), ...(this.#failedBefore.get(file) ?? [])])]
  }

  #playSome(selected: Selected[], done: Set<string>, signal: AbortSignal): Promise<void> {
    this.#suite!.hasSteps = this.hasSteps
    return this.#suite!.play(
      selected,
      this.name,
      {
        collected: (file, titles, chosen) => {
          this.#titles.set(file, titles)
          for (const title of this.#failedBefore.get(file) ?? []) if (!titles.includes(title)) this.#failedBefore.get(file)!.delete(title)
          for (const [key, entry] of this.results) if (entry.file === file && !titles.includes(entry.title)) this.results.delete(key)
          this.#tell({ kind: "queued", tests: chosen.map((title) => ({ file, title })) })
        },
        started: (file, title) => this.#tell({ kind: "started", file, title }),
        step: (file, title, engine, step) => this.#tell({ kind: "step", file, title, engine, step }),
        finished: (file, title, report) => {
          const entry: Entry = { file, title, report }
          const key = keyOf(entry)
          const before = this.results.get(key)
          this.results.set(key, entry)
          this.#failedBefore.get(file)?.delete(title)
          done.add(key)
          this.#tell({ kind: "finished", entry, before })
        },
        problem: (text) => this.#problem(text),
        log: (text) => this.#tell({ kind: "log", text }),
      },
      signal,
    )
  }

  #problem(text: string): void {
    if (this.problems.includes(text)) return
    this.problems.push(text)
    this.#tell({ kind: "problem", text })
  }

  #forget(files: string[]): void {
    const present = new Set(files)
    for (const [key, { file }] of this.results) if (!present.has(file)) this.results.delete(key)
    for (const file of this.#titles.keys()) if (!present.has(file)) this.#titles.delete(file)
  }

  /** Read again for each round, because taking a test off the list is a part of the work. */
  #readGaps(isWhole: boolean): Gaps {
    return new Gaps(this.engines.map(({ name }) => name), this.#options.from, isWhole)
  }

  #readFailures(): Map<string, Set<string>> {
    const failures = new Map<string, Set<string>>()
    for (const { name } of this.engines) {
      for (const path of globSync(join(this.project, `.mpt/runs/**/*.${name}.json`))) {
        try {
          const { outcome, test } = readRun(path)
          if (["pass", "explored", "recorded"].includes(outcome)) continue
          const file = resolve(this.project, test.file)
          if (this.#gaps.isKnown({ file, name: test.name, report: { outcome, engine: name, runFile: path } })) continue
          if (!failures.has(file)) failures.set(file, new Set())
          failures.get(file)!.add(this.engines.length > 1 ? `${test.name} [${name}]` : test.name)
        } catch {
          // A run file that cannot be read only loses its place in the order.
        }
      }
    }
    return failures
  }
}

async function runBuild({ name, build, cwd }: Engine, signal: AbortSignal): Promise<string | undefined> {
  if (!existsSync(cwd)) return `cannot build ${name}: ${cwd} does not exist`
  const process = new Supervised({ command: build!, cwd })
  process.logOutput()
  const stop = () => void process.stop()
  signal.addEventListener("abort", stop)
  if (signal.aborted) stop()
  try {
    const code = await process.exited
    await process.stop()
    await process.closed
    return code === "0" ? undefined : process.log.join("\n").trim() || `${build!.join(" ")} exited with ${code}`
  } finally {
    signal.removeEventListener("abort", stop)
  }
}
