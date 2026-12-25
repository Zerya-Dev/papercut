import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { gunzipSync, gzipSync } from "node:zlib"
import { afterAll, expect, test, vi } from "vitest"
import { DOOR } from "../fake/door.ts"
import { type Blocks, litematica, sponge, structure } from "../fake/schematics.ts"
import { formatPos } from "../blocks.ts"
import { nbtFile } from "../outside/nbt.ts"
import type { Catalog } from "./catalog.ts"
import { packed } from "./litematica.ts"
import { loadMachine, readMachine, unknownBlocks } from "./load.ts"
import { Bytes, Longs } from "./nbt.ts"
import { varints } from "./sponge.ts"

// The files under test must read the same on a machine without Minecraft's data.
vi.mock("./catalog.ts", () => ({ findCatalog: () => undefined }))

const folder = mkdtempSync(join(tmpdir(), "mpt-schematic-"))
afterAll(() => rmSync(folder, { recursive: true, force: true }))

let files = 0
function file(bytes: Uint8Array): string {
  const path = join(folder, `machine-${files++}`)
  writeFileSync(path, bytes)
  return path
}

const read = (bytes: Uint8Array): Blocks => Object.fromEntries(loadMachine(file(bytes)).blocks.map(({ pos, state }) => [formatPos(pos), state]))
const problem = (bytes: Uint8Array): string => {
  try {
    loadMachine(file(bytes))
    return "none"
  } catch (error) {
    return (error as Error).message.replace(/^machine-\d+: /, "")
  }
}
const sortedBlocks = (blocks: Blocks): Blocks => Object.fromEntries(Object.entries(blocks).toSorted(([a], [b]) => (a < b ? -1 : 1)))

const FORMATS = {
  "sponge 2": (blocks: Blocks, extras = {}) => sponge(2, blocks, extras),
  "sponge 3": (blocks: Blocks, extras = {}) => sponge(3, blocks, extras),
  litematica: (blocks: Blocks, extras = {}) => litematica([blocks], extras),
  "litematica, negative sizes": (blocks: Blocks, extras = {}) => litematica([blocks], extras, "high"),
  structure: (blocks: Blocks, extras = {}) => structure(blocks, extras),
  "structure, before data version 5006": (blocks: Blocks, extras = {}) => structure(blocks, extras, true),
}

for (const [name, write] of Object.entries(FORMATS)) {
  test(`${name} gives back the machine`, () => {
    expect(sortedBlocks(read(write(DOOR)))).toEqual(sortedBlocks(DOOR))
  })

  test(`${name} starts at its lowest corner, wherever it was saved`, () => {
    const away = Object.fromEntries(Object.entries({ "0 0 0": "stone", "2 1 3": "glass" }).map(([pos, state]) => [pos.split(" ").map((value) => Number(value) - 7).join(" "), state]))
    expect(read(write(away))).toEqual({ "0 0 0": "stone", "2 1 3": "glass" })
  })

  test(`${name} with many different blocks`, () => {
    const many = Object.fromEntries(Array.from({ length: 300 }, (_, index) => [`${index % 7} ${Math.floor(index / 35)} ${Math.floor(index / 7) % 5}`, `test:block_${index}`]))
    expect(read(write(many))).toEqual(many)
  })

  test(`${name} says what a scene does not have`, () => {
    const { notes } = loadMachine(
      file(
        write(
          { "0 0 0": "chest", "1 0 0": "comparator", "2 0 0": "moving_piston", "3 0 0": "hopper" },
          {
            stored: {
              "0 0 0": { id: "chest", values: { Items: [{ id: "minecraft:stone", count: 1 }] } },
              "1 0 0": { id: "comparator", values: { OutputSignal: 9 } },
              "3 0 0": { id: "hopper", values: { Items: [], TransferCooldown: 0 } },
            },
            entities: ["item_frame", "item_frame", "cow\u001b[31m"],
          },
        ),
      ),
      [10, 0, 0],
    )
    expect(notes.map((note) => note.replace(/^machine-\d+: /, ""))).toEqual([
      "left out the contents of 1 container: chest at 10 0 0",
      "left out what 1 other block stored: comparator (OutputSignal) at 11 0 0",
      "left out 1 block that a piston was moving, at 12 0 0",
      'left out 3 entities: 2 item_frame, 1 "cow\\u001b[31m"',
    ])
  })

  test(`${name} fails with a message wherever the file is cut or changed`, () => {
    const whole = gunzipSync(write(DOOR))
    const began = Date.now()
    for (let length = 0; length < whole.length; length += 7) expect(problem(whole.subarray(0, length))).not.toBe("none")
    for (let at = 0; at < whole.length; at += 3) {
      const changed = Buffer.from(whole)
      changed[at]! ^= 0xff
      // A changed name may still be a good file, but nothing else than a message may come out.
      expect(problem(changed)).not.toMatch(/undefined|is not a function|Cannot read|Invalid array|RangeError/)
    }
    expect(Date.now() - began).toBeLessThan(20_000)
  })
}

test("several regions become one machine, and one that covers another is mentioned", () => {
  const bytes = litematica([{ "0 0 0": "stone", "1 0 0": "stone" }, { "-3 2 0": "glass" }, { "1 0 0": "lever" }])
  expect(read(bytes)).toEqual({ "3 0 0": "stone", "4 0 0": "lever", "0 2 0": "glass" })
  const { machine, notes } = loadMachine(file(bytes))
  expect(machine).toMatchObject({ size: [5, 3, 1], format: "Litematica file, version 7, 3 regions" })
  expect(notes).toEqual([expect.stringContaining("left out 1 block where a later region has another one")])
})

test("an old schematic with numbers says how to convert it", () => {
  const old = nbtFile({ Width: { short: 1 }, Height: { short: 1 }, Length: { short: 1 }, Materials: "Alpha", Blocks: Uint8Array.of(1), Data: Uint8Array.of(0) }, "Schematic")
  expect(problem(old)).toMatch(/before Minecraft 1\.13.*\/\/schem save/)
})

test("versions that are not read are named", () => {
  expect(problem(nbtFile({ Version: 1, Width: 1 }))).toContain("a Sponge schematic of version 1")
  expect(problem(nbtFile({ Version: 3, Regions: {} }))).toContain("a Litematica file of version 3")
})

test("other files are not schematics", () => {
  expect(problem(Buffer.from("hello"))).toContain("not a schematic")
  expect(problem(Buffer.alloc(0))).toContain("empty")
  expect(problem(nbtFile({ Data: {} }))).toContain("not a schematic")
  expect(problem(gzipSync(Buffer.alloc(100)).subarray(0, 20))).toContain("cannot be unpacked")
  expect(() => loadMachine(folder)).toThrow("not a file")
  expect(() => loadMachine(join(folder, "missing.schem"))).toThrow("there is no such file")
})

const raw = (...bytes: number[]) => new Bytes(Buffer.from(bytes))
const longs = (long: bigint) => new Longs(Buffer.from(long.toString(16).padStart(16, "0"), "hex"))

test("numbers of blocks are read exactly or not at all", () => {
  expect([...varints(raw(0, 0x80, 0x01, 0xff, 0xff, 0x03), 3)]).toEqual([0, 128, 65535])
  expect(() => [...varints(raw(0x80, 0x80, 0x80, 0x80, 0x80, 0x01), 1)]).toThrow("longer than 5 bytes")
  expect(() => [...varints(raw(0x80), 1)]).toThrow("0 blocks instead of 1")
  expect(() => [...varints(raw(0, 0), 1)]).toThrow("more than the 1 blocks")
  expect(() => [...packed(longs(3n), 1, 2)]).toThrow("block 3 is not in its palette")
  expect(() => [...packed(longs(0n), 33, 2)]).toThrow("1 longs of blocks instead of 2")
})

test("what a version does not know is named with its place", () => {
  const catalog: Catalog = { minecraft: "1", dataVersion: 1, defaults: new Map(), items: new Set(), blocks: new Map([["stone", new Map()], ["lever", new Map([["face", ["floor", "wall"]]])]]) }
  const placed = (state: string, x: number) => ({ pos: [x, 0, 0] as [number, number, number], state })
  expect(unknownBlocks([placed("stone", 0), placed("grass", 2), placed("grass", 1), placed("lever[face=roof]", 3), placed("lever[face=wall]", 4)], catalog)).toEqual([
    "grass (2 times, first at 1 0 0)",
    "lever[face=roof] (at 3 0 0)",
  ])
})

test("a structure keeps its size when its border is air", () => {
  expect(readMachine(file(structure({ "0 0 0": "air", "4 1 1": "stone" })))).toMatchObject({ size: [5, 2, 2], blocks: [{ pos: [4, 1, 1], state: "stone" }] })
})
