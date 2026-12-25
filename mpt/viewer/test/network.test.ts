import { expect, test } from "vitest"
import { fakePackets } from "../fixtures/fake-packets.ts"
import type { Packet, PacketDifference } from "../shared/network.ts"
import { describeDifference, filterRows, hexLines, NO_FILTER, rowOfTick, rowsOf } from "../src/model/network.ts"

const packet = (n: number, tick: number | undefined, name: string, text = ""): Packet => ({ n, us: n, ...(tick !== undefined && { tick }), dir: "s>c", phase: "play", name, size: 3, text })
const side = (n: number, tick: number, name: string) => ({ n, tick, dir: "s>c" as const, name, text: `content of ${n}` })
const difference = (kind: PacketDifference["kind"], a: PacketDifference["a"], b: PacketDifference["b"], moved?: number): PacketDifference =>
  ({ kind, a, b, details: [], more: 0, ...(moved !== undefined && { moved }) })

test("packets that only the reference has stand at the end of their tick", () => {
  const rows = rowsOf(
    [packet(1, 1, "block_update"), packet(2, 2, "block_update"), packet(3, 4, "block_update"), packet(4, undefined, "system_chat")],
    [difference("missing", side(91, 5, "sound"), null), difference("missing", side(90, 2, "sound"), null), difference("extra", null, side(3, 4, "block_update"))],
  )
  expect(rows.map(({ key, tick, mark }) => [key, tick, mark])).toEqual([
    ["1", 1, undefined], ["2", 2, undefined], ["reference 90", 2, "missing"], ["3", 4, "extra"], ["reference 91", 5, "missing"], ["4", undefined, undefined],
  ])
})

test("one packet with several differences is one row that shows the worst", () => {
  const rows = rowsOf([packet(1, 1, "section_blocks_update")], [
    difference("moved", side(80, 3, "section_blocks_update"), side(1, 1, "section_blocks_update"), -2),
    difference("changed", side(81, 1, "section_blocks_update"), side(1, 1, "section_blocks_update")),
    difference("missing", side(82, 1, "section_blocks_update"), null),
    difference("missing", side(82, 1, "section_blocks_update"), null),
  ])
  expect(rows.map(({ key, mark, differences }) => [key, mark, differences.length])).toEqual([["1", "changed", 2], ["reference 82", "missing", 2]])
})

const NOISE = [
  packet(1, 1, "keep_alive"), packet(2, 1, "set_time"), packet(3, 1, "level_chunk_with_light"), packet(4, 1, "move_entity_pos"),
  packet(5, 1, "custom_payload", "channel=mpt:tick tick=1"), packet(6, 1, "custom_payload", "channel=other"), packet(7, 2, "block_update", "pos=[1,2,3] blockState=lever"),
]
const names = (shown: { key: string }[]) => shown.map(({ key }) => key)

test("noise is hidden and counted", () => {
  const { shown, hidden } = filterRows(rowsOf(NOISE), NO_FILTER)
  expect(names(shown)).toEqual(["6", "7"])
  expect(Object.fromEntries(hidden)).toEqual({ "keep-alive": 1, time: 1, chunks: 1, movement: 1, "test ticks": 1 })
  expect(names(filterRows(rowsOf(NOISE), { ...NO_FILTER, everything: true }).shown)).toHaveLength(NOISE.length)
})

test("noise that differs from the reference, or that somebody asks for by name, is shown", () => {
  const rows = rowsOf(NOISE, [difference("extra", null, side(3, 1, "level_chunk_with_light"))])
  expect(names(filterRows(rows, NO_FILTER).shown)).toEqual(["3", "6", "7"])
  expect(names(filterRows(rows, { ...NO_FILTER, different: true }).shown)).toEqual(["3"])
  expect(names(filterRows(rows, { ...NO_FILTER, name: "set_time" }).shown)).toEqual(["2"])
})

test("the filter looks for all words in names and content, and counts only noise that it would find", () => {
  const { shown, hidden } = filterRows(rowsOf(NOISE), { ...NO_FILTER, text: "Lever block" })
  expect(names(shown)).toEqual(["7"])
  expect(hidden.size).toBe(0)
  expect(filterRows(rowsOf(NOISE), { ...NO_FILTER, text: "keep" }).hidden).toEqual(new Map([["keep-alive", 1]]))
  expect(filterRows(rowsOf(NOISE), { ...NO_FILTER, dir: "c>s" }).shown).toEqual([])
})

test("notes of the recorder and packets that could not be decoded are never noise", () => {
  const rows = rowsOf([{ us: 5, dir: "s>c", problem: "the rest is not a packet" }, { ...packet(8, 1, "keep_alive"), error: "too short" }])
  expect(filterRows(rows, NO_FILTER).shown.map(({ name, text, broken }) => [name, text, broken])).toEqual([["problem", "the rest is not a packet", true], ["keep_alive", "too short", true]])
})

test("a tick without packets leads to the next one that has some", () => {
  const rows = rowsOf([packet(1, 1, "a"), packet(2, 4, "b"), packet(3, undefined, "c")])
  expect([0, 1, 2, 4, 5].map((tick) => rowOfTick(rows, tick))).toEqual([0, 0, 1, 1, 2])
  expect(rowOfTick([], 3)).toBe(-1)
})

test("differences read as sentences", () => {
  const [a, b] = [side(1, 3, "x"), side(2, 2, "x")]
  expect([difference("missing", a, null), difference("extra", null, b), difference("changed", a, b, -1), difference("moved", a, b, 2)].map((each) => describeDifference(each, "papercut", "vanilla"))).toEqual([
    "Only the recording of vanilla has this packet.",
    "Only the recording of papercut has this packet.",
    "Not the same content as with vanilla, and 1 tick earlier than with vanilla.",
    "Came 2 ticks later than with vanilla.",
  ])
})

test("bytes are shown as numbers and letters", () => {
  const hex = Buffer.from("made-up bytes, 24 of the").toString("hex")
  expect(hexLines(hex, 100).split("\n")).toEqual([
    "0000  6d 61 64 65 2d 75 70 20 62 79 74 65 73 2c 20 32  made-up bytes, 2",
    `0010  34 20 6f 66 20 74 68 65${" ".repeat(26)}4 of the`,
  ])
  expect(hexLines(hex, 4)).toBe(`0000  6d 61 64 65${" ".repeat(38)}made`)
})

test("30,000 packets are put in order and filtered at once", async () => {
  const source = fakePackets({ padding: 30_000 })
  const network = await source.network({ file: "redstone.test.ts", name: "a line of repeaters opens the vault", engine: "demo-engine" })
  if (network.state !== "ready" || !network.comparison || "error" in network.comparison) throw new Error("the demo has no recording")
  const start = performance.now()
  const rows = rowsOf(network.packets, network.comparison.differences)
  const { shown } = filterRows(rows, { ...NO_FILTER, text: "lamp" })
  expect(performance.now() - start).toBeLessThan(2000)
  expect(rows.length).toBeGreaterThan(29_000)
  expect(shown.length).toBeGreaterThan(5)
})
