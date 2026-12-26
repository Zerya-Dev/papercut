import { type ChildProcess, spawn } from "node:child_process"
import { availableParallelism } from "node:os"
import { setTimeout as sleep } from "node:timers/promises"
import { isDeepStrictEqual } from "node:util"
import { AIR, formatPos } from "./blocks.ts"
import type { Engine } from "./engines.ts"
import { Failure, messageOf } from "./failure.ts"
import type { Event, Face, Pos } from "./protocol.ts"
import { RpcError } from "./rpc.ts"
import { type Seen, Session } from "./session.ts"

const PLAYERS = ["Alice", "Bob", "Carol", "Dave"] as const
/** Tests of this check need the machine for themselves. */
const BUSY_PROCESSES = Number(process.env.MPT_BUSY_PROCESSES ?? availableParallelism())
const STONE: Pos = [1, 65, 3]
const LEVER: Pos = [1, 66, 3]
const LAMP: Pos = [2, 65, 3]
const UP: Face = "up"

type Scene = Record<string, string>
type BlockEvent = Extract<Event, { kind: "block" }>

interface ServerBlocks {
  blocks: { pos: Pos; state: string }[]
  /** Changes that the server will only tell in the next tick. */
  unsent: Pos[]
}

/** Returns a line about what it did. */
type Check = (session: Session) => Promise<string>

const LEVER_AND_LAMP: Scene = {
  [formatPos(STONE)]: "stone",
  [formatPos(LEVER)]: "lever[face=floor]",
  [formatPos(LAMP)]: "redstone_lamp",
}

/** These need the extension `vanilla:blocks`, which tells what the server has, or vanilla's commands. */
const ONLY_VANILLA: ReadonlySet<Check> = new Set([markersAreHonest, manyChanges, nothingLeaks])

const CHECKS: [string, Check][] = [
  ["a step handles the packets it names and no others", namedPackets],
  ["repeats with delays, while the machine is busy", repeats],
  ["a marker comes when everything of its tick is sent", markersAreHonest],
  ["many changes in one tick", manyChanges],
  ["a command and a click of two people, in both orders", race],
  ["one step of ten ticks is like ten steps", splitSteps],
  ["nothing leaks through a reset", nothingLeaks],
  ["requests that must fail", refusals],
  ["somebody leaves and joins again", comeBack],
  ["somebody is thrown out", thrownOut],
]

/** Whether the driver of this engine keeps the promises of docs/protocol.md that a scene in the suite cannot test. */
export async function checkDriver(engine: Engine, say: (line: string) => void): Promise<boolean> {
  const session = await Session.start(engine)
  const { extensions } = session.hello
  let failed = 0
  try {
    await session.join(PLAYERS)
    for (const [name, check] of CHECKS) {
      if (ONLY_VANILLA.has(check) && !extensions.includes("vanilla:blocks")) {
        say(`skipped  ${name}: ${engine.name} cannot say what it has`)
        continue
      }
      const started = performance.now()
      try {
        const result = await check(session)
        say(`ok       ${name}: ${result}, ${((performance.now() - started) / 1000).toFixed(1)} s`)
      } catch (error) {
        failed++
        say(`FAILED   ${name}: ${messageOf(error)}`)
        if (session.broken) break
      }
    }
    if (failed) say(session.log)
  } finally {
    await session.close()
  }
  return failed === 0
}

function expect(what: string, actual: unknown, expected: unknown): void {
  if (isDeepStrictEqual(actual, expected)) return
  throw new Failure("fail", `${what}:\n  expected ${shortened(expected)}\n  got      ${shortened(actual)}`)
}

function expectSame(what: string, actual: readonly string[], expected: readonly string[]): void {
  const missing = expected.filter((line) => !actual.includes(line))
  const more = actual.filter((line) => !expected.includes(line))
  expect(what, { missing, more, count: actual.length }, { missing: [], more: [], count: expected.length })
}

const shortened = (value: unknown): string => {
  const text = JSON.stringify(value) ?? "nothing"
  return text.length > 600 ? `${text.slice(0, 600)}...` : text
}

const begin = (session: Session, seed = "0") => session.reset(seed, "driver check")

const place = (session: Session, scene: Scene) =>
  session.scene(Object.entries(scene).map(([pos, state]) => ({ pos: pos.split(" ").map(Number) as Pos, state })))

const say = (session: Session, player: string, text: string) => session.act(player, { kind: "command", text })

const click = (session: Session, player: string, pos: Pos) => session.act(player, { kind: "use", pos, face: UP })

const blocksIn = (events: readonly Event[] = []) => events.filter((event): event is BlockEvent => event.kind === "block")

/** The order of the events inside a tick means nothing. */
const byTick = (events: readonly Event[]) => events.map((event) => JSON.stringify(event)).sort()

/** Without the repetition that the one who clicked may get. */
function statesAt(events: readonly Event[] | undefined, pos: Pos): [tick: number, state: string][] {
  const states = blocksIn(events).filter((event) => formatPos(event.pos) === formatPos(pos))
  return states.filter(({ tick, state }, index) => states[index - 1]?.tick !== tick || states[index - 1]?.state !== state)
    .map(({ tick, state }) => [tick, state])
}

/** Returns what Dave sees while somebody else clicks. */
async function leverAndLamp(session: Session, player: string, pause: () => Promise<unknown>): Promise<Event[]> {
  const seen: Event[] = []
  const step = async (ticks: number) => {
    await pause()
    seen.push(...(await session.step(ticks)).Dave!)
  }
  await begin(session)
  await place(session, LEVER_AND_LAMP)
  await step(1)
  await click(session, player, LEVER)
  await step(5)
  await click(session, player, LEVER)
  await step(10)
  return seen
}

async function namedPackets(session: Session): Promise<string> {
  const [player] = PLAYERS
  await begin(session)
  await place(session, LEVER_AND_LAMP)
  await session.step(1)
  const before = session.packetCounts()
  const first = await click(session, player, LEVER)
  await click(session, player, LEVER)
  const lever = "lever[face=floor,facing=north,powered="
  const seen = [
    await session.step(1, { ...before, [player]: first }),
    await session.step(1, { ...before, [player]: first }),
    await session.step(1),
  ]
  expect("the lever", seen.map((events) => statesAt(events[player], LEVER)), [[[2, `${lever}true]`]], [], [[4, `${lever}false]`]]])

  const counts = session.packetCounts()
  const expected = { ...counts, [player]: counts[player]! + first - before[player]! }
  const [events] = await Promise.all([session.step(1, expected), sleep(50).then(() => click(session, player, LEVER))])
  expect("a click that was still under way", statesAt(events[player], LEVER), [[5, `${lever}true]`]])
  return "three clicks"
}

async function repeats(session: Session): Promise<string> {
  const count = 50
  const busy: ChildProcess[] = Array.from({ length: BUSY_PROCESSES }, () =>
    spawn(process.execPath, ["-e", "for (;;);"], { stdio: "ignore" }))
  try {
    const expected = byTick(await leverAndLamp(session, PLAYERS[0], async () => {}))
    for (let repeat = 1; repeat <= count; repeat++) {
      const seen = await leverAndLamp(session, PLAYERS[repeat % 3]!, () => sleep(Math.random() ** 4 * 20))
      expectSame(`repeat ${repeat}`, byTick(seen), expected)
    }
    return `${count} times ${expected.length} events`
  } finally {
    for (const process of busy) process.kill("SIGKILL")
  }
}

/** A clock and pistons, so that something changes in most ticks. Vanilla gets falling sand and water as well. */
function machine(session: Session): Scene {
  const scene: Scene = {}
  for (let x = -12; x <= 12; x++) for (let z = -12; z <= 12; z++) scene[`${x} 64 ${z}`] = "stone"
  for (const [x, z, facing] of [[0, 5, "west"], [1, 5, "west"], [2, 6, "east"], [1, 6, "east"]]) {
    scene[`${x} 65 ${z}`] = `repeater[facing=${facing},delay=1]`
  }
  for (const [x, z] of [[-1, 5], [-1, 6], [3, 5], [3, 6], [0, 6]]) scene[`${x} 65 ${z}`] = "redstone_wire"
  const isVanilla = session.hello.extensions.includes("vanilla:blocks")
  for (let x = -8; x <= 8; x += 2) {
    scene[`${x} 65 -4`] = "sticky_piston[facing=up]"
    scene[`${x} 66 -4`] = "slime_block"
    if (isVanilla) scene[`${x} 72 -8`] = "sand"
  }
  if (isVanilla) scene["-6 66 0"] = "water"
  return scene
}

/** What a player knows at a marker is what the server has, except for what it will only send in the next tick. */
async function compareWithServer(session: Session, player: string): Promise<{ compared: number; unsent: string[] }> {
  const { blocks, unsent } = await session.ask<ServerBlocks>("vanilla:blocks", { from: [-20, 40, -20], to: [20, 90, 20] })
  const real = new Map(blocks.map(({ pos, state }) => [formatPos(pos), state]))
  const known = new Map((await session.blocksOf(player)).map(({ pos, state }) => [formatPos(pos), state]))
  const later = new Set(unsent.map(formatPos))
  // A piston does not send the moving blocks it sets: a client works them out from the piston's block event.
  const different = [...new Set([...real.keys(), ...known.keys()])]
    .filter((pos) => real.get(pos) !== known.get(pos) && !later.has(pos) && !real.get(pos)?.startsWith("moving_piston"))
    .map((pos) => ({ pos, server: real.get(pos) ?? AIR, player: known.get(pos) ?? AIR }))
  expect(`what ${player} does not know at tick ${session.tick}`, different, [])
  return { compared: real.size, unsent: [...later] }
}

async function markersAreHonest(session: Session): Promise<string> {
  const ticks = 60
  let late: string[] = []
  let compared = 0
  let delayed = 0
  await begin(session)
  await place(session, machine(session))
  for (let tick = 1; tick <= ticks; tick++) {
    if (tick === 3) await say(session, "Bob", "setblock 0 65 5 redstone_block")
    if (tick === 6) await say(session, "Bob", "setblock 0 65 5 repeater[facing=west]")
    if (tick % 7 === 0) await say(session, "Alice", "fill -8 65 -5 8 65 -5 redstone_block")
    if (tick % 7 === 3) await say(session, "Bob", "fill -8 65 -5 8 65 -5 air")
    const seen = await session.step(1)
    let unsent: string[] = []
    for (const player of PLAYERS) {
      const told = new Set(blocksIn(seen[player]).map(({ pos }) => formatPos(pos)))
      expect(`what ${player} should have learnt in tick ${tick}`, late.filter((pos) => !told.has(pos)), [])
      const result = await compareWithServer(session, player)
      compared += result.compared
      unsent = result.unsent
    }
    delayed += unsent.length
    late = unsent
  }
  return `${ticks} ticks, ${compared} blocks compared, ${delayed} came a tick later`
}

async function manyChanges(session: Session): Promise<string> {
  const count = 32 * 32 * 20
  await begin(session)
  await session.step(1)
  await say(session, PLAYERS[0], "fill -16 70 -16 15 89 15 stone")
  const seen = await session.step(1)
  for (const player of PLAYERS) {
    const placed = blocksIn(seen[player]).filter(({ tick, state }) => tick === 2 && state === "stone")
    expect(`changes seen by ${player}`, new Set(placed.map(({ pos }) => formatPos(pos))).size, count)
    await compareWithServer(session, player)
  }
  return `${count} changes`
}

/** Commands go first, whichever packet was faster. */
async function race(session: Session): Promise<string> {
  const count = 20
  const command = () => say(session, "Bob", `setblock ${formatPos(LEVER)} lever[face=floor,powered=true]`)
  const press = () => click(session, "Alice", LEVER)
  for (let turn = 0; turn < count; turn++) {
    await begin(session)
    await place(session, LEVER_AND_LAMP)
    await session.step(1)
    for (const act of turn % 2 ? [press, command] : [command, press]) await act()
    const seen = blocksIn((await session.step(3)).Carol)
    expect("the lever", statesAt(seen, LEVER).at(-1), [2, "lever[face=floor,facing=north,powered=false]"])
  }
  return `${count} races`
}

async function splitSteps(session: Session): Promise<string> {
  const run = async (size: number): Promise<string[]> => {
    const events: Event[] = []
    await begin(session, "7")
    await place(session, machine(session))
    await say(session, "Bob", "setblock 0 65 5 redstone_block")
    for (let tick = 0; tick < 40; tick += size) events.push(...(await session.step(size)).Dave!)
    return byTick(events)
  }
  const [small, big] = [await run(1), await run(10)]
  expectSame("events", small, big)
  return `${small.length} events`
}

/** What commands say about the world and the player in the first tick after a reset. */
async function describeWorld(session: Session): Promise<string[]> {
  await begin(session)
  for (const text of [
    "data get entity @s", "execute if entity @e[type=!player]", "gamerule random_tick_speed", "time query gametime", "time query day",
    "random value 1..1000000 a:b", "scoreboard objectives list", "loot give @s loot blocks/gravel", "data get entity @s Inventory",
  ]) await say(session, PLAYERS[0], text)
  return messagesIn(await session.step(1)).map((text) => text.replace(/UUID: \[I;[^\]]*\]/, "UUID"))
}

const messagesIn = (seen: Seen): string[] =>
  seen[PLAYERS[0]]!.flatMap((event) => (event.kind === "message" ? [event.text] : []))

async function nothingLeaks(session: Session): Promise<string> {
  const before = await describeWorld(session)
  await begin(session)
  await place(session, machine(session))
  for (const text of [
    "summon tnt 0 70 0 {fuse:30}", "summon item 3 70 3 {Item:{id:stone,count:1}}", "time set midnight", "weather thunder",
    "gamerule random_tick_speed 1000", "schedule function a:b 5", "gamemode survival Alice", "effect give Alice speed 100",
    "xp add Alice 100", "random value 1..1000000 a:b", "scoreboard objectives add x dummy", "attribute Alice scale base set 2",
    "tp Alice 5 80 5",
  ]) {
    await say(session, PLAYERS[0], text)
    await session.step(1)
  }
  await begin(session)
  await place(session, {})
  const seen = await session.step(60)
  for (const player of PLAYERS) {
    expect(`events that ${player} saw in an empty world`, seen[player], [])
    expect("blocks in an empty world", (await compareWithServer(session, player)).compared, 0)
  }
  expect("the world after a reset", await describeWorld(session), before)
  return "an empty world, and commands say the same"
}

async function refusals(session: Session): Promise<string> {
  const refused = async (what: string, code: string, request: () => Promise<unknown>) => {
    const answer = await request().then(() => "accepted", (error: unknown) => (error instanceof RpcError ? error.code : messageOf(error)))
    expect(what, answer, code)
  }
  await begin(session)
  await refused("an unknown block", "invalid", () => place(session, { [formatPos(STONE)]: "stone", [formatPos(LEVER)]: "no_such_block" }))
  await refused("an unknown property", "invalid", () => place(session, { [formatPos(STONE)]: "stone[lit=true]" }))
  await refused("a seed that is no number", "invalid", () => session.ask("reset", { seed: "x" }))
  await refused("an unknown method", "unsupported", () => session.ask("teleport", {}))
  const counts = session.packetCounts()
  // More than a few, because the player may answer to a keep-alive meanwhile.
  await refused("packets that never come", "timeout", () => session.step(1, { ...counts, [PLAYERS[0]]: counts[PLAYERS[0]]! + 100 }))
  const seen = await session.step(1)
  expect("blocks from the refused scenes", PLAYERS.flatMap((player) => blocksIn(seen[player])), [])
  return "five of them, and the world is as before"
}

async function comeBack(session: Session): Promise<string> {
  const player = PLAYERS[3]
  await session.leaveNow(player)
  await session.step(1)
  await session.join([player])
  const events = await leverAndLamp(session, PLAYERS[0], async () => {})
  expect("ticks in which the lever changed", statesAt(events, LEVER).map(([tick]) => tick), [1, 2, 7])
  return "and sees the lever"
}

async function thrownOut(session: Session): Promise<string> {
  const [guest] = await session.invite(["Guest"], async () => void (await session.step(1)))
  const taken = await session.invite(["Guest"], async () => void (await session.step(1)))
  await session.step(1)
  expect("the first guest was told why", typeof session.goodbye(guest!), "string")
  expect("the second guest", session.goodbye(taken[0]!), undefined)
  await session.dismiss()
  return "for somebody with the same name"
}
