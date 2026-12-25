import { mkdir, readdir, readFile, stat } from "node:fs/promises"
import { type FSWatcher, watch } from "node:fs"
import { join } from "node:path"
import { entryOf, parseTerrain, type TerrainEntry } from "../shared/terrain.ts"
import { COLLECT_MS } from "./runs.ts"

/** The chunks that `mpt worldgen` saved. */
export class Terrain {
  private readonly folder: string
  private known = new Map<string, { stamp: string; entry: TerrainEntry | undefined }>()
  private watcher: FSWatcher | undefined

  constructor(folder: string) {
    this.folder = folder
  }

  /** Newest first. */
  async list(): Promise<TerrainEntry[]> {
    const names = await readdir(this.folder).catch(() => [])
    const next: typeof this.known = new Map()
    for (const id of names.filter((name) => name.endsWith(".json"))) {
      const path = join(this.folder, id)
      const info = await stat(path).catch(() => undefined)
      if (!info?.isFile()) continue
      const stamp = `${info.mtimeMs} ${info.size}`
      const before = this.known.get(id)
      if (before?.stamp === stamp) {
        next.set(id, before)
        continue
      }
      const saved = parseTerrain(await readFile(path, "utf8").catch(() => ""))
      next.set(id, { stamp, entry: saved && entryOf(id, saved) })
    }
    this.known = next
    return [...next.values()].flatMap(({ entry }) => entry ?? []).sort((a, b) => b.made - a.made)
  }

  /** Only files that `list` found can be read, so an id can never lead out of the folder. */
  async read(id: string): Promise<string | undefined> {
    if (!this.known.has(id)) await this.list()
    return this.known.get(id)?.entry && readFile(join(this.folder, id), "utf8").catch(() => undefined)
  }

  async watch(changed: () => void): Promise<void> {
    await mkdir(this.folder, { recursive: true })
    let timer: NodeJS.Timeout | undefined
    this.watcher = watch(this.folder, () => {
      timer ??= setTimeout(() => {
        timer = undefined
        changed()
      }, COLLECT_MS)
    })
  }

  close() {
    this.watcher?.close()
  }
}
