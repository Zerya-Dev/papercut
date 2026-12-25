import { afterAll, expect, test } from "vitest"
import type { Probe } from "./protocol.ts"
import type { Expected } from "./expected.ts"
import { formatExpected, parseExpected, toExpected } from "./expected.ts"
import { fakeEngine } from "./fake/engine.ts"
import { judge } from "./judge.ts"
import { resultOf } from "./result.ts"
import { type Body, type Options, run } from "./run.ts"
import { Session } from "./session.ts"
import { View } from "./view.ts"

const open: Session[] = []

afterAll(() => Promise.all(open.map((session) => session.close())))

async function play(body: Body, options: Options = {}, change = (_: Session) => {}) {
  const session = await Session.start(fakeEngine("correct"))
  open.push(session)
  change(session)
  return run(session, { file: "a.test.ts", name: "a" }, options, body)
}

const nothingSeen = (name: string, value: unknown): Expected => ({
  source: "vanilla 26.4.1",
  minecraft: "26.4.1",
  scene: [],
  changes: {},
  checks: [{ name, value }],
})

test("a player that cannot see sounds is unsupported, also where vanilla made none", async () => {
  const trial = await play(async ({ player, step, check }) => {
    await step(1)
    check("sounds", player.saw("sound"))
  })
  expect(trial.file.probes).toBeUndefined()
  expect(judge(trial, nothingSeen("sounds", []), "")).toMatchObject({
    outcome: "unsupported",
    reason: "the test player does not report sound probes",
  })
})

test("swallowing that error does not help", async () => {
  const trial = await play(async ({ player, step, check }) => {
    await step(1)
    let seen: unknown[] = []
    try {
      seen = player.entities()
    } catch {}
    check("entities", seen)
  })
  expect(judge(trial, nothingSeen("entities", []), "").outcome).toBe("unsupported")
})

test("a server can say that it has no sounds", async () => {
  const body: Body = async ({ player, check }) => check("sounds", player.saw("sound"))
  const trial = await play(body, {}, (session) => session.hello.capabilities.push("no-probe:sound"))
  expect(judge(trial, nothingSeen("sounds", []), "")).toMatchObject({
    outcome: "unsupported",
    reason: "fake-correct does not report sound probes",
  })
})

test("a server can say that it does not know an item", async () => {
  const knowsNoBuckets = (session: Session) => session.hello.capabilities.push("no-item:water_bucket")
  const hold = (item: string): Body => async ({ player, step }) => (await player.hold(item), await step())
  expect((await play(hold("minecraft:water_bucket"), {}, knowsNoBuckets)).stopped).toMatchObject({
    outcome: "unsupported",
    message: "fake-correct does not know what water_bucket does",
  })
  expect((await play(hold("stone"), {}, knowsNoBuckets)).stopped).toBeUndefined()
})

test.each<[string, Body]>([
  ["spawn", async ({ scene }) => void (await scene.spawn("cow", "0 1 0"))],
  ["seeds of mobs", async ({ scene }) => void (await scene.spawn("cow", "0 1 0", "{}", { seed: "1" }))],
  ["the inside of entities", async ({ server }) => void (await server.entities())],
  ["give", async ({ player }) => player.give("diamond", 1, { slot: "hotbar.0" })],
  ["restart", async ({ server }) => server.restart()],
  ["data packs", async ({ server }) => server.addPack("mine", {})],
  ["join during a test", async ({ player }) => (await player.leave(), await player.join())],
])("a driver that does not know %s is unsupported", async (_, body) => {
  const { stopped } = await play(body)
  expect(stopped).toMatchObject({ outcome: "unsupported" })
})

test("the places inside entities belong to the scene", async () => {
  const cow = { id: 1026, type: "cow", pos: [3.5, 65, 1.5], path: { next: 0, nodes: [[3, 65, 1]] } }
  const { file } = await play(async ({ server, check }) => check("cows", await server.entities("cow")), {}, (session) => {
    session.hello.capabilities.push("entities")
    session.entities = async () => [cow, { ...cow, type: "pig" }] as never
  })
  expect(file.checks[0]!.value).toEqual([{ ...cow, pos: [2.5, 1, 0.5], path: { next: 0, nodes: [[2, 1, 0]] } }])
})

test("a repeated test compares all values by distribution", async () => {
  const counting = (from: number): Body => {
    let next = from
    return ({ check }) => check("number", next++)
  }
  const recorded = await play(counting(0), { repeat: 30 })
  expect(recorded.file).toMatchObject({ repeat: 30, checks: [{ name: "number", value: { length: 30 } }] })
  const expected = toExpected(recorded.file.engine, resultOf(recorded.file))
  const again = parseExpected(formatExpected(new Map([["a", expected]]))).get("a")!
  expect(again).toEqual(expected)

  expect(judge(await play(counting(2), { repeat: 30 }), again, "").outcome).toBe("pass")
  const other = judge(await play(counting(100), { repeat: 30 }), again, "")
  expect(other).toMatchObject({ outcome: "fail", comparison: { equal: false, distributions: [{ name: "number", limit: 1e-6 }] } })
  expect(other.reason).toContain('check "number": expected 30 values from 0 to 29, median 15, got 30 values from 100 to 129')
})

test("a repeated test must check numbers", async () => {
  const { stopped } = await play(({ check }) => check("word", "zombie"), { repeat: 2 })
  expect(stopped?.message).toContain("each with a number")
})

test("a view follows entities, windows and items", () => {
  const view = new View()
  const probes = [
    { kind: "entity", entity: "cow", change: "appear", type: "cow", pos: [1, 2, 3], yaw: 0, pitch: 0 },
    { kind: "entity", entity: "cow", change: "move", yaw: 90 },
    { kind: "entity", entity: "cow", change: "move", head: 45, ground: true },
    { kind: "entity", entity: "cow", change: "state", health: 9, baby: true },
    { kind: "entity", entity: "cow", change: "equip", slot: "saddle", item: "saddle", count: 1 },
    { kind: "inventory", slot: "hotbar.0", item: "wheat", count: 3 },
    { kind: "window", window: "window", change: "open", type: "generic_9x3", title: "Chest" },
    { kind: "window", window: "window", change: "slot", slot: 4, item: "stone", count: 2 },
  ] as const
  for (const probe of probes) view.apply({ tick: 1, ...probe } as unknown as Probe)
  expect(view.entities.get("cow")).toMatchObject({ pos: [1, 2, 3], yaw: 90, head: 45, ground: true, health: 9, baby: true, equipment: { saddle: "saddle 1" } })
  expect(view.inventory.get("hotbar.0")).toBe("wheat 3")
  expect([...view.window!.items]).toEqual([[4, "stone 2"]])
  view.apply({ tick: 2, kind: "window", window: "window", change: "close" })
  view.apply({ tick: 2, kind: "inventory", slot: "hotbar.0" })
  view.apply({ tick: 2, kind: "entity", entity: "cow", change: "disappear" })
  expect([view.window, view.inventory.size, view.entities.size]).toEqual([undefined, 0, 0])
})

test("only what the open window shows is put into it", async () => {
  const view = new View()
  const slots = ["player.crafting.result", "armor.head", "hotbar.0"].map((slot) => ({ kind: "inventory", slot, item: "diamond", count: 3 }))
  const opened = { kind: "window", window: "window", change: "open", type: "generic_9x3", title: "Chest" }
  for (const probe of [...slots, opened]) view.apply({ tick: 1, ...probe } as unknown as Probe)
  const clicked: unknown[] = []
  const trial = await play(async ({ player }) => player.window()!.put("diamond"), {}, (session) => {
    session.knowledge = () => view
    session.act = async (_, action) => clicked.push(action.kind === "click" && action.slot)
  })
  expect(trial.stopped).toBeUndefined()
  expect(clicked).toEqual(["hotbar.0", "0"])
})
