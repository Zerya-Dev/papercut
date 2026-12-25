import { expect, test } from "vitest"
import type { Face, Pos } from "../protocol.ts"
import { testSource } from "../live/script.ts"
import { type Block, Capture } from "./capture.ts"
import { compose, type Detail } from "./compose.ts"
import type { Heard } from "./gateway.ts"

const STONE: Block = { state: "stone", short: "stone" }

/** A floor at y 64 and somebody who plays on it. */
class Play {
  readonly capture: Capture
  tick = 0

  constructor() {
    const floor = new Map<string, Block>()
    for (let x = 0; x < 30; x++) for (let z = 0; z < 30; z++) floor.set(`${x} 64 ${z}`, STONE)
    this.capture = new Capture(floor)
    this.does({ kind: "move", to: [10.5, 66, 8.52], yaw: 0, pitch: 40 })
  }

  does(...events: Heard[]): this {
    for (const event of events) this.capture.hear("Visitor", event)
    return this
  }

  /** The server handles what was done, and these blocks change. */
  then(blocks: Record<string, string> = {}): this {
    this.capture.ticked(++this.tick)
    for (const [pos, state] of Object.entries(blocks)) {
      this.does({ kind: "block", tick: this.tick, pos: pos.split(" ").map(Number) as Pos, state, short: state })
    }
    return this
  }

  waits(ticks: number): this {
    for (let tick = 0; tick < ticks; tick++) this.then()
    return this
  }

  holds = (item: string): this => this.does({ kind: "slot", slot: 3 }, { kind: "item", slot: 3, item, count: 1, plain: true })

  clicks = (pos: Pos, face: Face = "up", at: Pos = [0.5, 1, 0.5]): this => this.does({ kind: "use", hand: "main_hand", pos, face, at })

  body(detail: Detail = "short"): string[] {
    const lines = testSource("a play", compose(this.capture.play, detail).script).split("\n")
    return lines.slice(1, -2).map((line) => line.trim())
  }
}

const withLever = () => new Play().holds("lever").clicks([10, 64, 10]).then({ "10 65 10": "lever[face=floor]" }).waits(40)

test("long waits, walking around and what the hand holds are left out when they do not matter", () => {
  const play = withLever()
    .holds("dirt")
    .does({ kind: "move", to: [11.1, 66.5, 8.3] })
    .clicks([10, 65, 10], "up", [0.4, 0.6, 0.5])
    .then({ "10 65 10": "lever[face=floor,powered=true]" })
    .waits(60)
    .clicks([10, 65, 10])
    .then({ "10 65 10": "lever[face=floor]" })
    .waits(3)
  expect(play.body()).toEqual([
    "await scene.place({",
    '"0 0 0": "stone",',
    '"0 1 0": "lever[face=floor]",',
    "})",
    'await player.use("0 1 0")',
    "await step(41)",
    'await player.use("0 1 0")',
    "await step(4)",
  ])
  const exact = play.body("exact")
  expect(exact).toContain('await player.hold("dirt")')
  expect(exact).toContain('await player.use("1 1 1", { at: "0.4 0.6 0.5" })')
  expect(exact).toContain("await step(61)")
})

test("what the person saw gets the ticks and positions of the test", () => {
  const play = withLever()
    .clicks([10, 65, 10])
    .then({ "10 65 10": "lever[face=floor,powered=true]" })
    .waits(1)
    .then({ "11 65 10": "stone" })
    .waits(80)
    .clicks([10, 65, 10])
    .then({ "10 65 10": "lever[face=floor]" })
  const { seen, split } = compose(play.capture.play, "short")
  expect(seen.observed.Tester).toEqual([
    { tick: 2, kind: "block", pos: [0, 1, 0], state: "lever[face=floor,powered=true]" },
    { tick: 4, kind: "block", pos: [1, 1, 0], state: "stone" },
    { tick: 45, kind: "block", pos: [0, 1, 0], state: "lever[face=floor]" },
  ])
  expect(seen.lastTick).toBe(45)
  expect(split).toBe("without a !start, before a click on 10 65 10 with lever (the first thing that activated a block)")
})

test("a block that looks at the player needs the same look, and the point of the click if it matters", () => {
  const play = withLever()
  play.capture.start()
  play.does({ kind: "move", yaw: 265, pitch: 30 }).holds("repeater").clicks([11, 64, 10]).then({ "11 65 10": "repeater[facing=west]" })
  play.does({ kind: "move", yaw: 271, pitch: 35 }).clicks([12, 64, 10]).then({ "12 65 10": "repeater[facing=west]" })
  play.holds("stone_slab").clicks([12, 65, 10], "east", [1, 0.7123, 0.5]).then({ "13 65 10": "stone_slab[type=top]" })
  expect(play.body().slice(-10)).toEqual([
    'await player.moveTo("-0.5 2 -0.5", { yaw: -90, pitch: 0 })',
    "await step(1)",
    'await player.hold("repeater")',
    'await player.use("1 0 0")',
    "await step(1)",
    'await player.use("2 0 0")',
    "await step(1)",
    'await player.hold("stone_slab")',
    'await player.use("2 1 0", { face: "east", at: "1 0.71 0.5" })',
    "await step(1)",
  ])
})

test("the test player goes where the person was when a click is out of reach or in the way", () => {
  const play = withLever().does({ kind: "move", to: [21.47, 66, 13.02] }).holds("stone")
  play.capture.start()
  play.clicks([21, 64, 11]).then({ "21 65 11": "stone" })
  const start = ['await player.moveTo("5.5 2 1.5")', "await step(1)", 'await player.moveTo("11.5 2 3")', 'await player.hold("stone")']
  expect(play.body().slice(5, 9)).toEqual(start)
  expect(compose(play.capture.play, "short").seen.observed.Tester).toMatchObject([{ tick: 3 }])

  play.waits(8).does({ kind: "move", to: [10.5, 66, 8.5] }).clicks([10, 65, 10]).then({ "10 65 10": "lever[face=floor,powered=true]" })
  expect(play.body().slice(-6)).toEqual([
    "await step(8)",
    'await player.moveTo("6 2 1")',
    "await step(1)",
    'await player.moveTo("0.5 2 -1.5")',
    'await player.use("0 1 0")',
    "await step(1)",
  ])
})

test("a step on a pressure plate is an action, other steps are not", () => {
  const play = new Play().holds("stone_pressure_plate").clicks([10, 64, 10]).then({ "10 65 10": "stone_pressure_plate" }).waits(5)
  play.does({ kind: "move", to: [10.5, 65, 9.4] }).then()
  play.does({ kind: "move", to: [10.5, 65, 10.3] }).then({ "10 65 10": "stone_pressure_plate[powered=true]" })
  play.does({ kind: "move", to: [10.5, 65, 10.6] }).then()
  play.does({ kind: "move", to: [10.5, 65, 12.2] }).then().waits(20).then({ "10 65 10": "stone_pressure_plate" })
  expect(play.body().slice(-4)).toEqual([
    'await player.moveTo("0.5 1 0.3")',
    "await step(2)",
    'await player.moveTo("0.5 1 2.2")',
    "await step(22)",
  ])
})

test("an undone deed leaves no trace and takes no time", () => {
  const play = withLever()
  play.capture.start()
  play.clicks([10, 65, 10]).then({ "10 65 10": "lever[face=floor,powered=true]" }).waits(2)
  play.does({ kind: "dig", action: "start_destroy_block", pos: [10, 64, 10] }).then({ "10 64 10": "air", "10 65 10": "air" }).waits(50)
  expect(play.capture.undo()).toEqual({
    what: "breaking 10 64 10",
    blocks: [
      { pos: [10, 64, 10], state: "stone" },
      { pos: [10, 65, 10], state: "lever[face=floor,powered=true]" },
    ],
  })
  play.then({ "10 64 10": "stone", "10 65 10": "lever[face=floor,powered=true]" })
  play.clicks([10, 65, 10]).then({ "10 65 10": "lever[face=floor]" })
  expect(play.body().slice(-4)).toEqual(['await player.use("0 1 0")', "await step(4)", 'await player.use("0 1 0")', "await step(1)"])
  expect(play.capture.undo()?.what).toBe("a click on 10 65 10 with lever")
  expect(play.capture.undo()?.what).toBe("a click on 10 65 10 with lever")
  expect(play.capture.undo()?.what).toContain("the start")
})

test("setting up a repeater is building, and a client that tries its other hand clicks once", () => {
  const play = withLever().holds("repeater").clicks([11, 64, 10]).then({ "11 65 10": "repeater" })
  play.clicks([11, 65, 10]).does({ kind: "use", hand: "off_hand", pos: [11, 65, 10], face: "up", at: [0.5, 0.1, 0.5] })
  play.then({ "11 65 10": "repeater[delay=2]" }).clicks([10, 65, 10]).then({ "10 65 10": "lever[face=floor,powered=true]" })
  expect(play.body()).toContain('"1 1 0": "repeater[delay=2]",')
  expect(play.body().filter((line) => line.includes("player"))).toEqual(['await player.use("0 1 0")'])
})

test("a command that names a place keeps the positions of the world", () => {
  const play = withLever()
  play.capture.start()
  play.does({ kind: "command", text: "setblock 12 65 10 stone" }).then({ "12 65 10": "stone" })
  expect(play.body()).toEqual(expect.arrayContaining(['"9 1 9": "lever[face=floor]",', 'await player.command("setblock 12 65 10 stone")']))
})

test("nothing to test is said so", () => {
  expect(() => new Play().body()).toThrow("nothing to test")
  const play = withLever()
  play.capture.start()
  expect(() => play.body()).toThrow("no action after !start")
})
