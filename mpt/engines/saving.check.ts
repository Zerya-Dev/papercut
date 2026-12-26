// Broken worlds, foreign worlds and a server that is killed while it saves. The suite cannot ask this, because Papercut
// decides here on its own: it never makes a chunk anew that it cannot read. `node mpt/engines/saving.check.ts vanilla`
// plays the cases in which vanilla does the same, to show that the check itself is right.
import { deepStrictEqual, match, ok, rejects, strictEqual } from "node:assert"
import { type ChildProcess, spawn } from "node:child_process"
import { once } from "node:events"
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { setTimeout as sleep } from "node:timers/promises"
import { findEngine, prepare } from "../src/engines.ts"
import { messageOf } from "../src/failure.ts"
import type { Action, Pos } from "../src/protocol.ts"
import { byte, type Compound, compound, double, find, float, get, int, list, SavedWorld, set, short, type Tag, text } from "../src/saved/index.ts"
import { Session, TestPlayers } from "../src/session.ts"

const PLAYER = "Alice"
const [name = "papercut", times = "100"] = process.argv.slice(2)
const isVanilla = name === "vanilla"

/** The block in a whole chunk, and the one in the chunk that each case breaks, far from where players join. */
const WHOLE: Pos = [4, 64, 4]
const BROKEN: Pos = [20 * 16 + 4, 64, 20 * 16 + 4]
const [X, Z] = [20, 20]
const LEVEL = "level.dat"
/** The experience of the player, by which an older copy of the file is known from a new player. */
const LEVELS = 7
const RULES = "data/minecraft/game_rules.dat"
const SETTINGS = "data/minecraft/world_gen_settings.dat"

const COLORS = ["white", "orange", "magenta", "light_blue", "yellow", "lime", "pink", "gray", "light_gray", "cyan", "purple", "blue", "brown", "green", "red", "black"]
const colorOf = (version: number): string => `${COLORS[version % COLORS.length]}_wool`
/** Eleven layers of one chunk. */
const PER_CHUNK = 11 * 256

interface Case {
  break(world: SavedWorld): void
  /** What a player sees in the broken chunk, "gold_block" if nothing is wrong with it. */
  sees?: string
  /** The server does not start and changes nothing. */
  isRefused?: true
  /** The server starts, but the player is not let in and reads this. Nothing in the folder of the players changes. */
  turnsAway?: RegExp
  /** The bytes of this file have to be kept in a file beside it whose name fits. */
  keeps?: { file: string; as: RegExp }
  /** The record of the broken chunk stays as it is, and there is one copy of it. */
  keepsRecord?: "region" | "entities"
  check?(world: SavedWorld): void
  /** Vanilla does the same. */
  vanilla?: true
}

const player = (world: SavedWorld): string => world.files("players/data/*.dat")[0]!
const levelsOf = (world: SavedWorld): number => {
  const levels = find(world.read(player(world)), "XpLevel")
  return levels?.type === "int" ? levels.value : 0
}
const half = (world: SavedWorld, file: string): void => world.write(file, world.bytes(file).subarray(0, world.bytes(file).length / 2))
const remove = (world: SavedWorld, file: string): void => rmSync(join(world.folder, file))
const changeChunk = (change: (chunk: Compound) => void) => (world: SavedWorld): void => {
  const chunk = world.chunk(X, Z)!
  change(chunk)
  world.writeChunk(X, Z, chunk)
}
const entitiesOf = (world: SavedWorld, x: number, z: number): Compound[] => {
  const chunk = world.has("dimensions/minecraft/overworld/entities") ? world.chunk(x, z, "entities") : undefined
  return chunk ? get(chunk, "Entities", "list") as Compound[] : []
}
const entityAt = (kind: string, number: number, x: number, fields: Record<string, Tag>): Compound => compound({
  id: text(`minecraft:${kind}`), UUID: { type: "ints", value: [1, 2, 3, number] }, Pos: list([double(16 * x + 12.5), double(64), double(16 * Z + 2.5 + 5 * number)]), ...fields,
})
const hole = (change: (world: SavedWorld) => void): Case => ({ break: change, sees: "air", keepsRecord: "region" })
/** The section with the gold block. */
const section = (chunk: Compound): string => `sections.${get(chunk, "sections", "list").findIndex((one) => get(one, "Y", "byte") === BROKEN[1] >> 4)}`

const CASES: Record<string, Case> = {
  "nothing is wrong": { break: () => {}, vanilla: true },

  "level.dat of an older version": { break: (world) => world.change(LEVEL, (level) => set(level, "Data.DataVersion", int(5140))), isRefused: true },
  "level.dat of a newer version": { break: (world) => world.change(LEVEL, (level) => set(level, "Data.DataVersion", int(9999))), isRefused: true },
  "a world of another series": { break: (world) => world.change(LEVEL, (level) => set(level, "Data.Version.Series", text("ccpreview"))), isRefused: true, vanilla: true },
  "both level files broken": { break: (world) => (half(world, LEVEL), world.write(`${LEVEL}_old`, world.bytes(LEVEL))), isRefused: true, vanilla: true },
  "world_gen_settings.dat missing": { break: (world) => remove(world, SETTINGS), isRefused: true, vanilla: true },
  "world_gen_settings.dat cut in half": { break: (world) => half(world, SETTINGS), isRefused: true, vanilla: true },

  "level.dat cut in half": { break: (world) => half(world, LEVEL), keeps: { file: LEVEL, as: /^level\.dat_corrupted_/ }, vanilla: true },
  "level.dat missing": { break: (world) => remove(world, LEVEL), vanilla: true },
  "game_rules.dat cut in half": { break: (world) => half(world, RULES), isRefused: true },
  "a player's file cut in half": { break: (world) => half(world, player(world)), keeps: { file: "players/data", as: /_corrupted_.*\.dat$/ }, check: (world) => strictEqual(levelsOf(world), LEVELS, "the levels of the player"), vanilla: true },
  "both files of a player broken": { break: (world) => (half(world, player(world)), world.write(`${player(world)}_old`, world.bytes(player(world)))), turnsAway: /damaged/ },
  "a player of an older version": { break: (world) => world.change(player(world), (data) => set(data, "DataVersion", int(5000))), turnsAway: /another version/ },

  "a chunk that cannot be unpacked": hole((world) => world.region(X, Z).damage(X, Z, 9, Buffer.alloc(20, 7))),
  "a chunk of length 0": hole((world) => world.region(X, Z).damage(X, Z, 0, Buffer.alloc(4))),
  "a chunk packed in an unknown way": hole((world) => world.region(X, Z).damage(X, Z, 4, Buffer.from([99]))),
  "a chunk behind the end of the file": { break: (world) => world.region(X, Z).point(X, Z, 5000, 1), sees: "air" },
  "a chunk of a newer version": hole(changeChunk((chunk) => set(chunk, "DataVersion", int(9999)))),
  "a chunk without a status": hole(changeChunk((chunk) => set(chunk, "status", undefined))),
  "a section with too few longs": hole(changeChunk((chunk) => get(chunk, `${section(chunk)}.block_states.data`, "longs").pop())),
  "an unknown block": hole(changeChunk((chunk) => get(chunk, `${section(chunk)}.block_states.palette`, "list").splice(0, 1, text("other:block")))),
  "an unknown biome": hole(changeChunk((chunk) => set(chunk, `${section(chunk)}.biomes`, compound({ palette: list([text("other:biome")]) })))),

  "a chunk that says it is another one": { break: changeChunk((chunk) => set(chunk, "xPos", int(3))), vanilla: true },
  "a chunk without heights and light": {
    break: changeChunk((chunk) => {
      for (const field of ["Heightmaps", "isLightOn"]) set(chunk, field, undefined)
    }),
    vanilla: true,
  },
  "a tick for an unknown block": {
    break: changeChunk((chunk) => set(chunk, "block_ticks", list([compound({ i: text("other:block"), x: int(BROKEN[0]), y: int(BROKEN[1]), z: int(BROKEN[2]), t: int(100), p: int(0) })]))),
    check: (world) => strictEqual(get(world.chunk(X, Z)!, "block_ticks.0.i", "text"), "other:block"),
  },
  "an unknown structure": {
    break: changeChunk((chunk) => set(chunk, "structures", compound({ starts: compound({ "other:tower": compound({ id: text("INVALID") }) }), References: compound({}) }))),
    vanilla: true,
  },
  // A chunk goes to the disk when it unloads, so a killed vanilla server leaves whoever walked away in his old chunk, too.
  "the same cow and the same item in two chunks": {
    break: (world) => {
      const beside = world.chunk(X, Z)!
      set(beside, "xPos", int(X + 1))
      world.writeChunk(X + 1, Z, beside)
      for (const x of [X, X + 1]) {
        world.writeChunk(x, Z, compound({ DataVersion: int(5141), Position: { type: "ints", value: [x, Z] }, Entities: list([
          entityAt("cow", 1, x, { Health: float(10), NoAI: byte(1) }),
          entityAt("item", 2, x, { Item: compound({ id: text("minecraft:diamond"), count: int(1) }), PickupDelay: short(32767) }),
        ]) }), { kind: "entities" })
      }
    },
    check: (world) => {
      const left = [X, X + 1].flatMap((x) => entitiesOf(world, x, Z).map((one) => get(one, "id", "text")))
      deepStrictEqual(left.sort(), ["minecraft:cow", "minecraft:item"], "who is left in both chunks")
    },
    vanilla: true,
  },
  "entities that cannot be read": {
    break: (world) => {
      world.writeChunk(X, Z, compound({ DataVersion: int(5141), Position: { type: "ints", value: [X, Z] }, Entities: byte(1) }), { kind: "entities" })
      world.region(X, Z, "entities").damage(X, Z, 9, Buffer.alloc(20, 7))
    },
    keepsRecord: "entities",
  },
}

const engine = findEngine(name)
await prepare(engine)
const session = await Session.start(engine)
const world = new SavedWorld(session.world)
const kept = mkdtempSync(join(tmpdir(), "mpt-saving-"))
const problems: string[] = []

try {
  await session.join([PLAYER])
  await session.reset("0", "broken worlds")
  await session.scene([{ pos: WHOLE, state: "gold_block" }])
  await session.act(PLAYER, { kind: "command", text: `tp ${PLAYER} ${BROKEN[0]} ${BROKEN[1] + 3} ${BROKEN[2]}` })
  await session.step(5)
  await say(`setblock ${BROKEN.join(" ")} gold_block`)
  await session.stop()
  await session.start()
  await session.joinNow(PLAYER)
  await say(`tp ${PLAYER} 0.5 66 0.5`)
  await session.stop()
  for (const file of [player(world), `${player(world)}_old`]) world.change(file, (data) => set(data, "XpLevel", int(LEVELS)))
  cpSync(world.folder, kept, { recursive: true })

  let played = 0
  for (const [what, example] of Object.entries(CASES)) {
    if (isVanilla && !example.vanilla) continue
    played++
    await play(example).catch((error: unknown) => problems.push(`${what}: ${messageOf(error)}`))
    if (session.broken) break
  }
  // Papercut copies a world of another program first, and the lock has to stay.
  for (const isForeign of isVanilla ? [false] : [false, true]) {
    restore()
    if (isForeign) world.change(LEVEL, (level) => set(level, "Data.ServerBrands", list([text("vanilla")])))
    await session.start()
    try {
      requireRefusal(await session.refusal())
    } catch (error) {
      problems.push(`a second server on the folder of a running one${isForeign ? " that made a copy" : ""}: ${messageOf(error)}`)
    }
    await session.stop()
  }
  if (!isVanilla) {
    // For root every file can be written.
    if (process.getuid?.() !== 0) await writeAroundOne().catch((error: unknown) => problems.push(`a region without the right to write it: ${messageOf(error)}`))
    await startForPlayers().catch((error: unknown) => problems.push(`the server for players: ${messageOf(error)}`))
    await newOnesNearOldOnes().catch((error: unknown) => problems.push(`new entities after a start: ${messageOf(error)}`))
    restore()
  }
  await session.start()
  const survived = session.broken ? 0 : await killOften(Number(times))
  if (problems.length) throw new Error(`${problems.length} problems, and ${survived} of ${times} kills went well\n  ${problems.join("\n  ")}`)
  console.log(`${name}: ${played} broken or foreign worlds, two second servers, one that cannot write a region, the start for players, new entities beside saved ones, and ${survived} kills while it saved`)
} finally {
  await session.close()
  rmSync(kept, { recursive: true, force: true })
}
process.exit()

function restore(): void {
  rmSync(world.folder, { recursive: true, force: true })
  cpSync(kept, world.folder, { recursive: true })
}

async function say(command: string): Promise<void> {
  await session.act(PLAYER, { kind: "command", text: command })
  await session.step(2)
}

/** Everything that a server may not touch when it refuses a world. */
function contents(): Record<string, string> {
  return Object.fromEntries(world.files().filter((file) => file !== "session.lock").map((file) => [file, world.bytes(file).toString("base64")]))
}

async function play({ break: change, sees = "gold_block", isRefused, turnsAway, keeps, keepsRecord, check }: Case): Promise<void> {
  restore()
  change(world)
  const before = contents()
  const record = keepsRecord && recordOf(keepsRecord)
  if (isRefused) {
    requireRefusal(await session.refusal())
    deepStrictEqual(Object.keys(contents()), Object.keys(before), "files came or went")
    for (const [file, content] of Object.entries(contents())) ok(content === before[file], `${file} has changed`)
    return
  }
  if (turnsAway) {
    for (const time of ["first", "second"]) {
      await session.start()
      try {
        await rejects(session.joinNow(PLAYER), turnsAway, `the player after the ${time} start`)
      } finally {
        await session.stop()
      }
    }
    for (const file of Object.keys(before).filter((file) => file.startsWith("players/"))) ok(before[file] === world.bytes(file).toString("base64"), `${file} has changed`)
    return
  }
  // The second start finds what the first one has left.
  for (const time of ["first", "second"]) {
    await session.start()
    try {
      await session.joinNow(PLAYER)
      // An older copy of the player's file may put them elsewhere.
      await say(`tp ${PLAYER} 0.5 66 0.5`)
      await session.step(20)
      strictEqual(await seenAt(WHOLE), "gold_block", `the whole chunk after the ${time} start`)
      await say(`tp ${PLAYER} ${BROKEN[0]} ${BROKEN[1] + 3} ${BROKEN[2]}`)
      await session.step(20)
      strictEqual(await seenAt(BROKEN), sees, `the broken chunk after the ${time} start`)
      if (keepsRecord === "entities" && time === "first") await say(`summon cow ${BROKEN[0]} ${BROKEN[1] + 1} ${BROKEN[2]}`)
      await say(`tp ${PLAYER} 0.5 66 0.5`)
    } finally {
      await session.stop()
    }
  }
  if (keeps) {
    const copies = world.files().filter((file) => keeps.as.test(file))
    ok(copies.length > 0, `no copy of ${keeps.file} beside it`)
    const broken = Object.keys(before).find((file) => file.startsWith(keeps.file) && file.endsWith(".dat"))!
    ok(copies.every((file) => before[broken] === world.bytes(file).toString("base64")), `the copy of ${broken} has other bytes`)
  }
  if (record) {
    if (keepsRecord === "region") ok(recordOf("region").equals(record), "the record of the chunk has changed")
    const copies = world.files(`**/${keepsRecord}/c.${X}.${Z}_corrupted_*`)
    strictEqual(copies.length, 1, `${copies.length} copies of the record`)
  }
  check?.(world)
}

/** One region cannot be written. The others are saved, and nothing that belongs into this one is lost, not even by a kill. */
async function writeAroundOne(): Promise<void> {
  restore()
  const file = join(world.folder, "dimensions/minecraft/overworld/region/r.0.0.mca")
  const other: Pos = [-40, 64, 4]
  chmodSync(file, 0o444)
  try {
    await session.start()
    await session.joinNow(PLAYER)
    await say(`setblock ${WHOLE.join(" ")} diamond_block`)
    await say(`setblock ${other.join(" ")} diamond_block`)
    await say("save-all flush")
    ok(world.chunk(other[0] >> 4, other[2] >> 4), "the other region is not saved")
    await session.stop({ kill: true })
    const refusal = await session.refusal()
    requireRefusal(refusal)
    match(refusal!.reason!, /r\.0\.0\.mca cannot be written/)
  } finally {
    chmodSync(file, 0o644)
  }
  await session.start()
  await session.joinNow(PLAYER)
  await session.step(20)
  for (const place of [WHOLE, other]) strictEqual(await seenAt(place), "diamond_block", `the block at ${place.join(" ")} after the next start`)
  await session.stop()
}

/** Papercut as people start it, in a folder of its own. */
function serversForPlayers() {
  const folder = mkdtempSync(join(tmpdir(), "mpt-server-"))
  mkdirSync(join(folder, ".papercut"))
  for (const link of [".mc", "packs", ".papercut/minecraft"]) symlinkSync(resolve(engine.cwd, link), join(folder, link))
  const servers: ChildProcess[] = []
  const start = async (...options: string[]) => {
    const server = spawn(resolve(engine.cwd, engine.server[0]!), ["--dimension", "flat", ...options], { cwd: folder, stdio: ["ignore", "ignore", "pipe"] })
    servers.push(server)
    let log = ""
    server.stderr.setEncoding("utf8").on("data", (text: string) => (log += text))
    const ended = once(server, "exit")
    while (server.exitCode === null && !/ 127\.0\.0\.1:\d+/.test(log)) await sleep(20)
    return { server, ended, log, port: / 127\.0\.0\.1:(\d+)/.exec(log)?.[1] }
  }
  const end = () => {
    for (const server of servers) server.kill("SIGKILL")
    rmSync(folder, { recursive: true, force: true })
  }
  return { folder, start, end }
}

/** The way from the command line to the world, which the driver does not take. */
async function startForPlayers(): Promise<void> {
  const { folder, start, end } = serversForPlayers()
  cpSync(kept, join(folder, "world"), { recursive: true })
  const foreign = new SavedWorld(join(folder, "world"))
  foreign.change(LEVEL, (level) => set(level, "Data.ServerBrands", list([text("vanilla")])))
  const names = () => readdirSync(folder).filter((name) => name.startsWith("world"))
  try {
    const first = await start("--port", "0", "--world", "own")
    ok(first.port, `the first server does not start: ${first.log}`)
    const files = foreign.files()
    const second = await start("--port", first.port, "--world", "world")
    ok(!second.port && second.server.exitCode, "a second server starts on the same port")
    deepStrictEqual([names(), foreign.files().filter((file) => file !== "session.lock")], [["world"], files.filter((file) => file !== "session.lock")], "a server without a port writes files")
    for (const time of ["first", "second"]) {
      const { server, ended, log, port } = await start("--port", "0", "--world", "world/")
      ok(port, `no ${time} start with the foreign world: ${log}`)
      server.kill("SIGKILL")
      await ended
      deepStrictEqual(names(), ["world", "world-before-papercut"], `copies after the ${time} start`)
      ok(!readdirSync(join(folder, "world")).some((name) => name.includes("before-papercut")), "the copy lies in the world")
    }
  } finally {
    end()
  }
}

/**
 * The numbers of entities begin anew at every start. The driver loads a whole world before anybody new comes, but here an old
 * chunk comes when new ones are there already.
 */
async function newOnesNearOldOnes(): Promise<void> {
  const { folder, start, end } = serversForPlayers()
  const saved = new SavedWorld(join(folder, "world"))
  const players = new TestPlayers(engine)
  const act = (action: Action) => players.rpc.request("act", { player: PLAYER, action })
  const command = (text: string) => act({ kind: "command", text })
  const enter = async (port: string | undefined) => players.rpc.request("join", { player: PLAYER, port: Number(port), view: 4 })
  /** Two cows and two items in the chunks around this x, seen by a player who stands there. */
  const add = async (x: number, items: string[]) => {
    await command(`tp ${PLAYER} ${x} 66 8`)
    await sleep(1000)
    for (const [index, item] of items.entries()) {
      await command(`summon cow ${x + 2 * index} 66 5`)
      await act({ kind: "hold", item, count: 1 })
      await act({ kind: "drop", all: true })
    }
  }
  const uuids = () => {
    const found: string[] = []
    for (let x = -3; x < 14; x++) {
      for (let z = -3; z < 4; z++) found.push(...entitiesOf(saved, x, z).map((one) => get(one, "UUID", "ints").join()))
    }
    return found
  }
  const options = ["--port", "0", "--view", "4", "--world", "world"]
  try {
    const first = await start(...options)
    await enter(first.port)
    await add(8, ["diamond", "stick"])
    await command(`tp ${PLAYER} 160 66 8`)
    await sleep(500)
    first.server.kill("SIGINT")
    await first.ended
    const old = uuids()
    strictEqual(old.length, 4, "entities that the first server saved")

    const second = await start(...options)
    await enter(second.port)
    await add(150, ["apple", "bone"])
    await command(`tp ${PLAYER} 80 66 8`)
    await sleep(1500)
    second.server.kill("SIGINT")
    await second.ended
    const all = uuids()
    strictEqual(all.length, 8, "entities after new ones came")
    strictEqual(new Set(all).size, 8, "different UUIDs")
    ok(old.every((uuid) => all.includes(uuid)), "somebody who was saved has another UUID")

    const copy = saved.chunk(0, 0, "entities")!
    set(copy, "Position", { type: "ints", value: [3, 0] })
    for (const one of get(copy, "Entities", "list")) set(one, "Pos.0", double(56))
    saved.writeChunk(3, 0, copy, { kind: "entities" })
    ok(uuids().length > 8, "nobody is in two chunks")
    const third = await start(...options)
    await enter(third.port)
    await command(`tp ${PLAYER} 24 66 8`)
    await sleep(1500)
    third.server.kill("SIGINT")
    await third.ended
    deepStrictEqual(uuids().sort(), all.sort(), "everybody is there once, also who was in two chunks")
  } finally {
    await players.process.stop()
    end()
  }
}

function requireRefusal(refusal: Awaited<ReturnType<Session["refusal"]>>): void {
  ok(refusal, "the server starts")
  // Vanilla ends with 0 in some of these cases.
  if (!isVanilla) ok(refusal.code !== "0" && refusal.reason, `the server ends with ${refusal.code} and says ${refusal.reason ?? "nothing"}`)
}

/** From the chunks that the player got, not only from what has changed since they joined. */
async function seenAt(place: Pos): Promise<string> {
  const blocks = await session.blocksOf(PLAYER)
  return blocks.find(({ pos }) => pos.join() === place.join())?.state.replace(/\[.*/, "") ?? "air"
}

function recordOf(kind: "region" | "entities"): Buffer {
  const bytes = readFileSync(join(world.folder, `dimensions/minecraft/overworld/${kind}/r.0.0.mca`))
  const entry = bytes.readUInt32BE(4 * (X + 32 * Z))
  return bytes.subarray((entry >> 8) * 4096, ((entry >> 8) + (entry & 255)) * 4096)
}

/** Chunks are filled with one number after another. After a kill each holds one number, and never an older one than before. */
async function killOften(times: number): Promise<number> {
  const places = [-2, -1, 0, 1].flatMap((x) => [-2, -1, 0, 1].map((z) => [x * 16, z * 16] as const))
  const least = places.map(() => 0)
  const before = problems.length
  let version = 0
  await session.joinNow(PLAYER)
  for (let time = 0; time < times; time++) {
    await say("save-on")
    for (let round = 0; round < 3; round++) {
      version++
      for (const [x, z] of places) await session.act(PLAYER, { kind: "command", text: `fill ${x} 50 ${z} ${x + 15} 60 ${z + 15} ${colorOf(version)}` })
      await session.act(PLAYER, { kind: "command", text: "save-all" })
      const step = session.step(3).catch(() => {})
      if (round < 2) await step
    }
    await sleep(Math.random() * 60)
    await session.stop({ kill: true })
    try {
      await session.start()
    } catch (error) {
      problems.push(`after the kill ${time + 1} the world does not start any more: ${messageOf(error)}`)
      return time
    }
    await session.joinNow(PLAYER)
    const layers = (await session.blocksOf(PLAYER)).filter(({ pos: [, y] }) => y >= 50 && y <= 60)
    const chunks = Map.groupBy(layers, ({ pos: [x, , z] }) => `${x >> 4} ${z >> 4}`)
    for (const [index, [x, z]] of places.entries()) {
      const states = Map.groupBy(chunks.get(`${x >> 4} ${z >> 4}`) ?? [], ({ state }) => state)
      let found = version
      while (found > least[index]! && states.get(colorOf(found))?.length !== PER_CHUNK) found--
      const isWhole = found === 0 ? states.size === 0 : states.size === 1 && states.get(colorOf(found))?.length === PER_CHUNK
      const shown = [...states].map(([state, { length }]) => `${length} ${state}`).join(" and ") || "nothing"
      if (!isWhole) problems.push(`after the kill ${time + 1} the chunk ${x >> 4} ${z >> 4} holds ${shown}, and none of its versions from ${least[index]} to ${version}`)
      least[index] = found
    }
    if (problems.length > before) return time
  }
  return times
}
