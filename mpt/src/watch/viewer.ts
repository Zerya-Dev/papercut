import { join, relative } from "node:path"
import { Captures } from "../captures.ts"
import { Runner, type RunProgress } from "../runner.ts"
import type { Selected } from "./suite.ts"
import type { Watch, WatchEvent } from "./watch.ts"

interface ShownJob {
  progress(progress: RunProgress): void
  end(status: "done" | "stopped" | "broken", message?: string): void
}

export interface Request {
  engine: string
  file?: string
  name?: string
  tests?: { file: string; name: string }[]
}

/** What `mpt/viewer` offers. It is loaded only when somebody wants to see it. */
export interface ViewerModule {
  startViewer(options: { runs: string; runner: unknown; packets: Captures; project: string }): Promise<{ url: string; show(request: Request, stop: () => void): ShownJob; close(): Promise<void> }>
}

/**
 * Shows every round of the watch as a job of the viewer, and lets the page start rounds on the same servers. A job has
 * one engine, so with several of them the page follows the first one and gets the others through their run files.
 */
export async function openViewer(watch: Watch, from: string): Promise<{ url: string; close(): Promise<void> }> {
  const { startViewer } = (await import(new URL("../../viewer/server/start.ts", import.meta.url).href)) as ViewerModule
  const engine = watch.engines[0]!.name
  const suffix = watch.engines.length > 1 ? ` [${engine}]` : ""
  const lister = new Runner(from)
  const progressOf = (event: WatchEvent): RunProgress | undefined => {
    const ref = (file: string, title: string) => ({ file: relative(watch.project, file), name: title.slice(0, title.length - suffix.length) })
    const isShown = (title: string) => title.endsWith(suffix)
    switch (event.kind) {
      case "build":
        return { kind: "phase", name: `Building ${event.engine}` }
      case "built":
        return { kind: "log", text: `${event.error ?? `built ${event.engine} in ${(event.ms / 1000).toFixed(1)} s`}\n` }
      case "queued":
        return { kind: "queued", tests: event.tests.filter(({ title }) => isShown(title)).map(({ file, title }) => ref(file, title)) }
      case "started":
        return isShown(event.title) ? { kind: "started", test: ref(event.file, event.title) } : undefined
      case "step":
        return isShown(event.title) ? { kind: "step", test: ref(event.file, event.title), engine: event.engine, step: event.step } : undefined
      case "finished": {
        const { file, title, report } = event.entry
        if (!isShown(title)) return undefined
        return { kind: "finished", test: ref(file, title), outcome: report.outcome, ...(report.reason && { reason: report.reason }) }
      }
      case "problem":
      case "log":
        return { kind: "log", text: `${event.text}\n` }
      default:
        return undefined
    }
  }

  watch.hasSteps = true
  let job: ShownJob | undefined
  /** The page already follows a round that it asked for. */
  let asked = false
  const viewer = await startViewer({
    runs: join(watch.project, ".mpt"),
    packets: new Captures({ project: watch.project }),
    project: watch.project,
    runner: {
      list: async () => ({ ...(await lister.list()), engines: watch.engines.map(({ name }) => name) }),
      source: (file: string) => lister.source(file),
      run: (request: Request, signal: AbortSignal) => {
        asked = true
        return follow(watch, () => watch.only(selected(request, suffix)), progressOf, signal)
      },
    },
  })
  watch.listen((event) => {
    if (event.kind === "round") {
      const isAsked = asked && event.round.cause === "viewer"
      if (isAsked) asked = false
      job = isAsked ? undefined : viewer.show({ engine }, () => watch.stop())
      return
    }
    if (event.kind === "end") return job?.end(event.status, watch.broken.size ? [...watch.broken.values()].join("\n") : undefined)
    const progress = progressOf(event)
    if (progress) job?.progress(progress)
  })
  return viewer
}

function selected({ file, name, tests }: Request, suffix: string): Selected[] {
  if (tests) return [...Map.groupBy(tests, (test) => test.file)].map(([path, inside]) => ({ file: path, titles: inside.map((test) => test.name + suffix) }))
  return file === undefined ? [] : [{ file, ...(name !== undefined && { titles: [name + suffix] }) }]
}

/** Asks for a round and passes on what happens in it. */
async function* follow(
  watch: Watch,
  start: () => void,
  progressOf: (event: WatchEvent) => RunProgress | undefined,
  signal: AbortSignal,
): AsyncGenerator<RunProgress> {
  const ready: RunProgress[] = []
  let ended = false
  let id: number | undefined
  let wake = () => {}
  const unlisten = watch.listen((event) => {
    if (event.kind === "round" && event.round.cause === "viewer") id ??= event.round.id
    if (id === undefined) return
    if (event.kind === "end" && event.round.id === id) ended = true
    const progress = ended ? undefined : progressOf(event)
    if (progress) ready.push(progress)
    wake()
  })
  const stop = () => watch.stop()
  signal.addEventListener("abort", stop)
  try {
    start()
    while (true) {
      yield* ready.splice(0)
      if (ended && ready.length === 0) break
      await new Promise<void>((resolve) => {
        wake = resolve
        if (ready.length || ended) resolve()
      })
    }
    if (watch.broken.size) throw new Error([...watch.broken.values()].join("\n"))
  } finally {
    signal.removeEventListener("abort", stop)
    unlisten()
  }
}
