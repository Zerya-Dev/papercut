import { existsSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { PACKAGE } from "../paths.ts"

/** The blocks of one Minecraft version, from the files that `just setup` makes. */
export interface Catalog {
  minecraft: string
  dataVersion: number
  /** The values of every property, by block. */
  blocks: Map<string, Map<string, string[]>>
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
    const { id, world_version } = JSON.parse(readFileSync(version, "utf8")) as { id: string; world_version: number }
    const blocks = JSON.parse(readFileSync(report, "utf8")) as Record<string, { properties?: Record<string, string[]> }>
    return {
      minecraft: id,
      dataVersion: world_version,
      blocks: new Map(Object.entries(blocks).map(([name, { properties = {} }]) => [name.replace(/^minecraft:/, ""), new Map(Object.entries(properties))])),
    }
  }
  return undefined
}
