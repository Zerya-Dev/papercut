import { existsSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { stateOf } from "../blocks.ts"
import { PACKAGE } from "../paths.ts"

/** The blocks of one Minecraft version, from the files that `just setup` makes. */
export interface Catalog {
  minecraft: string
  dataVersion: number
  /** The values of every property, by block. */
  blocks: Map<string, Map<string, string[]>>
  /** The state of every block that has its default properties, written in full. */
  defaults: Map<string, string>
  items: Set<string>
}

interface Reported {
  properties?: Record<string, string[]>
  states: { default?: boolean; properties?: Record<string, string> }[]
}

let loaded: Catalog | undefined

/** Nothing if this machine has no Minecraft data. Then only the server knows which blocks there are. */
export function findCatalog(): Catalog | undefined {
  return (loaded ??= read())
}

function read(): Catalog | undefined {
  for (let folder = PACKAGE; folder !== dirname(folder); folder = dirname(folder)) {
    const [report, version] = [join(folder, ".mc/generated/reports/blocks.json"), join(folder, ".mc/src/version.json")]
    if (!existsSync(report) || !existsSync(version)) continue
    const registries = JSON.parse(readFileSync(join(folder, ".mc/generated/reports/registries.json"), "utf8")) as Record<string, { entries: object }>
    const { id, world_version } = JSON.parse(readFileSync(version, "utf8")) as { id: string; world_version: number }
    const blocks = JSON.parse(readFileSync(report, "utf8")) as Record<string, Reported>
    const bare = (name: string) => name.replace(/^minecraft:/, "")
    return {
      minecraft: id,
      dataVersion: world_version,
      blocks: new Map(Object.entries(blocks).map(([name, { properties = {} }]) => [bare(name), new Map(Object.entries(properties))])),
      defaults: new Map(Object.entries(blocks).map(([name, { states }]) => [bare(name), stateOf(bare(name), states.find((state) => state.default)?.properties ?? {})])),
      items: new Set(Object.keys(registries["minecraft:item"]!.entries).map(bare)),
    }
  }
  return undefined
}
