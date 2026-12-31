import { dirname, resolve } from "node:path"
import { setImmediate as nextTurn } from "node:timers/promises"
import { isDeepStrictEqual } from "node:util"
import type {
  Action, BreakPhase, ClickInput, Difference, Event, Face, Hello, GameMode, InnerEntity, Items, MoveStep, Operation, Place, Pos, Probe, Received, RunFile, RunStep, Source, SpawnCategory, SpawnedInChunk, SpawnInChunk, Status, Welcome, Key
} from "./protocol.ts"
import { add, comparePos, formatPos, matches, normalizeState, parsePlace, parsePoint, parsePos, subtract, PACK_FORMAT } from "./blocks.ts"
import { Failure, messageOf, OutOfSight, Stopped } from "./failure.ts"
import { RpcError } from "./rpc.ts"
import { Digest } from "./result.ts"
import { ORIGIN, requireFewBlocks, requireRoom, type RoomName } from "./room.ts"
import { loadMachine } from "./schematic/load.ts"
import type { Seen, Session } from "./session.ts"
import { Call, forgetPlaces } from "./source.ts"
import type { Entity, View } from "./view.ts"
import { onBlocked } from "./watchdog.ts"
import { slotForPart, slotWith } from "./window.ts"
import { looseWires } from "./wires.ts"

export { ORIGIN }

export const DEFAULT_PLAYERS = ["Tester"]

export const DEFAULT_TIMEOUT = 30_000

export interface Options<Name extends string = string> {
  /** Who is in the world, from the start. The first one is `player`. */
  players?: readonly Name[]
  /** A signed 64-bit integer. */
  seed?: string
  /** For machines that are long or fly far. It costs another server, so only a test that needs it should ask. */
  room?: RoomName
  /** Asks the server to compress packets from this many bytes on. One that cannot do that still runs the test, with a note. */
  compression?: number
  /** Real milliseconds for the whole test, or for each repetition. Reaching it is an error, never a result. */
  timeout?: number
  /** For what is random in vanilla too: plays the test this often and compares the numbers it checks by distribution. */
  repeat?: number
  /** For a test that leaves the overworld. Its server keeps chunks that nobody is near, and serves no other test. */
  dimensions?: boolean
}

/** An entity as a player sees it, with its place in the scene. */
export type SeenEntity = Omit<Entity, "pos"> & { pos: string }

export interface Window {
  readonly name: string
  readonly type: string
  readonly title: string
  /** What the window holds by slot, without the player's own items. */
  readonly items: Record<string, string>
  /** Moves items from the player into the first empty slot, or into the one named, and steps one tick. */
  put(item: string, count?: number, options?: { slot?: number }): Promise<void>
  /** Moves items out of the window into the first empty slot of the player and steps one tick. */
  take(item: string, count?: number): Promise<void>
  /** A slot of the window by number, or one of the player such as `hotbar.0`. */
  click(slot: number | string, options?: { button?: number; input?: ClickInput }): Promise<void>
  /** Presses a button of the window, such as the next page of a lectern. */
  press(button: number): Promise<void>
  /** Chooses what the next right click takes out of the bundle in this slot. */
  choose(slot: number | string, index: number): Promise<void>
  /** Closes a slot of a crafter, or opens it again. */
  shut(slot: number, shut?: boolean): Promise<void>
  /** Lays out the known recipe that makes this item, as a click in the recipe book does. */
  recipe(item: string, options?: { all?: true }): Promise<void>
  /** Types a name into an anvil. */
  rename(name: string): Promise<void>
  /** Numbers that the window shows, in their order, such as the page of a lectern or how far a furnace is. */
  values(): number[]
  close(): Promise<void>
}

export interface Player {
  readonly name: string
  /** Clicks a block in the middle of a face, or at a point like "0.5 1 0.1", which goes from 0 to 1 inside the block. */
  use(pos: string, options?: { face?: Face; at?: string }): Promise<void>
  /**
   * In survival mode `start` and `stop` are two actions with ticks between them. A real client sends `stop` when it thinks
   * that the block is through.
   */
  break(pos: string, phase?: BreakPhase): Promise<void>
  /** Puts items into a slot of the hotbar, 0 by default, and selects it. */
  hold(item: string, count?: number, options?: { slot?: number }): Promise<void>
  /** The test is unsupported if the server does not know it, but not with `mayBeUnknown`. */
  command(text: string, options?: { mayBeUnknown?: true }): Promise<void>
  /** Any action of the protocol, for those without a method of their own. */
  act(action: Action): Promise<void>
  /** The test ends when the server puts the player back. */
  moveTo(place: string, look?: { yaw?: number; pitch?: number; ground?: boolean }): Promise<void>
  /** For tests of which moves a server accepts: the test goes on, wherever the player is then. */
  tryMoveTo(place: string, look?: { yaw?: number; pitch?: number; ground?: boolean }): Promise<void>
  select(slot: number): Promise<void>
  /** A right click at whatever this player looks at. */
  useAhead(reach: number): Promise<void>
  /** A right click into the air with the other hand. */
  useOffhand(): Promise<void>
  /** Lets go of the item in use, such as a drawn bow. */
  release(): Promise<void>
  /** What this player sees at a position now. */
  block(pos: string): string
  /** A hash of all changes this player has seen, to check a machine with too many of them to keep. */
  digest(): string
  /** What this player holds and wears as numbers of slots, also on a server without probes. */
  items(): Promise<Items>
  /** Every message this player has received in this test. */
  messages(): string[]
  /** The same without the words of the game: keys, arguments and colors, such as `red commands.setblock.failed`. */
  messageKeys(): string[]
  /** Which part of the world this player has, and what was wrong with what the server sent. */
  received(): Promise<Received>

  /** Puts items into the first empty slot of the hotbar, or into the one named. */
  give(item: string, count?: number, options?: { slot?: string }): Promise<void>
  /** Clicks a block and steps until a window opens. */
  open(pos: string, limit?: { max: number }): Promise<Window>
  /** The window that is open now. */
  window(): Window | null
  /** Left and right click on an entity, called by its name, for example `zombie` or `zombie#2`. */
  attack(entity: string): Promise<void>
  interact(entity: string): Promise<void>
  /** Drops one item from the hand, or all of them. */
  drop(options?: { all?: boolean }): Promise<void>
  swing(): Promise<void>
  /** Takes the item of a block into the hand, as the middle button does. */
  pick(pos: string): Promise<void>
  /** Closes the editor of a sign with these lines. A server takes them only from a player who may edit that sign now. */
  write(pos: string, lines: readonly string[], options?: { back?: true }): Promise<void>
  say(text: string): Promise<void>
  /** Comes back after death. */
  respawn(): Promise<void>
  sneak(on?: boolean): Promise<void>
  fly(on?: boolean): Promise<void>
  /** Asks for a game mode, as the switcher that F3+F4 opens does. */
  switchMode(mode: GameMode): Promise<void>
  /** `tab` is the id of a root advancement, such as `minecraft:story/root`. */
  openAdvancements(tab: string): Promise<void>
  /** Steers the vehicle that the player sits on to a place, as a client does in every tick. */
  drive(place: string, look?: { yaw?: number; pitch?: number; ground?: boolean }): Promise<void>
  /** Rows the boat that the player steers, as a client tells the server which paddles move. */
  paddle(left: boolean, right: boolean): Promise<void>
  /** Holds these movement keys and no others, until the next call. */
  keys(...held: Key[]): Promise<void>
  sprint(on?: boolean): Promise<void>
  /** Leaving takes no time, joining takes a tick. */
  leave(): Promise<void>
  join(): Promise<void>

  /** Every entity in view, or those of one type. */
  entities(type?: string): SeenEntity[]
  entity(name: string): SeenEntity | null
  /** Everything of one kind that this player has seen in this test, in order. */
  /** Several kinds come in the order in which the player was told. */
  saw<Kind extends Probe["kind"]>(...kinds: Kind[]): Extract<Probe, { kind: Kind }>[]
  /** What the player carries, by slot. */
  readonly inventory: Record<string, string>
  readonly health: number
  readonly food: number
  readonly gameMode: string
  /** Whether anything has hurt this player in this test. */
  readonly wasHurt: boolean
  /** Where the player is, such as "overworld" or "the_nether". */
  dimension(): string
}

/** Somebody who comes for a while and is not part of the test. What they see is only known when a test asks for it. */
export interface Visitor {
  readonly name: string
  /** What the server said while they came in. */
  welcome(): Promise<Omit<Welcome, "compression">>
  received(): Promise<Received>
  /** Every block that is not air for them. They learned about it from the chunks they were sent. */
  blocks(): Promise<Record<string, string>>
  /** Sends packets as they are, each with its id. They may be broken, and take effect in the next step. */
  send(packets: readonly Uint8Array[]): Promise<void>
  /** Why the server ended the connection, as of the last step, or null while there is one. */
  goodbye(): string | null
}

export type Condition = Record<string, string> | (() => boolean)

export interface Context<Name extends string = string> {
  scene: {
    /** Adds blocks to the scene. The server gets the whole scene at once, before the first action. */
    place(blocks: Record<string, string>, options?: { in?: string }): Promise<void>
    /**
     * Adds the blocks of a .schem, .litematic or structure .nbt file, by its path from the test file. Its lowest corner
     * comes to `at`, "0 0 0" by default.
     */
    load(file: string, options?: { at?: string }): Promise<void>
    /** Adds a square layer around "0 0 0", or at another height. */
    floor(state: string, options: { size: number; y?: number }): Promise<void>
    /**
     * Adds an entity between two ticks and returns the name under which a player will see it. `data` is written as in
     * the command `summon`. With a `seed`, a signed 64-bit integer, its random numbers are the same every time.
     */
    spawn(type: string, pos: string, data?: string, options?: { seed?: string; in?: string }): Promise<string>
  }
  server: {
    /** Stops the server and starts it again with the same world. Afterwards nobody is in it. */
    restart(): Promise<void>
    /**
     * The first half of a restart: the server saves and ends, or is killed without a chance to save. Until `start` the test
     * may look into the files of `world` and change them.
     */
    stop(options?: { kill?: boolean }): Promise<void>
    start(): Promise<void>
    /**
     * Whether the server that would be next ends instead of starting on this world. It is tried beside the
     * running server, if there is one, and is gone afterwards.
     */
    refuses(): Promise<boolean>
    /** The folder of the world, in the format of vanilla. The test is unsupported if the server keeps it elsewhere. */
    readonly world: string
    /** What a client shows in its list of servers. */
    status(): Promise<Status>
    /** People join, all at the same moment. How many ticks that takes means nothing. They leave when the test ends. */
    visit(names: readonly string[]): Promise<Visitor[]>
    /** For each entry somebody connects, sends these bytes and hangs up. */
    call(callers: readonly Uint8Array[]): Promise<void>
    /** Lets go of the server, which then has to end by itself, and returns its exit code. The test cannot go on after it. */
    end(): Promise<string>
    /**
     * Writes a data pack into the folder of the world, in place of one with the same name. Files are named from the root of
     * the pack, and what is not text becomes JSON. Without a `pack.mcmeta` it gets one that fits. The server reads the
     * pack at `/reload` or at a restart.
     */
    addPack(name: string, files: Readonly<Record<string, unknown>>): Promise<void>
    /**
     * What the server knows about every entity but players at this moment, with all digits, by rising id. It is made to
     * find out why a mob goes another way, and few servers can tell it.
     */
    entities(type?: string, options?: { in?: string }): Promise<InnerEntity[]>
    /** The state of a block as the server knows it, in any dimension, such as "the_nether". */
    block(pos: string, options?: { in?: string }): Promise<string>
    /**
     * Lets the game try to spawn one category of mobs in one chunk, `times` times in a row, from the world's source with
     * this seed. No caps and no rules are asked, and no tick passes. Without `keep`, each time's mobs are taken away.
     */
    spawnInChunk(chunk: [x: number, z: number], category: SpawnCategory, options: { seed: string; times: number; keep?: boolean }): Promise<SpawnedInChunk>
    /** The state of the world's source in decimal. With a `seed` it gets that seed first, as `setSeed` of Java's `Random` does. */
    worldRandom(seed?: string): Promise<string>
    /** Makes a player an operator of this level, from 1 to 4, or no operator with 0. Everyone starts with 4. */
    rights(player: string, level: 0 | 1 | 2 | 3 | 4): Promise<void>
  }
  player: Player
  players: Record<Name, Player>
  step(ticks?: number): Promise<void>
  /** Steps until `player` sees these blocks, or until the function says so. Returns how many ticks it took. */
  until(condition: Condition, limit: { max: number }): Promise<number>
  /** Names a value to compare. A test that uses it is compared by its checks instead of by all block changes. */
  check(name: string, value: unknown): void
}

export type Body<Name extends string = string> = (context: Context<Name>) => unknown

export interface Trial {
  file: RunFile
  /** Why the body did not reach its end. */
  stopped?: Error
}

export function emptyRunFile(test: RunFile["test"], engine: Hello): RunFile {
  return {
    format: 1,
    test,
    engine,
    outcome: "explored",
    origin: ORIGIN,
    scene: [],
    operations: [],
    observed: {},
    checks: [],
    lastTick: 0,
  }
}

type Step = Extract<Operation, { kind: "step" }>

export type Listener = (step: RunStep) => void

export type Pause = () => Promise<void> | void

/** Brings the players into the world and makes a run that has not begun. */
export async function openRun(session: Session, file: RunFile, options: Options, pause: Pause = () => {}): Promise<Run> {
  if (!session.hello.capabilities.some((name) => name === "exact-step" || name === "command-step")) {
    throw new Failure("unsupported", `${session.hello.engine} cannot step tick by tick (capability "exact-step" or "command-step")`)
  }
  try {
    // Before anybody joins: that takes ticks which the session does not count, up to the reset.
    await session.dismiss()
    // Outside of the test's own timeout, because a cold JVM takes seconds to join.
    await session.join(options.players ?? DEFAULT_PLAYERS)
    if (options.compression !== undefined) {
      const { compression } = await session.welcome((options.players ?? DEFAULT_PLAYERS)[0]!)
      file.notes = [compression === undefined ? "the server does not compress packets" : `packets from ${compression} bytes on were compressed`]
    }
  } catch (error) {
    session.broken = true
    throw explain(error)
  }
  return new Run(session, file, options, pause)
}

/** Runs a test body once. It does not judge what was seen. */
export async function run(
  session: Session,
  test: RunFile["test"],
  options: Options,
  body: Body,
  pause?: Pause,
  onStep?: Listener,
  signal?: AbortSignal,
): Promise<Trial> {
  const once = (seed = options.seed) => runOnce(session, test, { ...options, seed }, body, pause, onStep, signal)
  return options.repeat === undefined ? once() : repeat(options.repeat, (time) => once(String(BigInt.asIntN(64, BigInt(options.seed ?? 0) + BigInt(time)))))
}

/** One file for all repetitions: the first one, with the values of all of them. Each has another seed, because the same one gives the same numbers on some servers. */
async function repeat(times: number, once: (time: number) => Promise<Trial>): Promise<Trial> {
  const first = await once(0)
  if (first.stopped) return first
  const values = first.file.checks.map(({ value }) => [value])
  for (let time = 1; time < times; time++) {
    const next = await once(time)
    if (next.stopped) return next
    next.file.checks.forEach(({ value }, index) => values[index]?.push(value))
  }
  if (!values.length || values.some((list) => list.length !== times || list.some((value) => typeof value !== "number"))) {
    return { ...first, stopped: new Failure("error", "a test with { repeat } must make the same check() calls in every repetition, each with a number") }
  }
  first.file.repeat = times
  first.file.checks = first.file.checks.map((check, index) => ({ ...check, value: values[index] }))
  return first
}

async function runOnce(
  session: Session,
  test: RunFile["test"],
  options: Options,
  body: Body,
  pause?: Pause,
  onStep?: Listener,
  signal?: AbortSignal,
): Promise<Trial> {
  const file = emptyRunFile(test, session.hello)
  try {
    const attempt = await openRun(session, file, options, pause)
    attempt.onStep = onStep
    await attempt.play(body, options.timeout ?? DEFAULT_TIMEOUT, signal)
    return attempt.failure ? { file, stopped: attempt.failure } : { file }
  } catch (error) {
    return { file, stopped: explain(error) }
  }
}

/** How long a stopped test may take to finish its current operation before its server has to go. */
const STOP_GRACE = 500

const UNKNOWN_COMMAND = "Unknown or incomplete command. See below for error"

const LOCATED_AT_ONCE = 100

/** Somebody does not want the result any more. */
export class Cancelled extends Error {}

/** One pass over a scene. `run` plays a whole test with it, a live session one operation after another. */
export class Run {
  readonly #session: Session
  readonly #file: RunFile
  readonly #names: readonly string[]
  readonly #seed: string
  readonly #room: RoomName | undefined
  readonly #dimensions: boolean
  readonly #pause: Pause
  readonly #scene = new Map<string, { pos: Pos; state: string }>()
  readonly #present = new Set<string>()
  #clock: { stop(): void; start(): void } | undefined
  readonly #spawned = new Map<string, number>()
  readonly #elsewhere: { dimension: string; blocks: { pos: Pos; state: string }[] }[] = []
  /** Slots that were filled since the last tick, which the player does not know yet. */
  readonly #given = new Set<string>()
  /** Players whose last move may be refused. */
  readonly #tries = new Set<string>()
  /** Who sent a command in this step that the server need not know. */
  readonly #guesses = new Set<string>()
  readonly #calls = new Map<{ source?: Source }, Call>()
  /** Actions whose answers are only needed before the next tick: most of a run was waiting for them. */
  #unanswered: Promise<unknown>[] = []
  readonly #digests = new Map<string, Digest>()
  #ready = false
  #current: string | undefined
  #failure: Error | undefined
  #ended = false
  onStep: Listener | undefined

  constructor(session: Session, file: RunFile, options: Options, pause: Pause) {
    this.#session = session
    this.#file = file
    this.#names = options.players ?? DEFAULT_PLAYERS
    this.#seed = options.seed ?? "0"
    this.#room = options.room
    this.#dimensions = options.dimensions ?? false
    this.#pause = pause
    forgetPlaces()
  }

  get failure(): Error | undefined {
    return this.#failure
  }

  /** Plays a whole test body. */
  async play(body: Body, timeout: number, signal?: AbortSignal): Promise<void> {
    await this.limit(timeout, async () => {
      await this.begin()
      await body(this.#context())
      if (this.#current) throw new Failure("error", `the test ended during ${this.#current}: await every operation`)
      await this.setUp()
    }, signal)
    this.#ended = true
    let located = 0
    for (const [entry, call] of this.#calls) {
      // Many thousand steps take seconds, and a thread that is silent for so long counts as blocked.
      if (++located % LOCATED_AT_ONCE === 0) await nextTurn()
      if (signal?.aborted) return
      this.#locate(entry, call)
    }
  }

  #locate(entry: { source?: Source }, call: Call): void {
    const source = entry.source ?? call.sourceIn(this.#file.test.file)
    if (source) entry.source = source
  }

  #begin(operation: Operation, call?: Call): void {
    const index = this.#file.operations.push(operation) - 1
    if (call) this.#calls.set(operation, call)
    if (!this.onStep) return
    if (call) this.#locate(operation, call)
    this.onStep({ kind: "operation", index, operation: { ...operation } })
  }

  /** Does some work and ends the run if that takes too long or fails. */
  async limit(timeout: number, work: () => Promise<unknown>, signal?: AbortSignal): Promise<void> {
    const { promise: stopped, resolve } = Promise.withResolvers<void>()
    const stop = (failure: Failure) => {
      this.#fail(failure)
      this.#session.abort(failure.message)
      resolve()
    }
    const expire = () => {
      const doing = this.#current ? `during ${this.#current}` : "outside of any operation"
      stop(new Failure("error", `timeout: ${timeout / 1000} s passed, ${doing}, after tick ${this.#session.tick}`))
    }
    let timer = setTimeout(expire, timeout)
    this.#clock = {
      stop: () => clearTimeout(timer),
      start: () => (timer = setTimeout(expire, timeout)),
    }
    const release = onBlocked(stop)
    let grace: NodeJS.Timeout | undefined
    const cancel = () => {
      const reason = new Cancelled("the test was stopped")
      this.#fail(reason)
      grace = setTimeout(() => {
        this.#session.abort(reason.message)
        resolve()
      }, STOP_GRACE)
    }
    signal?.addEventListener("abort", cancel)
    if (signal?.aborted) cancel()
    // An action still on its way would land in the next test on this server.
    const finished = work().finally(() => this.#settle())
    await Promise.race([stopped, finished.catch((error: unknown) => this.#fail(error))])
    clearTimeout(timer)
    clearTimeout(grace)
    signal?.removeEventListener("abort", cancel)
    release()
    this.#file.lastTick = this.#session.tick
  }

  async begin(): Promise<void> {
    await this.#session.reset(this.#seed, this.#file.test.name, this.#dimensions)
    for (const player of this.#names) {
      this.#begin({ tick: 0, kind: "join", player })
      this.#file.observed[player] = []
      this.#present.add(player)
      if (this.#session.knowledge(player)) (this.#file.probes ??= {})[player] = []
    }
  }

  /** Sends the scene and checks that it arrived, which happens by itself before the first operation. */
  async setUp(): Promise<void> {
    if (!this.#ready) await this.#do("placing the scene", async () => {})
  }

  #fail(error: unknown): void {
    if (this.#failure) return
    this.#failure = explain(error)
    const harmless =
      this.#failure instanceof Stopped || this.#failure instanceof Cancelled || (this.#failure instanceof Failure && this.#failure.outcome === "unsupported")
    if (!harmless) this.#session.broken = true
  }

  #context(): Context {
    const session = this.#session
    const players = Object.fromEntries(this.#names.map((name) => [name, this.#player(name)]))
    return {
      scene: {
        place: async (blocks, options) => this.place(blocks, options?.in),
        load: async (file, { at = "0 0 0" } = {}) => this.load(resolve(dirname(this.#file.test.file), file), parsePos(at)),
        floor: async (state, { size, y = 0 }) => this.place(square(state, size, y)),
        spawn: (type, pos, data, { seed, in: dimension } = {}) => {
          const call = new Call()
          return this.#do(`spawn of ${type}`, () => this.#spawn(type, parsePlace(pos), data, seed, call, dimension))
        },
      },
      server: {
        restart: () => {
          const call = new Call()
          return this.#do("the restart", async () => {
            this.#begin({ tick: session.tick, kind: "restart" }, call)
            await this.#stop()
            await this.#start()
          })
        },
        stop: ({ kill = false } = {}) => {
          const call = new Call()
          return this.#do("the stop", async () => {
            this.#begin({ tick: session.tick, kind: "stop", ...(kill && { killed: true }) }, call)
            await this.#stop(kill)
          })
        },
        start: () => {
          const call = new Call()
          return this.#do("the start", async () => {
            this.#begin({ tick: session.tick, kind: "start" }, call)
            await this.#start()
          })
        },
        refuses: () => this.#do("the refusal", async () => (await this.#withoutClock(() => session.refusal())) !== undefined),
        get world() {
          return session.world
        },
        status: () => this.#do("the status", () => this.#session.status()),
        visit: (names) => {
          const call = new Call()
          return this.#do(`the visit of ${names.join(", ")}`, () => this.#visit(names, call))
        },
        call: (callers) => {
          const call = new Call()
          return this.#do(`${callers.length} calls`, () => this.#session.call(callers, () => this.#step(1, call)))
        },
        end: () => this.#do("the end of the server", () => this.#session.end()),
        addPack: (name, files) => {
          const call = new Call()
          return this.#do(`the pack ${name}`, async () => {
            const texts = packFiles(files)
            this.#session.addPack(name, texts)
            this.#begin({ tick: this.#session.tick, kind: "pack", name, files: texts }, call)
          })
        },
        entities: (type, options) => this.#do("a look into the entities", () => this.#inside(type, options?.in)),
        block: (pos, options) => this.#do(`the block at ${pos}`, () => this.#blockAt(parsePos(pos), options?.in)),
        spawnInChunk: (chunk, category, { seed, times, keep = false }) => {
          const call = new Call()
          return this.#do(`spawning of ${category}`, () => this.#spawnInChunk({ chunk, category, seed, times, keep }, call))
        },
        rights: (player, level) => {
          const call = new Call()
          return this.#do(`the rights of ${player}`, async () => {
            this.#require("rights", "cannot change the rights of a player")
            this.#begin({ tick: this.#session.tick, kind: "rights", player, level }, call)
            await this.#session.setRights(player, level)
          })
        },
        worldRandom: (seed) => {
          const call = new Call()
          return this.#do("the world's source", () => this.#worldRandom(seed, call))
        },
      },
      player: players[this.#names[0]!]!,
      players,
      step: (ticks = 1) => this.step(ticks, new Call()),
      until: (condition, { max }) => this.until(condition, max, new Call()),
      check: (name, value) => this.#check(name, value, new Call()),
    }
  }

  #player(name: string): Player {
    const act = (action: Action) => this.act(name, action, new Call())
    const view = (kind: Probe["kind"]) => this.#view(name, kind)
    return {
      name,
      give: (item, count = 1, { slot } = {}) => {
        const call = new Call()
        return this.#do(`giving ${item} to ${name}`, async () => {
          const into = slot ?? freeSlot(view("inventory"), HOTBAR.filter((free) => !this.#given.has(`${name} ${free}`)))
          this.#begin({ tick: this.#session.tick, kind: "give", player: name, slot: into, item, count }, call)
          this.#requireItem(item.replace(/^minecraft:/, ""))
          await this.#session.give(name, into, item, count)
          this.#given.add(`${name} ${into}`)
        })
      },
      open: (pos, { max } = { max: 20 }) => {
        const call = new Call()
        return this.#do(`opening ${pos}`, () => this.#open(name, parsePos(pos), max, call))
      },
      window: () => (view("window").window ? this.#window(name) : null),
      attack: (entity) => act({ kind: "attack", entity }),
      interact: (entity) => act({ kind: "interact", entity }),
      drop: ({ all = false } = {}) => act({ kind: "drop", all }),
      swing: () => act({ kind: "swing" }),
      say: (text) => act({ kind: "say", text }),
      pick: async (pos) => act({ kind: "pick", pos: parsePos(pos) }),
      write: async (pos, lines, options) => act({ kind: "write", pos: parsePos(pos), lines: [0, 1, 2, 3].map((line) => lines[line] ?? ""), ...options }),
      respawn: () => act({ kind: "respawn" }),
      sneak: (on = true) => act({ kind: "sneak", on }),
      fly: (on = true) => act({ kind: "fly", on }),
      switchMode: (mode) => act({ kind: "switch-mode", mode }),
      openAdvancements: (tab) => act({ kind: "advancement-tab", tab }),
      drive: async (place, look) => act({ kind: "drive", to: parsePlace(place), ...look }),
      paddle: (left, right) => act({ kind: "paddle", left, right }),
      keys: (...held) => act({ kind: "keys", held }),
      sprint: (on = true) => act({ kind: "sprint", on }),
      leave: () => {
        const call = new Call()
        return this.#do(`${name} leaving`, () => this.#leave(name, call))
      },
      join: () => {
        const call = new Call()
        return this.#do(`${name} joining`, () => this.#join(name, call))
      },
      dimension: () => view("entity").dimension,
      entities: (type) => [...view("entity").entities.values()].filter((entity) => !type || entity.type === type).map(shown),
      entity: (wanted) => {
        const entity = view("entity").entities.get(wanted)
        return entity ? shown(entity) : null
      },
      saw: <Kind extends Probe["kind"]>(...kinds: Kind[]) => {
        kinds.forEach(view)
        const wanted: readonly string[] = kinds
        return this.#file.probes![name]!.filter((probe): probe is Extract<Probe, { kind: Kind }> => wanted.includes(probe.kind))
      },
      get inventory() {
        return Object.fromEntries([...view("inventory").inventory].sort(([a], [b]) => a.localeCompare(b, "en", { numeric: true })))
      },
      get health() {
        return view("health").health
      },
      get food() {
        return view("health").food
      },
      get gameMode() {
        return view("gamemode").gameMode
      },
      get wasHurt() {
        return this.saw("entity").some((probe) => probe.entity === name && probe.change === "hurt")
      },
      use: async (pos, { face = "up", at } = {}) =>
        act({ kind: "use", pos: parsePos(pos), face, ...(at !== undefined && { at: parsePoint(at) }) }),
      break: async (pos, phase) => act({ kind: "break", pos: parsePos(pos), ...(phase && { phase }) }),
      hold: async (item, count = 1, { slot } = {}) =>
        act({ kind: "hold", item: item.replace(/^minecraft:/, ""), count, ...(slot !== undefined && { slot }) }),
      command: async (text, options) => act({ kind: "command", text: text.replace(/^\//, ""), ...options }),
      moveTo: async (place, look) => act({ kind: "move", to: parsePlace(place), ...look }),
      tryMoveTo: async (place, look) => act({ kind: "move", to: parsePlace(place), ...look, mayBeRefused: true }),
      act: async (action) => act(action),
      block: (pos) => this.block(name, parsePos(pos)),
      select: async (slot) => act({ kind: "select", slot }),
      useAhead: async (reach) => act({ kind: "use-ahead", reach }),
      useOffhand: async () => act({ kind: "use-offhand" }),
      release: async () => act({ kind: "release" }),
      received: () => this.#do(`what ${name} received`, () => this.#session.received(name)),
      items: () => this.#do(`items of ${name}`, () => this.#session.inventory(name)),
      digest: () => this.#digest(name),
      messages: () => this.#messages(name).map(({ text }) => text),
      messageKeys: () => this.#messages(name).map(({ keys }) => {
        if (keys === undefined) throw new Failure("unsupported", "the test player does not know the keys of messages")
        return keys
      }),
    }
  }

  act(player: string, action: Action, call?: Call): Promise<void> {
    return this.#do(`${action.kind} by ${player}`, () => this.#act(player, action, call), { waits: false })
  }

  step(ticks: number, call?: Call): Promise<void> {
    return this.#do(`step(${ticks})`, () => this.#step(ticks, call))
  }

  until(condition: Condition, max: number, call?: Call): Promise<number> {
    return this.#do(`until(${describe(condition)})`, async () => {
      const { ticks, missing } = await this.#until(condition, max, call)
      if (missing) throw new Stopped(missing)
      return ticks
    })
  }

  /** Like `until`, but the run goes on when the blocks did not come. Then it was only a number of steps. */
  tryUntil(condition: Record<string, string>, max: number): Promise<boolean> {
    return this.#do(`until(${describe(condition)})`, async () => {
      const { operation, missing } = await this.#until(condition, max)
      if (missing) delete operation.until
      return !missing
    })
  }

  /** What a player knows. A player or a server that cannot show this kind of thing makes the test unsupported. */
  #view(player: string, kind: Probe["kind"]): View {
    const missing = this.#session.hello.capabilities.includes(`no-probe:${kind}`) ? this.#session.hello.engine : "the test player"
    const view = missing === "the test player" ? this.#session.knowledge(player) : undefined
    if (!view && this.#present.has(player)) this.#fail(new Failure("unsupported", `${missing} does not report ${kind} probes`))
    if (!view && !this.#present.has(player)) this.#fail(new Failure("error", `${player} is not in the world`))
    if (this.#failure) throw this.#failure
    return view!
  }

  async #blockAt(pos: Pos, dimension: string | undefined): Promise<string> {
    this.#require("dimensions", "cannot tell the blocks of a dimension")
    return this.#session.blockState(add(pos, ORIGIN), dimension)
  }

  async #inside(type?: string, dimension?: string): Promise<InnerEntity[]> {
    this.#require("entities", "cannot show what is inside its entities")
    if (dimension !== undefined) this.#require("dimensions", "has one dimension only")
    const all = await this.#session.entities(dimension)
    return all.filter((entity) => !type || entity.type === type).map(({ pos, path, ...entity }) => ({
      ...entity,
      pos: subtract(pos, ORIGIN),
      ...(path !== undefined && { path: path && { ...path, nodes: path.nodes.map((node) => subtract(node, ORIGIN)) } }),
    }))
  }

  async #worldRandom(seed: string | undefined, call: Call): Promise<string> {
    this.#require("world-random", "cannot set or read the world's source")
    this.#begin({ tick: this.#session.tick, kind: "world-random", ...(seed !== undefined && { seed }) }, call)
    return this.#session.worldRandom(seed)
  }

  async #spawnInChunk(wanted: SpawnInChunk, call: Call): Promise<SpawnedInChunk> {
    this.#require("spawn-in-chunk", "cannot spawn mobs for one chunk")
    this.#begin({ tick: this.#session.tick, kind: "spawn-in-chunk", ...wanted }, call)
    return this.#session.spawnInChunk(wanted)
  }

  #require(capability: string, missing: string) {
    const { capabilities, engine } = this.#session.hello
    if (!capabilities.includes(capability)) throw new Failure("unsupported", `${engine} ${missing}`)
  }

  async #spawn(type: string, pos: Place, data: string | undefined, seed: string | undefined, call: Call, dimension?: string): Promise<string> {
    if (dimension !== undefined) this.#require("dimensions", "has one dimension only")
    if (seed !== undefined) this.#require("seeded-mobs", "cannot give an entity a seed")
    this.#begin({ tick: this.#session.tick, kind: "spawn", type, pos, ...(data !== undefined && { data }), ...(seed !== undefined && { seed }), ...(dimension !== undefined && { dimension }) }, call)
    await this.#session.spawn(type, add(pos, ORIGIN), data, seed, dimension)
    const seen = (this.#file.probes?.[this.#names[0]!] ?? []).filter(
      (probe) => probe.kind === "entity" && probe.change === "appear" && probe.type === type,
    )
    const number = Math.max(seen.length, this.#spawned.get(type) ?? 0) + 1
    this.#spawned.set(type, number)
    return number === 1 ? type : `${type}#${number}`
  }

  async #stop(kill = false): Promise<void> {
    await this.#withoutClock(() => this.#session.stop({ kill }))
    this.#present.clear()
  }

  #start(): Promise<void> {
    return this.#withoutClock(() => this.#session.start())
  }

  /** Starting a JVM has its own limit, and its time says nothing about the test. */
  async #withoutClock<T>(work: () => Promise<T>): Promise<T> {
    this.#clock?.stop()
    const result = await work()
    this.#clock?.start()
    return result
  }

  async #visit(names: readonly string[], call: Call): Promise<Visitor[]> {
    const operation: Step = { tick: this.#session.tick, kind: "step", ticks: 0 }
    this.#begin(operation, call)
    const visitors = await this.#session.invite(names, async () => {
      operation.ticks++
      this.#record(this.#toScene(await this.#session.step(1)), 1)
    })
    return names.map((name, index) => this.#visitor(name, visitors[index]!))
  }

  #visitor(name: string, id: string): Visitor {
    const session = this.#session
    return {
      name,
      welcome: () =>
        this.#do(`the welcome of ${name}`, async () => {
          const { compression, ...welcome } = await session.welcome(id)
          return welcome
        }),
      received: () => this.#do(`what ${name} received`, () => session.received(id)),
      blocks: () =>
        this.#do(`the blocks of ${name}`, async () => {
          const blocks = (await session.blocksOf(id)).map(({ pos, state }) => ({ pos: subtract(pos, ORIGIN), state }))
          return Object.fromEntries(blocks.sort((a, b) => comparePos(a.pos, b.pos)).map(({ pos, state }) => [formatPos(pos), state]))
        }),
      send: (packets) => this.#do(`packets of ${name}`, () => session.sendAs(id, packets)),
      goodbye: () => session.goodbye(id) ?? null,
    }
  }

  async #leave(player: string, call: Call): Promise<void> {
    if (!this.#present.delete(player)) throw new Failure("error", `${player} is not in the world`)
    this.#begin({ tick: this.#session.tick, kind: "leave", player }, call)
    await this.#session.leaveNow(player)
  }

  async #join(player: string, call: Call): Promise<void> {
    if (this.#present.has(player)) throw new Failure("error", `${player} is already in the world`)
    this.#begin({ tick: this.#session.tick, kind: "join", player }, call)
    await this.#session.joinNow(player)
    this.#present.add(player)
    // A newcomer first answers where the server put it, and until then the server ignores its hands.
    await this.#step(1, call)
  }

  async #open(player: string, pos: Pos, max: number, call: Call): Promise<Window> {
    const before = this.#view(player, "window").window
    await this.#act(player, { kind: "use", pos, face: "up" }, call)
    const { missing } = await this.#until(() => {
      const { window } = this.#view(player, "window")
      return window !== undefined && window !== before
    }, max, call)
    if (missing) throw new Stopped({ ...missing, where: formatPos(pos), expected: `a window within ${max} ticks`, actual: "no window" })
    return this.#window(player)
  }

  #window(player: string): Window {
    const view = () => this.#view(player, "window")
    const { name, type, title } = view().window!
    const items = () => view().window?.items ?? new Map<number, string>()
    const shownItems = () => Object.fromEntries([...items()].sort(([a], [b]) => a - b).map(([slot, item]) => [String(slot), item]))
    const click = (slot: string, button = 0, input: ClickInput = "pickup") =>
      this.#act(player, { kind: "click", window: name, slot, button, input })
    const move = async (from: string, to: string, held: number, count: number) => {
      await click(from)
      if (count === held) await click(to)
      else {
        for (let index = 0; index < count; index++) await click(to, 1)
        await click(from)
      }
      await this.#step(1)
    }
    const part = (source: [string, string][], item: string, count: number | undefined, where: string) => {
      const found = slotWith(source, item, count)
      if (!found) throw new Failure("error", `there is no slot with ${count ?? "any"} ${item} in ${where}`)
      return found
    }
    return {
      name,
      type,
      title,
      get items() {
        return shownItems()
      },
      put: (item, count, { slot } = {}) =>
        this.#do(`putting ${item} into ${name}`, async () => {
          // Armour and the crafting grid are not in this window.
          const from = part([...view().inventory].filter(([slot]) => CARRIED.includes(slot)), item, count, `the inventory of ${player}`)
          await move(from.slot, String(slot ?? slotForPart(items())), from.held, count ?? from.held)
        }),
      take: (item, count) =>
        this.#do(`taking ${item} out of ${name}`, async () => {
          const from = part([...items()].map(([slot, what]) => [String(slot), what]), item, count, name)
          await move(from.slot, freeSlot(view(), CARRIED), from.held, count ?? from.held)
        }),
      click: (slot, { button, input } = {}) => this.#do(`a click in ${name}`, () => click(String(slot), button, input)),
      press: (button) => this.act(player, { kind: "press", window: name, button }),
      choose: (slot, index) => this.act(player, { kind: "choose", window: name, slot: String(slot), index }),
      shut: (slot, shut = true) => this.act(player, { kind: "shut", window: name, slot, shut }),
      recipe: (item, { all = false } = {}) => this.act(player, { kind: "recipe", window: name, item, all }),
      rename: (text) => this.act(player, { kind: "rename", name: text }),
      values: () => [...(view().window?.values ?? new Map<number, number>())].sort(([a], [b]) => a - b).map(([, value]) => value),
      close: () => this.act(player, { kind: "close", window: name }),
    }
  }

  /** Runs operations strictly one after another and remembers the first failure, even if the test swallows it. */
  #do<T>(name: string, work: () => Promise<T>, { waits = true } = {}): Promise<T> {
    const operation = async () => {
      if (this.#ended) throw new Failure("error", `${name} came after the end of the test`)
      if (this.#failure) throw this.#failure
      if (this.#current) {
        this.#fail(new Failure("error", `${name} started during ${this.#current}: await every operation`))
        throw this.#failure
      }
      this.#current = name
      try {
        if (!this.#ready) await this.#setUp()
        await this.#pause()
        if (waits) await this.#settle()
        return await work()
      } catch (error) {
        this.#fail(error)
        throw this.#failure
      } finally {
        this.#current = undefined
      }
    }
    const result = operation()
    result.catch(() => {})
    return result
  }

  place(blocks: Record<string, string>, dimension?: string): void {
    if (this.#ready) throw new Failure("error", "place the whole scene before the first action")
    const placed = Object.entries(blocks).map(([position, state]) => ({ pos: parsePos(position), state: normalizeState(state) }))
    if (dimension === undefined) return this.#add(placed)
    this.#require("dimensions", "has one dimension only")
    this.#elsewhere.push({ dimension, blocks: placed })
  }

  load(path: string, at: Pos): void {
    if (this.#ready) throw new Failure("error", "load the whole scene before the first action")
    const { blocks, notes } = loadMachine(path, at, this.#room)
    this.#add(blocks)
    if (notes.length) this.#file.notes = [...(this.#file.notes ?? []), ...notes]
  }

  /** Many files may each be small enough, so the whole scene is counted before it grows. */
  #add(blocks: { pos: Pos; state: string }[]): void {
    const added = new Map(blocks.map((block) => [formatPos(block.pos), block]))
    let total = this.#scene.size
    for (const position of added.keys()) if (!this.#scene.has(position)) total++
    requireFewBlocks(total)
    for (const [position, block] of added) this.#scene.set(position, block)
  }

  /** Tick 1 belongs to the scene: players see it arrive, and the runner checks it. */
  async #setUp(): Promise<void> {
    const blocks = [...this.#scene.values()]
    requireRoom(blocks.map(({ pos }) => pos), this.#room, this.#session.engine)
    if (blocks.length) {
      try {
        await this.#session.scene(blocks.map(({ pos, state }) => ({ pos: add(pos, ORIGIN), state })))
      } catch (error) {
        if (error instanceof RpcError && error.code === "invalid") throw new Failure("setup-failed", `scene refused: ${error.message}`)
        throw error
      }
    }
    for (const { dimension, blocks } of this.#elsewhere) {
      await this.#session.scene(blocks.map(({ pos, state }) => ({ pos: add(pos, ORIGIN), state })), dimension)
    }
    const loose = looseWires(Object.fromEntries(blocks.map(({ pos, state }) => [formatPos(pos), state])))
    if (loose.length) this.#file.notes = [...(this.#file.notes ?? []), noteOnWires(this.#file.test.name, loose)]
    const seen = this.#toScene(await this.#session.step(1))
    for (const player of this.#names) seen[player] = this.#takeScene(player, blocks, seen[player]!)
    this.#ready = true
    this.onStep?.({ kind: "scene", scene: this.#file.scene })
    this.#record(seen, 1)
  }

  #digest(player: string): string {
    if (!this.#ready) throw new Failure("error", "digest() was called before the first step, when there are no changes to hash")
    if (!this.#digests.has(player)) this.#digests.set(player, new Digest(this.#file.scene))
    return this.#digests.get(player)!.of(this.#file.observed[player]!)
  }

  /** Checks that the scene arrived and returns the events that are not part of it. */
  #takeScene(player: string, blocks: { pos: Pos; state: string }[], events: Event[]): Event[] {
    const taken = new Set<Event>()
    const arrivals = Map.groupBy(events, (event) => (event.kind === "block" ? formatPos(event.pos) : undefined))
    const scene: RunFile["scene"] = []
    const wrong: string[] = []
    for (const { pos, state } of blocks) {
      const arrival = arrivals.get(formatPos(pos))?.find((event) => event.kind === "block" && matches(state, event.state))
      if (arrival?.kind === "block") {
        taken.add(arrival)
        scene.push({ pos, state: arrival.state })
      } else wrong.push(`${formatPos(pos)} should be ${state}, ${player} sees ${this.block(player, pos)}`)
    }
    if (wrong.length) throw new Failure("setup-failed", `${wrong.length} of ${blocks.length} blocks wrong, first ${wrong[0]}`)
    if (player === this.#names[0]) this.#file.scene = scene
    else if (!isDeepStrictEqual(scene, this.#file.scene)) {
      throw new Failure("setup-failed", `${player} and ${this.#names[0]} see different scenes`)
    }
    return events.filter((event) => !taken.has(event))
  }

  async #act(player: string, action: Action, call?: Call): Promise<void> {
    if (!this.#present.has(player)) throw new Failure("error", `${player} is not in the world`)
    this.#begin({ tick: this.#session.tick, kind: "act", player, action }, call)
    if (action.kind === "move") {
      if (action.mayBeRefused) this.#tries.add(player)
      else this.#tries.delete(player)
    }
    if (action.kind === "command" && action.mayBeUnknown) this.#guesses.add(player)
    if (action.kind === "hold") this.#requireItem(action.item)
    const done = this.#file.operations.length
    const answer = this.#session.act(player, toWorld(action))
    answer.catch((error: unknown) => {
      if (this.#failure) return
      this.#fail(error instanceof RpcError ? this.#refusal(error, call) : error)
      // The run ends with what was refused, although later actions of this tick may be on their way.
      this.#file.operations.splice(done)
    })
    this.#unanswered.push(answer)
  }

  /** By now the test may be some lines further. */
  #refusal(error: RpcError, call?: Call): Error {
    const { message, outcome } = explainRefusal(error)
    const source = call?.sourceIn(this.#file.test.file)
    return new Failure(outcome, source ? `${message} (${source.file}:${source.line})` : message)
  }

  async #settle(): Promise<void> {
    if (!this.#unanswered.length) return
    await Promise.allSettled(this.#unanswered.splice(0))
    if (this.#failure) throw this.#failure
  }

  async #step(ticks: number, call?: Call): Promise<void> {
    if (!Number.isInteger(ticks) || ticks < 1) throw new Failure("error", `step(${ticks}): not a number of ticks`)
    this.#begin({ tick: this.#session.tick, kind: "step", ticks }, call)
    await this.#settle()
    this.#record(this.#toScene(await this.#session.step(ticks)), ticks)
  }

  async #until(condition: Condition, max: number, call?: Call): Promise<{ operation: Step; ticks: number; missing?: Difference }> {
    const player = this.#names[0]!
    const operation: Step = { tick: this.#session.tick, kind: "step", ticks: 0 }
    const blocks =
      typeof condition === "function"
        ? []
        : Object.entries(condition).map(([pos, state]) => ({ pos: parsePos(pos), state: normalizeState(state) }))
    if (blocks.length) operation.until = { player, blocks }
    this.#begin(operation, call)
    await this.#settle()

    const missing = () => blocks.find(({ pos, state }) => !matches(state, this.block(player, pos)))
    const met = typeof condition === "function" ? condition : () => !missing()
    while (!met()) {
      if (operation.ticks >= max) {
        const block = missing()
        const difference = {
          tick: this.#session.tick,
          where: block ? formatPos(block.pos) : "until",
          expected: `${block?.state ?? "the condition"} within ${max} ticks`,
          actual: block ? this.block(player, block.pos) : "not met",
        }
        return { operation, ticks: operation.ticks, missing: difference }
      }
      operation.ticks++
      this.#record(this.#toScene(await this.#session.step(1)), 1)
    }
    return { operation, ticks: operation.ticks }
  }

  #check(name: string, value: unknown, call: Call): void {
    if (this.#current) throw new Failure("error", `check("${name}") during ${this.#current}: await every operation`)
    if (value instanceof Promise) throw new Failure("error", `check("${name}") got a promise: await it first`)
    const json = JSON.stringify(value)
    if (json === undefined) throw new Failure("error", `check("${name}") got ${String(value)}, which cannot be saved`)
    const check: RunFile["checks"][number] = { tick: this.#session.tick, name, value: JSON.parse(json) }
    const index = this.#file.checks.push(check) - 1
    this.#calls.set(check, call)
    if (!this.onStep) return
    this.#locate(check, call)
    this.onStep({ kind: "check", index, check })
  }

  #messages(player: string) {
    return this.#file.observed[player]!.filter((event) => event.kind === "message")
  }

  /** Everything that is not air for this player, by position in the scene. */
  view(player: string): Map<string, string> {
    return new Map([...this.#session.view(player)].map(([pos, state]) => [formatPos(subtract(parsePos(pos), ORIGIN)), state]))
  }

  block(player: string, pos: Pos): string {
    return this.#session.block(player, formatPos(add(pos, ORIGIN)))
  }

  /** Without the command the test would go on in a world that it did not ask for, and fail for a reason that says nothing. */
  #requireKnownCommands(events: Seen[string]): void {
    const { engine } = this.#session.hello
    const lack = events.find((event) => event.kind === "message" && event.text.toLowerCase().startsWith(`${engine} has no `))
    if (lack?.kind === "message") throw new Failure("unsupported", lack.text)
    const index = events.findIndex((event) => event.kind === "message" && event.text === UNKNOWN_COMMAND)
    if (index < 0) return
    const command = events.slice(index + 1).find((event) => event.kind === "message")?.text.replace("<--[HERE]", "")
    throw new Failure("unsupported", `${engine} does not know the command "/${command ?? ""}"`)
  }

  #record(seen: Seen, ticks: number): void {
    this.#given.clear()
    for (const player of this.#present) {
      this.#file.observed[player]!.push(...seen[player]!)
      this.#file.probes?.[player]?.push(...(this.#session.probes(player) ?? []).map(toScene))
    }
    if (this.onStep) this.#report(seen, this.#session.tick - ticks, this.onStep)
    for (const player of this.#present) {
      const refused = this.#session.probes(player)?.find((probe) => probe.kind === "refused")
      if (refused && !this.#tries.has(player)) {
        const { to, pos } = toScene(refused)
        throw new Stopped({
          tick: refused.tick,
          where: player,
          expected: `at ${formatPos(to)}`,
          actual: `moved back to ${formatPos(pos)}, the server refused the move`,
        })
      }
      if (!this.#guesses.delete(player)) this.#requireKnownCommands(seen[player]!)
      const gone = seen[player]!.find((event) => event.kind === "disconnect")
      if (gone) throw new Stopped({ tick: gone.tick, where: player, expected: "connected", actual: `disconnected: ${gone.reason}` })
    }
    // The blocks of a scene may lie at the edge, and they arrive in tick 1.
    if (this.#session.tick > 1) for (const player of this.#names) this.#requireSight(player)
  }

  #requireItem(item: string): void {
    const { capabilities, engine } = this.#session.hello
    if (capabilities.includes(`no-item:${item}`)) throw new Failure("unsupported", `${engine} does not know what ${item} does`)
  }

  #requireSight(player: string): void {
    const lost = this.#session.outOfSight(player)
    if (!lost) return
    const pos = formatPos(subtract(lost.pos, ORIGIN))
    const what = lost.left ? `${player} moved away and no longer sees the block at ${pos}` : `a block changed at ${pos}, at the edge of the chunks ${player} has loaded`
    const advice = this.#room ? "" : ', or give the test { room: "large" }'
    throw new OutOfSight(lost.tick, `tick ${lost.tick}: ${what}, so later changes there would be missing from the result. Stop the machine earlier, move the player along with it${advice}`)
  }

  #report(seen: Seen, before: number, onStep: Listener): void {
    for (let tick = before + 1; tick <= this.#session.tick; tick++) {
      const observed = Object.fromEntries(Object.keys(seen).map((player) => [player, seen[player]!.filter((event) => event.tick === tick)]))
      const probes = Object.fromEntries([...this.#present].flatMap((player) => {
        const noticed = this.#session.probes(player)
        return noticed ? [[player, noticed.filter((probe) => probe.tick === tick).map(toScene)]] : []
      }))
      onStep({ kind: "tick", tick, observed, ...(Object.keys(probes).length > 0 && { probes }) })
    }
  }

  #toScene(seen: Seen): Seen {
    const moved = (event: Event): Event => (event.kind === "block" ? { ...event, pos: subtract(event.pos, ORIGIN) } : event)
    return Object.fromEntries(Object.entries(seen).map(([player, events]) => [player, events.map(moved)]))
  }
}

const HOTBAR = Array.from({ length: 9 }, (_, index) => `hotbar.${index}`)
const BAG = Array.from({ length: 27 }, (_, index) => `inventory.${index}`)
const CARRIED = [...HOTBAR, ...BAG]

function freeSlot({ inventory }: View, slots: string[]): string {
  const free = slots.find((slot) => !inventory.has(slot))
  if (!free) throw new Failure("error", "the player has no empty slot")
  return free
}

function square(state: string, size: number, y: number): Record<string, string> {
  const line = Array.from({ length: size }, (_, index) => index - Math.floor(size / 2))
  return Object.fromEntries(line.flatMap((x) => line.map((z) => [`${x} ${y} ${z}`, state])))
}

function noteOnWires(test: string, [first, ...others]: string[]): string {
  const more = others.length ? ` and ${others.length} more` : ""
  return `${test}: the wire at ${first}${more} has an open side towards something that it connects to in a game. Name its sides, such as "east=side", or "east=none" if the test needs that`
}

function packFiles(files: Readonly<Record<string, unknown>>): Record<string, string> {
  const usual = { "pack.mcmeta": { pack: { description: "", min_format: PACK_FORMAT, max_format: PACK_FORMAT } } }
  return Object.fromEntries(Object.entries({ ...usual, ...files }).map(([path, content]) => [path, typeof content === "string" ? content : JSON.stringify(content)]))
}

/** Four decimals are what the player reports, and subtracting must not add more. */
const relative = (place: Place): Place => subtract(place, ORIGIN).map((value) => Math.round(value * 10_000) / 10_000) as Place

const shown = (entity: Entity): SeenEntity => ({ ...entity, pos: formatPos(relative(entity.pos)) })

function toScene<Kind extends Probe>(probe: Kind): Kind {
  const { pos, to, steps } = probe as { pos?: Place; to?: Place; steps?: MoveStep[] }
  return {
    ...probe,
    ...(pos && { pos: relative(pos) }),
    ...(to && { to: relative(to) }),
    ...(steps && { steps: steps.map((step) => ({ ...step, pos: relative(step.pos) })) }),
  }
}

function toWorld(action: Action): Action {
  if (action.kind === "move" || action.kind === "drive") return { ...action, to: add(action.to, ORIGIN) }
  if (action.kind === "use" || action.kind === "break" || action.kind === "pick" || action.kind === "write") return { ...action, pos: add(action.pos, ORIGIN) }
  return action
}

function describe(condition: Condition): string {
  if (typeof condition === "function") return "function"
  return Object.entries(condition).map(([pos, state]) => `${pos} ${state}`).join(", ")
}

const explainRefusal = ({ code, message }: RpcError): Failure => new Failure(code === "unsupported" ? "unsupported" : "error", `${code}: ${message}`)

function explain(error: unknown): Error {
  if (error instanceof Failure || error instanceof Stopped || error instanceof Cancelled) return error
  if (error instanceof RpcError) return explainRefusal(error)
  const place = error instanceof Error ? /(?:file:\/\/)?(\/[^\s()]+:\d+):\d+/.exec(error.stack ?? "")?.[1] : undefined
  return new Failure("error", place ? `${messageOf(error)} (${place})` : messageOf(error))
}
