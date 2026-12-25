import { type FSWatcher, watch, writeFileSync } from "node:fs"
import { mkdir, readdir, readFile, stat } from "node:fs/promises"
import { join, sep } from "node:path"
import type { RunEntry, RunSummary } from "../shared/api.ts"
import { BrokenRunFile, NotARunFile, parseRunFile, summarize } from "../shared/run-file.ts"

export const COLLECT_MS = 100

export class Runs {
  readonly folder: string
  private known = new Map<string, Known>()
  private loading: Promise<void> | undefined
  private readonly memory: string | undefined
  private watcher: FSWatcher | undefined

  /** `memory` is a file that keeps the summaries, so that a new viewer starts fast and also knows what has changed. */
  constructor(folder: string, memory?: string) {
    this.folder = folder
    this.memory = memory
  }

  /** Newest first. */
  async list(): Promise<RunEntry[]> {
    const names = await readdir(this.folder, { recursive: true }).catch(() => [])
    let isNew = false
    const files = names.filter((name) => name.endsWith(".json"))
    const next: typeof this.known = new Map()
    await (this.loading ??= remembered(this.memory).then((known) => void (this.known = known)))
    await Promise.all(files.map(async (name) => {
      const path = join(this.folder, name)
      const info = await stat(path).catch(() => undefined)
      if (!info?.isFile()) return
      const stamp = `${info.mtimeMs} ${info.size}`
      const id = name.replaceAll(sep, "/")
      const before = this.known.get(id)
      if (before?.stamp === stamp) return next.set(id, before)
      const entry = await read(path, id, info.mtimeMs)
      next.set(id, { stamp, entry: since(entry, before) })
      isNew = true
    }))
    this.known = next
    if (isNew) this.remember()
    return [...next.values()].flatMap(({ entry }) => entry ?? []).sort((a, b) => b.modified - a.modified || a.id.localeCompare(b.id))
  }

  /** Only files that `list` found can be read, so an id can never lead out of the folder. */
  async read(id: string): Promise<string | undefined> {
    if (!this.known.has(id)) await this.list()
    if (!this.known.get(id)?.entry) return undefined
    return readFile(join(this.folder, id), "utf8").catch(() => undefined)
  }

  /** Tells about changes soon, and again and again while a file does not stop changing. */
  async watch(changed: () => void): Promise<void> {
    await mkdir(this.folder, { recursive: true })
    let timer: NodeJS.Timeout | undefined
    this.watcher = watch(this.folder, { recursive: true }, () => {
      timer ??= setTimeout(() => {
        timer = undefined
        changed()
      }, COLLECT_MS)
    })
  }

  private saving: NodeJS.Timeout | undefined

  private remember() {
    if (this.memory) this.saving ??= setTimeout(() => this.save(), REMEMBER_MS)
  }

  private save() {
    clearTimeout(this.saving)
    this.saving = undefined
    try {
      writeFileSync(this.memory!, JSON.stringify({ version: MEMORY_VERSION, runs: Object.fromEntries(this.known) }))
    } catch {
      // The next viewer only starts slower without it.
    }
  }

  close() {
    this.watcher?.close()
    if (this.saving) this.save()
  }
}

interface Known {
  stamp: string
  entry: RunEntry | undefined
}

const REMEMBER_MS = 2000
/** Goes up when `RunSummary` changes, because the memory holds old ones. */
const MEMORY_VERSION = 1

/** Remembers what the run before had, when that was something else. */
function since(entry: RunEntry | undefined, old: Known | undefined): RunEntry | undefined {
  if (!entry || "broken" in entry || !old?.entry || "broken" in old.entry || old.entry.outcome === entry.outcome) return entry
  return { ...entry, before: old.entry.outcome }
}

async function remembered(path: string | undefined): Promise<Map<string, Known>> {
  try {
    const { version, runs } = JSON.parse(await readFile(path!, "utf8")) as { version: number; runs: Record<string, Known> }
    const known = Object.entries(version === MEMORY_VERSION ? runs : {})
    return new Map(known.every(([id, each]) => isKnown(id, each)) ? known : [])
  } catch {
    return new Map()
  }
}

/** One wrong entry would break every list of runs until somebody deletes the file. */
function isKnown(id: string, known: Partial<Known> | null): boolean {
  if (typeof known?.stamp !== "string") return false
  if (known.entry === undefined) return true
  const entry = known.entry as Partial<RunSummary & { id: string; modified: number; broken: string }> | null
  if (entry?.id !== id || typeof entry.modified !== "number") return false
  if (typeof entry.broken === "string") return true
  return [entry.file, entry.name, entry.engine, entry.outcome].every((each) => typeof each === "string") && Array.isArray(entry.blocks)
}

async function read(path: string, id: string, modified: number): Promise<RunEntry | undefined> {
  const text = await readFile(path, "utf8").catch(() => undefined)
  if (text === undefined) return undefined
  try {
    return { id, modified, ...summarize(parseRunFile(text)) }
  } catch (error) {
    if (error instanceof NotARunFile) return undefined
    if (!(error instanceof BrokenRunFile)) throw error
    return { id, modified, broken: error.message }
  }
}
