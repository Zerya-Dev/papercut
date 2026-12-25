import { existsSync, globSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { gunzipSync, gzipSync } from "node:zlib"
import { type Compound, type Tag, compound, find, get, linesOf, placesOf, readTag, writeTag } from "./nbt.ts"
import { type Packing, RegionFile } from "./region.ts"

export * from "./nbt.ts"
export { type Packing, RegionFile } from "./region.ts"

const OVERWORLD = "dimensions/minecraft/overworld"
type Kind = "region" | "entities" | "poi"

/** The files of a world in the format of vanilla. Only look at them or change them while they are not being written. */
export class SavedWorld {
  readonly folder: string

  constructor(folder: string) {
    this.folder = folder
  }

  files(pattern = "**/*"): string[] {
    return globSync(pattern, { cwd: this.folder, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => join(entry.parentPath, entry.name).slice(this.folder.length + 1))
      .sort()
  }

  has = (file: string): boolean => existsSync(join(this.folder, file))

  bytes = (file: string): Buffer => readFileSync(join(this.folder, file))

  /** `level.dat`, players and everything else that is one packed compound. */
  read = (file: string): Compound => readTag(unpacked(this.bytes(file)))

  write(file: string, content: Compound | Buffer): void {
    writeFileSync(join(this.folder, file), Buffer.isBuffer(content) ? content : gzipSync(writeTag(content)))
  }

  change(file: string, change: (content: Compound) => void): void {
    const content = this.read(file)
    change(content)
    this.write(file, content)
  }

  region = (x: number, z: number, kind: Kind = "region"): RegionFile => new RegionFile(join(this.folder, OVERWORLD, kind), x, z)

  chunk(x: number, z: number, kind: Kind = "region"): Compound | undefined {
    const bytes = this.region(x, z, kind).read(x, z)
    return bytes && readTag(bytes)
  }

  /** The name of the block at a place of the world as it is in the file, or nothing where no chunk was saved. */
  block(x: number, y: number, z: number): string | undefined {
    const section = find(this.chunk(x >> 4, z >> 4) ?? compound({}), "sections")
    const states = section?.type === "list" && section.value.find((one) => get(one, "Y", "byte") === y >> 4)
    if (!states) return undefined
    const place = ((y & 15) << 8) | ((z & 15) << 4) | (x & 15)
    return blocksOf(states)[place]
  }

  writeChunk(x: number, z: number, chunk: Compound, { kind = "region" as Kind, packing = "zlib" as Packing } = {}): void {
    this.region(x, z, kind).write(x, z, writeTag(chunk), packing)
  }

  /**
   * Every value under a name that says where it is, from the files whose name fits `only`. Chunks have names such as
   * `region/-1 5`, and copies of the version before do not count.
   */
  values(only = /^/): Map<string, string> {
    const values = new Map<string, string>()
    const add = (file: string, content: Compound) => linesOf(content).forEach(([path, value]) => values.set(`${file} ${path}`, value))
    for (const file of this.files("{level.dat,data/**,players/**,dimensions/**}")) {
      const name = file.replace(`${OVERWORLD}/`, "")
      if (!only.test(name)) continue
      if (file.endsWith(".dat")) add(name, this.read(file))
      if (file.endsWith(".json")) values.set(name, this.bytes(file).toString())
      if (!file.endsWith(".mca")) continue
      for (const { x, z, data } of RegionFile.at(join(this.folder, file)).contents()) add(name.replace(/r\.[^/]*$/, `${x} ${z}`), readTag(data))
    }
    return values
  }
}

/** The names of the 4096 blocks of a section, x first, then z, then y. */
export function blocksOf(section: Tag): string[] {
  const names = get(section, "block_states.palette", "list").map((entry) =>
    linesOf(entry).find(([path]) => ["", "id"].includes(path))![1].slice(1, -1).replace("minecraft:", ""))
  return placesOf(find(section, "block_states")!, 4).map((entry) => names[entry]!)
}

const unpacked = (bytes: Buffer): Buffer => (bytes.readUInt16BE(0) === 0x1f8b ? gunzipSync(bytes) : bytes)

/** What differs between two looks at a world, one line for each value whose name fits nothing in `except`. */
export function changesBetween(
  before: ReadonlyMap<string, string>, after: ReadonlyMap<string, string>, except: readonly RegExp[] = [],
): Record<string, string> {
  const changes: Record<string, string> = {}
  for (const name of new Set([...before.keys(), ...after.keys()])) {
    const [from, to] = [before.get(name), after.get(name)]
    if (from !== to && !except.some((pattern) => pattern.test(name))) changes[name] = `${from ?? "nothing"} -> ${to ?? "nothing"}`
  }
  return changes
}
