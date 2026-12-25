import { parseState, stateOf } from "./blocks.ts"
import { Failure } from "./failure.ts"
import { findCatalog } from "./schematic/catalog.ts"

/** One block of the Minecraft version in `.mc`. */
export interface BlockKind {
  name: string
  /** The values of every property. */
  properties: ReadonlyMap<string, readonly string[]>
  /** With the default value of every property, written in full. */
  state: string
  /** Whether there is an item of the same name. */
  hasItem: boolean
}

/** Every block that Minecraft has, for a test that has to hold for all of them. Call it in the test, not while the file loads. */
export function everyBlock(): BlockKind[] {
  const catalog = findCatalog()
  if (!catalog) throw new Failure("unsupported", "this test needs the list of all blocks, get it with: just setup")
  return [...catalog.blocks].map(([name, properties]) => ({ name, properties, state: catalog.defaults.get(name)!, hasItem: catalog.items.has(name) }))
}

/** The same state with other values. */
export function withProperties(state: string, changes: Record<string, string>): string {
  const { name, properties } = parseState(state)
  return stateOf(name, { ...Object.fromEntries(properties), ...changes })
}
