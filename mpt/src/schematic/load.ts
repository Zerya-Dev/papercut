import { readFileSync, statSync } from "node:fs"
import { basename } from "node:path"
import { gunzipSync } from "node:zlib"
import type { Pos } from "../protocol.ts"
import { add, formatPos, parseState } from "../blocks.ts"
import { Failure, messageOf } from "../failure.ts"
import { requireRoom, type RoomName } from "../room.ts"
import { type Catalog, findCatalog } from "./catalog.ts"
import { readLitematica } from "./litematica.ts"
import { broken, Budget, MOST_BYTES, printable } from "./limits.ts"
import { type Machine, type Placed, sorted, type Stored } from "./machine.ts"
import { Compound, readNbt } from "./nbt.ts"
import { readSponge } from "./sponge.ts"
import { readStructure } from "./structure.ts"

export const EXTENSIONS = /\.(schem|litematic|nbt|schematic)$/

const SHOWN = 5

/** A machine from a file, checked and ready to be placed. */
export interface Loaded {
  machine: Machine
  blocks: Placed[]
  /** Everything about the file that a scene does not have or that may surprise. */
  notes: string[]
}

/** Reads a schematic for a scene. It fails if a block is unknown, and says everything that it leaves out. */
export function loadMachine(path: string, at: Pos = [0, 0, 0], room?: RoomName): Loaded {
  const name = printable(basename(path))
  try {
    const machine = readMachine(path)
    requireRoom(machine.blocks.map(({ pos }) => add(pos, at)), room)
    const catalog = findCatalog()
    const unknown = catalog ? unknownBlocks(machine.blocks, catalog) : []
    if (unknown.length) throw new Failure("setup-failed", `Minecraft ${catalog!.minecraft} has no block ${some(unknown)}${ageOf(machine, catalog)}`)
    const blocks = machine.blocks.filter(({ state }) => !isMoving(state)).map(({ pos, state }) => ({ pos: add(pos, at), state }))
    if (blocks.length === 0) throw new Failure("setup-failed", "it holds only air")
    return { machine, blocks: sorted(blocks), notes: notesOn(machine, at, catalog).map((note) => `${name}: ${note}`) }
  } catch (error) {
    throw new Failure(error instanceof Failure ? error.outcome : "error", `${name}: ${messageOf(error)}`)
  }
}

export function readMachine(path: string): Machine {
  const file = readNbt(unpack(readLimited(path)))
  // The third version of Sponge's format has one more level.
  const root = file.get("Schematic") instanceof Compound ? file.compound("Schematic") : file
  return read(root, new Budget())
}

function read(root: Compound, budget: Budget): Machine {
  if (root.has("Regions")) return readLitematica(root, budget)
  if (root.has("Version") && root.has("Width")) return readSponge(root, budget)
  if (root.has("size") && root.has("blocks")) return readStructure(root, budget)
  if (root.has("Blocks") && root.has("Data")) {
    throw new Failure(
      "setup-failed",
      "this is an old .schematic, from before Minecraft 1.13, with numbers instead of block names. Convert it with WorldEdit in a current Minecraft: //schem load <name>, then //schem save <new name>, which writes a .schem",
    )
  }
  throw new Failure("setup-failed", "this is not a schematic: none of .schem, .litematic and .nbt (structure) looks like this")
}

function readLimited(path: string): Buffer {
  const info = statSync(path, { throwIfNoEntry: false })
  if (!info) throw new Failure("setup-failed", "there is no such file")
  if (!info.isFile()) throw new Failure("setup-failed", "this is not a file")
  if (info.size > MOST_BYTES) throw tooLarge()
  return readFileSync(path)
}

const tooLarge = () => new Failure("setup-failed", `the file is too large: at most ${MOST_BYTES / 1024 / 1024} MB are read, unpacked`)

function unpack(bytes: Buffer): Buffer {
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return bytes
  try {
    return gunzipSync(bytes, { maxOutputLength: MOST_BYTES })
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ERR_BUFFER_TOO_LARGE") throw tooLarge()
    throw broken(`it cannot be unpacked, ${messageOf(error)}`)
  }
}

const isMoving = (state: string): boolean => state.startsWith("moving_piston")

export const some = (things: string[]): string => (things.length > SHOWN ? `${things.slice(0, SHOWN).join(", ")} and ${things.length - SHOWN} more` : things.join(", "))

/** Names, properties and values that this version lacks, each with the number of blocks and the first position. */
export function unknownBlocks(blocks: Placed[], catalog: Catalog): string[] {
  return [...Map.groupBy(blocks, ({ state }) => unknownPart(state, catalog))].flatMap(([part, found]) =>
    part === undefined ? [] : [`${part} (${found.length === 1 ? "" : `${found.length} times, first `}at ${formatPos(sorted(found)[0]!.pos)})`],
  )
}

function unknownPart(state: string, { blocks }: Catalog): string | undefined {
  const { name, properties } = parseState(state)
  const known = blocks.get(name)
  if (!known) return name
  const pair = [...properties].find(([key, value]) => !known.get(key)?.includes(value))
  return pair && `${name}[${pair.join("=")}]`
}

function ageOf({ dataVersion }: Machine, catalog: Catalog | undefined): string {
  if (dataVersion === undefined) return "; the file does not say which version it is from"
  if (!catalog || dataVersion === catalog.dataVersion) return ""
  const age = dataVersion < catalog.dataVersion ? "an older" : "a newer"
  return `; it was saved by ${age} version (data version ${dataVersion}, and ${catalog.minecraft} has ${catalog.dataVersion})`
}

export function notesOn(machine: Machine, at: Pos, catalog: Catalog | undefined): string[] {
  const { stored, entities, others, blocks } = machine
  const moving = blocks.filter(({ state }) => isMoving(state))
  const kept = stored.filter(({ values }) => values.length > 0)
  const contents = kept.filter(({ values }) => values.includes("Items"))
  const data = kept.filter(({ values }) => !values.includes("Items"))
  const place = ({ pos }: { pos: Pos }) => formatPos(add(pos, at))
  const lost = [
    ...(contents.length ? [`the contents of ${count(contents.length, "container")}: ${some(contents.map((block) => `${printable(block.id)} at ${place(block)}`))}`] : []),
    ...(data.length ? [`what ${count(data.length, "other block")} stored: ${some(data.map((block) => `${named(block)} at ${place(block)}`))}`] : []),
    ...(moving.length ? [`${count(moving.length, "block")} that a piston was moving, at ${some(moving.map(place))}`] : []),
    ...(entities.length ? [`${count(entities.length, "entity", "entities")}: ${some(tally(entities))}`] : []),
    ...others,
  ]
  const age = ageOf(machine, catalog).replace(/^; /, "")
  const lacking = catalog ? lackingProperties(blocks, catalog) : []
  return [
    ...lost.map((what) => `left out ${what}`),
    ...(age ? [`${age}, its blocks are used as they are`] : []),
    ...(lacking.length ? [`it does not say ${some(lacking)}, so they have the default`] : []),
  ]
}

const named = ({ id, values }: Stored): string => `${printable(id)} (${some(values.map(printable))})`

export const count = (number: number, one: string, several = `${one}s`): string => `${number} ${number === 1 ? one : several}`

export function tally(names: string[]): string[] {
  return [...Map.groupBy(names, (name) => name)]
    .sort(([a, { length: first }], [b, { length: second }]) => second - first || (a < b ? -1 : 1))
    .map(([name, { length }]) => `${length} ${printable(name.replace(/^minecraft:/, ""))}`)
}

function lackingProperties(blocks: Placed[], { blocks: known }: Catalog): string[] {
  const lacking = new Set<string>()
  for (const state of new Set(blocks.map(({ state }) => state))) {
    const { name, properties } = parseState(state)
    for (const key of known.get(name)?.keys() ?? []) if (!properties.has(key)) lacking.add(`${key} of ${name}`)
  }
  return [...lacking]
}
