import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { setTimeout as sleep } from "node:timers/promises"
import { afterEach, expect, test, vi } from "vitest"
import { fakeEngine } from "./fake/engine.ts"
import type { Behaviour } from "./fake/world.ts"
import { messageOf } from "./failure.ts"
import { type Body, type Context, type Options, run } from "./run.ts"
import { Session } from "./session.ts"
import { Sessions } from "./sessions.ts"

const open: Session[] = []
const LAMP = { "0 0 0": "stone", "0 1 0": "lever[face=floor]", "1 0 0": "redstone_lamp" }

afterEach(async () => {
  await Promise.all(open.splice(0).map((session) => session.close()))
})

async function start(behaviour: Behaviour = "correct"): Promise<Session> {
  const session = await Session.start(fakeEngine(behaviour))
  open.push(session)
  return session
}

const lineOf = (error: Error): number => Number(/run\.test\.ts:(\d+)/.exec(error.stack!)![1])

async function outcomeOf(session: Session, body: Body, options: Options = {}) {
  const { file, stopped } = await run(session, { file: "a.test.ts", name: "a" }, options, body)
  return { file, reason: stopped && messageOf(stopped), outcome: stopped && "outcome" in stopped ? stopped.outcome : undefined }
}

test("the run file holds what was done and seen, relative to the scene", async () => {
  const { file, reason } = await outcomeOf(await start(), async ({ scene, player, step, until, check }) => {
    await scene.place(LAMP)
    await player.use("0 1 0")
    const ticks = await until({ "1 0 0": "redstone_lamp[lit=true]" }, { max: 5 })
    check("lamp", player.block("1 0 0"))
    check("ticks", ticks)
    await step(2)
  })
  expect(reason).toBeUndefined()
  expect(file.scene[2]).toEqual({ pos: [1, 0, 0], state: "redstone_lamp[lit=false]" })
  expect(file.operations).toEqual([
    { tick: 0, kind: "join", player: "Tester" },
    { tick: 1, kind: "act", player: "Tester", action: { kind: "use", pos: [0, 1, 0], face: "up" } },
    {
      tick: 1,
      kind: "step",
      ticks: 1,
      until: { player: "Tester", blocks: [{ pos: [1, 0, 0], state: "redstone_lamp[lit=true]" }] },
    },
    { tick: 2, kind: "step", ticks: 2 },
  ])
  expect(file.observed.Tester).toContainEqual({ tick: 2, kind: "block", pos: [1, 0, 0], state: "redstone_lamp[lit=true]" })
  expect(file.checks).toEqual([
    { tick: 2, name: "lamp", value: "redstone_lamp[lit=true]" },
    { tick: 2, name: "ticks", value: 1 },
  ])
  expect(file.lastTick).toBe(4)
})

test("the digest is another one when a change comes a tick late", async () => {
  const digestAfter = async (behaviour: Behaviour, ticks: number) => {
    let digest = ""
    await outcomeOf(await start(behaviour), async ({ scene, player, step }) => {
      await scene.place(LAMP)
      await player.use("0 1 0")
      await step(ticks)
      digest = player.digest()
    })
    return digest
  }
  const digest = await digestAfter("correct", 4)
  expect(digest).toMatch(/^[0-9a-f]{16}$/)
  expect(await digestAfter("correct", 4)).toBe(digest)
  expect(await digestAfter("late", 4)).not.toBe(digest)
})

test("a second run on the same server starts from an empty world", async () => {
  const session = await start()
  const body: Body = async ({ scene, player, step }) => {
    await scene.place(LAMP)
    await player.use("0 1 0")
    await step(3)
  }
  const first = await outcomeOf(session, body)
  const second = await outcomeOf(session, body)
  expect(second).toEqual(first)
  expect(session.broken).toBe(false)
})

test("a server that asks for it learns which test each reset starts", async () => {
  const folder = mkdtempSync(join(tmpdir(), "mpt-names-"))
  try {
    const tests = join(folder, "tests")
    const session = await Session.start(fakeEngine("correct", { tests }))
    open.push(session)
    const before = Date.now()
    for (const name of ["first", 'the "second"']) await run(session, { file: "a.test.ts", name }, {}, ({ step }) => step(1))
    const lines = readFileSync(tests, "utf8").trim().split("\n").map((line) => JSON.parse(line) as { at: number; test: string })
    expect(lines.map((line) => line.test)).toEqual(["first", 'the "second"'])
    expect(lines[0]!.at).toBeGreaterThanOrEqual(before)
    expect(lines[1]!.at).toBeLessThanOrEqual(Date.now())
  } finally {
    rmSync(folder, { recursive: true })
  }
})

const lampAt = (x: number) => ({ [`${x - 1} 0 0`]: "stone", [`${x - 1} 1 0`]: "lever[face=floor]", [`${x} 0 0`]: "redstone_lamp" })

test("a change at the edge of what the player sees ends the run", async () => {
  const body = (x: number): Body => async ({ scene, player, step }) => {
    await scene.place(lampAt(x))
    await player.use(`${x - 1} 1 0`)
    await step(3)
  }
  const session = await start()
  expect((await outcomeOf(session, body(61))).reason).toBeUndefined()
  expect(await outcomeOf(session, body(62))).toMatchObject({
    outcome: "error",
    reason: expect.stringMatching(/^tick 2: a block changed at 62 0 0, at the edge of the chunks Tester has loaded.*room: "large"/),
  })
})

test("only a test that asks for it gets a large room and another server", async () => {
  const sessions = new Sessions()
  const engine = fakeEngine("correct")
  const body: Body = async ({ scene, player, step }) => {
    await scene.place(lampAt(100))
    await player.use("99 1 0")
    await step(3)
  }
  try {
    const usual = await sessions.get(engine, ["Tester"])
    const refused = await outcomeOf(usual, body)
    expect(refused).toMatchObject({ outcome: "setup-failed", reason: expect.stringContaining('A test with { room: "large" } has room from -161 -128 -161 to 174 255 174') })
    const large = await sessions.get(engine, ["Tester"], "large")
    expect((await outcomeOf(large, body, { room: "large" })).reason).toBeUndefined()
    expect(await sessions.get(engine, ["Tester"], "large")).toBe(large)
    expect(await sessions.get(engine, ["Tester"])).not.toBe(large)
    await expect(sessions.get({ ...engine, withoutDriver: true }, ["Tester"], "large")).rejects.toMatchObject({ outcome: "unsupported" })
  } finally {
    await sessions.close()
  }
})

test("a reset that leaves blocks is a failed setup", async () => {
  const session = await start("dirty")
  const body: Body = ({ scene }) => scene.place(LAMP)
  expect((await outcomeOf(session, body)).outcome).toBeUndefined()
  expect(await outcomeOf(session, body)).toMatchObject({ outcome: "setup-failed", reason: expect.stringContaining("after reset") })
})

test("an unknown block is a failed setup", async () => {
  const result = await outcomeOf(await start(), ({ scene }) => scene.place({ "0 0 0": "cheese" }))
  expect(result).toMatchObject({ outcome: "setup-failed", reason: "scene refused: unknown block cheese" })
})

test("a missing await is an error, wherever it is", async () => {
  const between = await outcomeOf(await start(), async ({ player, step }) => {
    void player.use("0 1 0")
    await step(2)
  })
  expect(between).toMatchObject({ outcome: "error", reason: "step(2) started during use by Tester: await every operation" })
  const last = await outcomeOf(await start(), async ({ step }) => void step(2))
  expect(last).toMatchObject({ outcome: "error", reason: "the test ended during step(2): await every operation" })
})

test("a failure stays a failure when the test catches it", async () => {
  const { outcome } = await outcomeOf(await start("nothing"), async ({ scene, step }) => {
    await scene.place(LAMP)
    await step().catch(() => {})
  })
  expect(outcome).toBe("setup-failed")
  const late = await outcomeOf(await start("static"), async ({ scene, until, step }) => {
    await scene.place(LAMP)
    await until({ "1 0 0": "redstone_lamp[lit=true]" }, { max: 1 }).catch(() => {})
    await step().catch(() => {})
  })
  expect(late.reason).toContain("expected redstone_lamp[lit=true] within 1 ticks")
})

test("an action refused among others is the last operation, and its line is in the message", async () => {
  let line = 0
  const refused = async (after: (context: Context) => Promise<unknown>) => {
    const { file, stopped } = await run(await start(), { file: "run.test.ts", name: "a" }, {}, async (context) => {
      const { scene, player } = context
      await scene.place(LAMP)
      await player.use("0 1 0")
      line = lineOf(new Error()) + 1
      await player.attack("cow")
      await player.use("0 1 0")
      await player.use("0 1 0")
      await after(context)
    })
    expect(messageOf(stopped)).toBe(`internal: there is no cow (run.test.ts:${line})`)
    expect(file.operations.at(-1)).toMatchObject({ kind: "act", action: { kind: "attack", entity: "cow" }, source: { line } })
    expect(file.operations).toHaveLength(3)
    expect(file.lastTick).toBe(1)
  }
  await refused(({ step }) => step(3))
  await refused(async () => {})
})

test("a server that dies between actions of one tick is an error with its last words", async () => {
  const session = await start("crash-between")
  let uses = 0
  const { reason, outcome } = await outcomeOf(session, async ({ scene, player, step }) => {
    await scene.place(LAMP)
    while (!session.broken) {
      await player.use("0 1 0")
      if (++uses % 10 === 0) await sleep(1)
    }
    await player.use("0 1 0")
    await step()
  })
  expect(uses).toBeGreaterThan(1)
  expect({ reason, outcome }).toEqual({ outcome: "error", reason: "the server exited with 3: fake server: segmentation fault" })
})

/** Answers each action late, and remembers that it did. */
function answerLate(session: Session): string[] {
  const happened: string[] = []
  const act = session.act.bind(session)
  vi.spyOn(session, "act").mockImplementation(async (...action) => {
    const sent = await act(...action)
    await sleep(20)
    happened.push("action")
    return sent
  })
  return happened
}

test("what a test reads itself waits for the actions before it", async () => {
  const session = await start()
  const happened = answerLate(session)
  const { reason } = await outcomeOf(session, async ({ scene, player }) => {
    await scene.place(LAMP)
    await player.use("0 1 0")
    await player.use("0 1 0")
    expect(happened).toEqual([])
    await player.received()
    happened.push("read")
  })
  expect(reason).toBeUndefined()
  expect(happened).toEqual(["action", "action", "read"])
})

test("no action is on its way any more when a test ends, also when it throws", async () => {
  for (const problem of [undefined, "oops"]) {
    const session = await start()
    const happened = answerLate(session)
    const { reason } = await outcomeOf(session, async ({ scene, player }) => {
      await scene.place(LAMP)
      await player.use("0 1 0")
      if (problem) throw new Error(problem)
    })
    expect(happened).toEqual(["action"])
    if (problem) expect(reason).toContain(problem)
    else expect(reason).toBeUndefined()
  }
})

test("an exception in the test names its line", async () => {
  const { reason } = await outcomeOf(await start(), () => {
    throw new TypeError("oops")
  })
  expect(reason).toMatch(/^oops \(.*run\.test\.ts:\d+\)$/)
})

test("a scene cannot grow after the first action", async () => {
  const { reason } = await outcomeOf(await start(), async ({ scene, step }) => {
    await step()
    await scene.place(LAMP)
  })
  expect(reason).toBe("place the whole scene before the first action")
})

test("waiting too many ticks stops the run", async () => {
  const { reason } = await outcomeOf(await start("static"), async ({ scene, player, until }) => {
    await scene.place(LAMP)
    await player.use("0 1 0")
    await until({ "1 0 0": "redstone_lamp[lit=true]" }, { max: 7 })
  })
  expect(reason).toBe("tick 8, 1 0 0: expected redstone_lamp[lit=true] within 7 ticks, got redstone_lamp[lit=false]")
})

const press: Body = async ({ scene, player, step }) => {
  await scene.place(LAMP)
  await player.use("0 1 0")
  await step(3)
}

test("a server that counts ticks wrong is an error", async () => {
  const several: Body = async ({ scene, player, step }) => {
    await scene.place(LAMP)
    await player.use("0 1 0")
    await step(3)
  }
  expect(await outcomeOf(await start("short"), several)).toMatchObject({
    outcome: "error",
    reason: "the driver was asked for 3 ticks from tick 1, but reports tick 3",
  })
  const { outcome, reason } = await outcomeOf(await start("misnumbered"), several)
  expect(outcome).toBe("error")
  expect(reason).toMatch(/Tester saw something at tick \d+, outside of/)
})

test("a server that hangs is an error, never a result", async () => {
  const session = await start("hang")
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
  try {
    const result = await outcomeOf(session, async ({ scene, player, step }) => {
      await scene.place(LAMP)
      await player.use("0 1 0")
      const stepping = step(3)
      vi.advanceTimersByTime(500)
      await stepping
    }, { timeout: 500 })
    expect(result).toMatchObject({ outcome: "error", reason: "timeout: 0.5 s passed, during step(3), after tick 1" })
  } finally {
    vi.useRealTimers()
  }
})

test("a long test does not block the thread at its end", async () => {
  let turns = 0
  let counting: NodeJS.Immediate | undefined
  const count = () => {
    turns++
    counting = setImmediate(count)
  }
  const { file, reason } = await outcomeOf(await start(), async ({ step }) => {
    for (let index = 0; index < 2_000; index++) await step()
    counting = setImmediate(count)
  })
  clearImmediate(counting)
  expect(reason).toBeUndefined()
  expect(file.lastTick).toBe(2_001)
  expect(turns).toBeGreaterThanOrEqual(20)
})

test("a server that crashes is an error with its last words", async () => {
  const session = await start("crash")
  expect(await outcomeOf(session, press)).toMatchObject({
    outcome: "error",
    reason: "the server exited with 3: fake server: segmentation fault",
  })
  expect(session.broken).toBe(true)
})

test("a kicked player stops the run", async () => {
  const session = await start("kick")
  expect((await outcomeOf(session, press)).reason).toBe(
    "tick 2, Tester: expected connected, got disconnected: flying is not allowed",
  )
  expect(session.broken).toBe(true)
})

test("a command that the engine does not know is unsupported", async () => {
  const report = await outcomeOf(await start("commandless"), async ({ player, step }) => {
    await player.command("gamerule random_tick_speed 1000")
    await step()
  })
  expect(report).toMatchObject({ outcome: "unsupported", reason: expect.stringContaining('the command "/gamerule random_tick_speed 1000"') })
  const lack = await outcomeOf(await start("commandless"), async ({ player, step }) => {
    await player.command("give @s stone[damage=1]")
    await step()
  })
  expect(lack).toMatchObject({ outcome: "unsupported", reason: "Fake-commandless has no components yet" })
  const guess = await outcomeOf(await start("commandless"), async ({ player, step, check }) => {
    await player.command("hello", { mayBeUnknown: true })
    await step()
    check("answer", player.messages().at(-1))
  })
  expect(guess).toMatchObject({ outcome: undefined, file: { checks: [{ value: "hello<--[HERE]" }] } })
})

test("an engine without exact steps is unsupported", async () => {
  expect((await outcomeOf(await start("unsupported"), press)).outcome).toBe("unsupported")
})

test("two players act and see on their own", async () => {
  const { file, reason } = await outcomeOf(
    await start(),
    async ({ scene, players, step }) => {
      await scene.place({ "0 0 0": "stone" })
      await players.Alex!.hold("stone")
      await players.Alex!.use("0 0 0")
      await step()
      await players.Sam!.break("0 1 0")
      await step()
    },
    { players: ["Alex", "Sam"] },
  )
  expect(reason).toBeUndefined()
  expect(file.observed.Sam).toEqual(file.observed.Alex)
  expect(file.observed.Sam).toContainEqual({ tick: 3, kind: "block", pos: [0, 1, 0], state: "air" })
})

test("visitors come in together, and are gone when the next test begins", async () => {
  const session = await start()
  const body: Body = async ({ scene, server, player, step, check }) => {
    await scene.place(LAMP)
    const visitors = await server.visit(["Ann", "Ben"])
    const ids = []
    for (const visitor of visitors) ids.push((await visitor.welcome()).uuid)
    check("ids", ids)
    check("faults", (await visitors[0]!.received()).faults)
    await player.use("0 1 0")
    await step(3)
    check("still here", visitors.map((visitor) => visitor.goodbye()))
  }
  const first = await outcomeOf(session, body)
  expect(first.reason).toBeUndefined()
  expect(first.file.checks.map(({ value }) => value)).toEqual([["id of Ann", "id of Ben"], [], [null, null]])
  expect(first.file.observed).not.toHaveProperty("Ann")
  const { file, reason } = await outcomeOf(session, async ({ step }) => {
    await step(1)
  })
  expect(reason).toBeUndefined()
  expect(file.observed.Tester).toEqual([])
})

test("visitors of the last test are gone before new players join, which takes ticks", async () => {
  const session = await start()
  const first = await outcomeOf(session, async ({ server, step }) => {
    await server.visit(["Ann"])
    await step(3)
  })
  expect(first.reason).toBeUndefined()
  const { reason } = await outcomeOf(session, async ({ step }) => step(1), { players: ["Tester", "Sam"] })
  expect(reason).toBeUndefined()
})

test("a visitor with a taken name replaces the first one", async () => {
  const { file, reason } = await outcomeOf(await start(), async ({ server, step, check }) => {
    const [first] = await server.visit(["Twin"])
    const [second] = await server.visit(["Twin"])
    await step(1)
    check("goodbyes", [first!.goodbye(), second!.goodbye()])
  })
  expect(reason).toBeUndefined()
  expect(file.checks[0]!.value).toEqual(["somebody else has your name", null])
})

test("broken packets of a visitor end the visit and not the test", async () => {
  const { file, reason } = await outcomeOf(await start(), async ({ server, step, check }) => {
    const [visitor] = await server.visit(["Noise"])
    await visitor!.send([Buffer.from("oops"), Buffer.from("again")])
    await step(1)
    check("goodbye", visitor!.goodbye())
    await step(1)
    check("status", await server.status())
  })
  expect(reason).toBeUndefined()
  expect(file.checks.map(({ value }) => value)).toEqual(["that is not a packet", { minecraft: "26.4.1", protocol: 1, pong: true }])
})

test("callers may send anything, and the server can still be used", async () => {
  const { reason, file } = await outcomeOf(await start(), async ({ server, check }) => {
    await server.call(Array.from({ length: 120 }, (_, index) => Buffer.from(`noise ${index}\n`)))
    check("status", (await server.status()).pong)
  })
  expect(reason).toBeUndefined()
  expect(file.checks[0]!.value).toBe(true)
})

test("the end of a server is a check, and the next test needs another one", async () => {
  const session = await start()
  const { file, reason } = await outcomeOf(session, async ({ server, check }) => check("exit code", await server.end()))
  expect(reason).toBeUndefined()
  expect(file.checks[0]!.value).toBe("0")
  expect(session.worn).toBe(true)
})

test("the run file says whether packets were compressed", async () => {
  const session = await Session.start(fakeEngine("correct"), undefined, undefined, 256)
  open.push(session)
  const { file } = await outcomeOf(session, async ({ step }) => step(1), { compression: 256 })
  expect(file.notes).toEqual(["packets from 256 bytes on were compressed"])
  const other = await outcomeOf(await start(), async ({ step }) => step(1), { compression: 256 })
  expect(other.file.notes).toEqual(["the server does not compress packets"])
})
