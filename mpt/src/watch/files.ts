import { type Dirent, type FSWatcher, readdirSync, statSync, watch } from "node:fs"
import { dirname, join, matchesGlob, resolve } from "node:path"

/** One save is often several events, and "save all" is several files. */
const QUIET = 40
const LONGEST_WAIT = 400

const SKIPPED = new Set(["node_modules", ".git"])

export interface Source {
  folder: string
  deep: boolean
  wants(path: string): boolean
}

/** The folder to watch for a glob is the part before its first pattern. */
export function sourceOf(glob: string, cwd: string): Source {
  const pattern = resolve(cwd, glob)
  const fixed = pattern.split("/")
  const index = fixed.findIndex((part) => /[*?[{]/.test(part))
  const deep = index >= 0
  return { folder: deep ? fixed.slice(0, index).join("/") : dirname(pattern), deep, wants: (path) => matchesGlob(path, pattern) }
}

/** Tells which files have changed, once for many saves in a short time. */
export class FileWatcher {
  readonly #changed: (paths: Set<string>) => void
  readonly #sources: Source[]
  // Folders and not files, because an editor may replace a file, and its watcher would stay with the old one.
  readonly #folders = new Map<string, FSWatcher>()
  #waiting = new Set<string>()
  #timer: NodeJS.Timeout | undefined
  #since = 0

  constructor(sources: Source[], changed: (paths: Set<string>) => void) {
    this.#sources = sources
    this.#changed = changed
    for (const { folder, deep } of sources) this.#add(folder, deep, false)
  }

  close(): void {
    clearTimeout(this.#timer)
    for (const watcher of this.#folders.values()) watcher.close()
    this.#folders.clear()
  }

  #add(folder: string, deep: boolean, isNew: boolean): void {
    let entries: Dirent[]
    try {
      if (!this.#folders.has(folder)) {
        const watcher = watch(folder, (_, name) => name && this.#event(join(folder, name), deep))
        watcher.on("error", () => this.#remove(folder))
        this.#folders.set(folder, watcher)
      }
      entries = readdirSync(folder, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      const path = join(folder, entry.name)
      if (entry.isDirectory()) {
        if (deep && !SKIPPED.has(entry.name)) this.#add(path, true, isNew)
      } else if (isNew) this.#event(path, false)
    }
  }

  #remove(folder: string): void {
    this.#folders.get(folder)?.close()
    this.#folders.delete(folder)
  }

  #event(path: string, deep: boolean): void {
    if (this.#sources.some((source) => source.wants(path))) {
      if (this.#waiting.size === 0) this.#since = Date.now()
      this.#waiting.add(path)
      this.#wait()
    } else if (deep && !SKIPPED.has(path.split("/").at(-1)!)) {
      // A folder may have been replaced by another one with the same name.
      if (this.#folders.has(path)) this.#remove(path)
      this.#add(path, true, true)
    }
  }

  #wait(): void {
    clearTimeout(this.#timer)
    this.#timer = setTimeout(() => this.#tell(), Math.min(QUIET, Math.max(0, this.#since + LONGEST_WAIT - Date.now())))
  }

  #tell(): void {
    // Many programs empty a file before they write it, and on a busy machine that takes a while.
    if (Date.now() < this.#since + LONGEST_WAIT && [...this.#waiting].some(isEmpty)) return this.#wait()
    const paths = this.#waiting
    this.#waiting = new Set()
    this.#changed(paths)
  }
}

function isEmpty(path: string): boolean {
  return statSync(path, { throwIfNoEntry: false })?.size === 0
}
