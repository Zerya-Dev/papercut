import { mkdirSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterAll, beforeEach, expect, test } from "vitest"
import { byte, changesBetween, compound, find, get, int, linesOf, list, longs, type Packing, placesOf, readTag, SavedWorld, set, text, writeTag } from "./index.ts"

const folder = mkdtempSync(join(tmpdir(), "mpt-saved-"))
let world: SavedWorld
let worlds = 0

afterAll(() => rmSync(folder, { recursive: true, force: true }))

beforeEach(() => {
  world = new SavedWorld(join(folder, String(++worlds)))
  for (const kind of ["region", "entities"]) mkdirSync(join(world.folder, "dimensions/minecraft/overworld", kind), { recursive: true })
})

const everything = compound({
  byte: byte(-1),
  short: { type: "short", value: -300 },
  int: int(70_000),
  long: { type: "long", value: -(2n ** 63n) },
  float: { type: "float", value: 0.5 },
  double: { type: "double", value: 0.1 },
  text: text("snow ☃"),
  bytes: { type: "bytes", value: Buffer.from([1, 255]) },
  ints: { type: "ints", value: [1, -2] },
  longs: longs([3n, -4n]),
  list: list([compound({ "": text("a") }), compound({ id: text("b") })]),
  nothing: list([]),
})

test("every type is written back as it was read", () => {
  const bytes = writeTag(everything)
  expect(readTag(bytes)).toEqual(everything)
  expect(writeTag(readTag(bytes))).toEqual(bytes)
  expect(linesOf(everything)).toContainEqual(["list.0", '"a"'])
})

test("half a file is an error", () => {
  const bytes = writeTag(everything)
  expect(() => readTag(bytes.subarray(0, 40))).toThrow("ends too early")
})

test("fields are found and changed by their path", () => {
  const tag = readTag(writeTag(everything))
  set(tag, "list.1.id", text("c"))
  set(tag, "text", undefined)
  expect(get(tag, "list.1.id", "text")).toBe("c")
  expect(find(tag, "text")).toBeUndefined()
  expect(() => get(tag, "int", "long")).toThrow("int is a value of the type int and not long")
})

const noise = (length: number): string => {
  let state = 1
  return Array.from({ length }, () => ((state = (Math.imul(state, 1103515245) + 12345) >>> 0) >>> 16).toString(36)).join("")
}

test.each<Packing>(["gzip", "zlib", "none", "lz4"])("chunks packed with %s share a file with others", (packing) => {
  const large = compound({ text: list([text(noise(9_000)), text("ab".repeat(20_000))]) })
  world.writeChunk(-1, 5, everything)
  world.writeChunk(-2, 5, large, { packing })
  world.writeChunk(-1, 5, large, { packing })
  world.writeChunk(-32, 31, everything, { packing })
  expect(world.region(-1, 5).chunks()).toEqual([{ x: -2, z: 5 }, { x: -1, z: 5 }, { x: -32, z: 31 }])
  expect(world.chunk(-1, 5)).toEqual(large)
  expect(world.chunk(-2, 5)).toEqual(large)
  expect(world.chunk(-32, 31)).toEqual(everything)
  expect(world.chunk(0, 5)).toBeUndefined()
})

test("a chunk of a megabyte lies in a file of its own until it is small again", () => {
  const huge = compound({ texts: list(Array.from({ length: 30 }, (_, index) => text(`${index} ${"x".repeat(60_000)}`))) })
  world.writeChunk(2, -40, huge, { packing: "none" })
  expect(world.files("**/*.mcc")).toEqual(["dimensions/minecraft/overworld/region/c.2.-40.mcc"])
  expect(world.chunk(2, -40)).toEqual(huge)
  world.writeChunk(2, -40, everything)
  expect(world.files("**/*.mcc")).toEqual([])
  expect(world.chunk(2, -40)).toEqual(everything)
})

test("what each place of a section holds counts, not the order of the palette", () => {
  const section = (first: string, second: string, data: bigint) =>
    compound({ blocks: compound({ palette: list([text(first), text(second)]), data: longs(new Array<bigint>(256).fill(data)) }) })
  const one = section("a", "b", 0x1111_1111_0000_0000n)
  const other = section("b", "a", 0x0000_0000_1111_1111n)
  expect(linesOf(one)).toEqual(linesOf(other))
  expect(linesOf(one)).not.toEqual(linesOf(section("a", "b", 0n)))
  expect(placesOf(find(one, "blocks")!, 4).slice(6, 10)).toEqual([0, 0, 1, 1])
})

test("a number of a palette may lie across the middle of a long", () => {
  const places = Array.from({ length: 4096 }, (_, place) => (place * 7) % 300)
  const data = new Array<bigint>(586).fill(0n)
  for (const [place, entry] of places.entries()) data[Math.floor(place / 7)]! |= BigInt(entry) << BigInt((place % 7) * 9)
  const palette = list(Array.from({ length: 300 }, (_, index) => text(String(index))))
  expect(placesOf(compound({ palette, data: longs(data.map((long) => BigInt.asIntN(64, long))) }), 4)).toEqual(places)
  expect(() => placesOf(compound({ palette, data: longs(data.slice(1)) }), 4)).toThrow("585 longs do not fit 300 entries")
})

test("changes name the file and the value", () => {
  world.write("level.dat", compound({ Data: compound({ Time: int(1), spawn: int(5) }) }))
  world.writeChunk(3, 4, compound({ Entities: list([compound({ UUID: { type: "ints", value: [1, 2, 3, 4] }, Air: int(300) })]) }), { kind: "entities" })
  const before = world.values()
  expect(changesBetween(before, world.values())).toEqual({})
  world.change("level.dat", (level) => (set(level, "Data.Time", int(2)), set(level, "Data.spawn", undefined)))
  world.writeChunk(3, 4, compound({ Entities: list([compound({ UUID: { type: "ints", value: [1, 2, 3, 4] }, Air: byte(300 - 200) })]) }), { kind: "entities" })
  expect(changesBetween(before, world.values(), [/ Data\.Time$/])).toEqual({
    "level.dat Data.spawn": "5 -> nothing",
    "entities/3 4 Entities.1 2 3 4.Air": "300 -> 100b",
  })
})
