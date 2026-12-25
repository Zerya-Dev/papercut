import { expect, test } from "vitest"
import { fakeEngine } from "./fake/engine.ts"
import { run } from "./run.ts"
import { Session } from "./session.ts"
import { connectWires, looseWires } from "./wires.ts"

const WIRE = "redstone_wire"
const EAST_WEST = "redstone_wire[east=side,west=side]"

test("a wire without sides is loose beside what it connects to", () => {
  expect(looseWires({ "0 1 0": WIRE, "1 1 0": "lever[face=floor]" })).toEqual(["0 1 0"])
  expect(looseWires({ "0 1 0": WIRE, "1 1 0": "repeater[facing=west]" })).toEqual(["0 1 0"])
  expect(looseWires({ "0 1 0": WIRE, "1 1 0": "observer[facing=east]" })).toEqual(["0 1 0"])
  expect(looseWires({ "0 1 0": WIRE, "1 0 0": WIRE })).toEqual(["0 1 0", "1 0 0"])
})

test("a wire is not loose beside anything else, or if it names the side", () => {
  expect(looseWires({ "0 1 0": WIRE, "1 1 0": "repeater[facing=north]", "-1 1 0": "observer[facing=east]", "0 1 1": "stone" })).toEqual([])
  expect(looseWires({ "0 1 0": WIRE, "1 0 0": WIRE, "1 1 0": "stone" })).toEqual([])
  expect(looseWires({ "0 1 0": "redstone_wire[east=none]", "1 1 0": "lever" })).toEqual([])
  expect(looseWires({ "0 1 0": "redstone_wire[west=side]", "1 1 0": "lever" })).toEqual(["0 1 0"])
})

test("wires get the shape that they have in a game", () => {
  const blocks = { "0 1 0": WIRE, "1 0 0": "stone", "1 1 0": "redstone_wire[power=3]", "2 1 0": "stone", "2 2 0": WIRE, "5 1 0": WIRE }
  expect(connectWires(blocks)).toEqual({
    ...blocks, "0 1 0": EAST_WEST, "1 1 0": "redstone_wire[power=3,east=up,west=side]", "2 2 0": "redstone_wire[west=side,east=side]",
  })
  expect(looseWires(connectWires(blocks))).toEqual([])
})

test("a run notes a loose wire", async () => {
  const session = await Session.start(fakeEngine("correct"))
  try {
    const notesOn = async (wire: string) =>
      (await run(session, { file: "a.test.ts", name: "a" }, {}, async ({ scene }) => scene.place({ "0 0 0": wire, "1 0 0": "lever" }))).file.notes
    expect(await notesOn(EAST_WEST)).toBeUndefined()
    expect(await notesOn(WIRE)).toEqual([expect.stringContaining("the wire at 0 0 0 has an open side")])
  } finally {
    await session.close()
  }
})
