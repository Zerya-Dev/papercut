import { once } from "node:events"
import { appendFileSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { connect, type Socket } from "node:net"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { setTimeout as sleep } from "node:timers/promises"
import type { Acted, Action, Event, Hello, InnerEntity, Items, LostSight, Observed, Place, Pos, Probe, Ready, Received, SpawnedInChunk, SpawnInChunk, Status, StepResult, TestStart, Welcome } from "./protocol.ts"
import { PROTOCOL_VERSION } from "./protocol.ts"
import { AIR, formatPos } from "./blocks.ts"
import type { Engine } from "./engines.ts"
import { Failure, messageOf } from "./failure.ts"
import { Supervised } from "./process.ts"
import { Rpc } from "./rpc.ts"
import { View } from "./view.ts"

const START_TIMEOUT = Number(process.env.MPT_START_TIMEOUT ?? 120_000)

// Vanilla gives up on a login after 600 ticks, so ticks must not race ahead of a player that is still loading.
const JOIN_PACE = 20

const LEAVE_TIMEOUT = 2_000

const HANG_UP_TIMEOUT = 10_000

/** Fewer than the servers accept at the same time. */
const CALLERS_AT_ONCE = 50

/** Test players outlive a session, so a number is never used again. */
let visits = 0

/** Somebody who is in the world for a while and not part of the test. */
interface Visitor {
  name: string
  sent: number
  goodbye?: string
}

export type Seen = Record<string, Event[]>

/** The process that plays all test players. Loading Mojang's classes takes seconds, so it outlives a server. */
export class TestPlayers {
  readonly rpc: Rpc
  readonly process: Supervised

  constructor(engine: Engine) {
    this.process = takeEarly(engine) ?? new Supervised({ command: engine.player, cwd: engine.cwd })
    this.rpc = new Rpc("the test player", this.process.stdout, this.process.stdin)
  }
}

/** What `watch/entry.ts` leaves for the first session of its engine. */
export interface StartedEarly {
  mptEarly?: { engine: string; process: Supervised }
}

function takeEarly(engine: Engine): Supervised | undefined {
  const shared = globalThis as StartedEarly
  if (shared.mptEarly?.engine !== engine.name) return undefined
  const { process } = shared.mptEarly
  delete shared.mptEarly
  return process.hasEnded ? undefined : process
}

/** One running server with its driver and its test player process. Positions here are world coordinates. */
export class Session {
  readonly engine: Engine
  /** How many chunks far the server and its players see, when a test asked for more than usual. */
  readonly viewDistance: number | undefined
  hello!: Hello
  tick = 0
  /** A session that failed may be in any state and must not be used again. */
  broken = false
  /** It was restarted during a test, so it is no longer like a fresh one. */
  worn = false
  /** Packets from this many bytes on are compressed, if the server can do that. */
  readonly compression: number | undefined
  /** People who joined by themselves, and how many packets the server has to have from each before the next tick. */
  guests: Record<string, number> = {}
  readonly #workdir: string
  /** Whose server runs, in the chain of the engine. */
  #turn = 0
  #isRunning = true
  #server: Supervised
  /** The first process removes the folder when it is let go, so it is kept until the end. */
  readonly #stopped: Supervised[] = []
  readonly #players: TestPlayers
  #driver: Rpc | undefined
  #socket: Socket | undefined
  #ports!: Ready
  /** The latest `sent` of every connected player, in the order in which they joined. */
  readonly #sent = new Map<string, number>()
  /** By the names under which the test player process knows them. */
  readonly #visitors = new Map<string, Visitor>()
  /** Who is on the way in. Their packets count from 0, also when somebody with that name is still here. */
  readonly #coming = new Set<string>()
  readonly #outOfSight = new Map<string, LostSight | undefined>()
  readonly #views = new Map<string, Map<string, string>>()
  readonly #knowledge = new Map<string, View>()
  #probes = new Map<string, Probe[]>()
  #seesProbes = false
  /** Ticks before the last restart, after which the server counts from 0 again. */
  #earlier = 0

  static async start(engine: Engine, viewDistance?: number, players = new TestPlayers(engine), compression?: number): Promise<Session> {
    const session = new Session(engine, viewDistance, players, compression)
    try {
      await session.#connect()
      return session
    } catch (error) {
      await session.close()
      throw Object.assign(new Failure("error", messageOf(error)), { log: session.log })
    }
  }

  private constructor(engine: Engine, viewDistance: number | undefined, players: TestPlayers, compression: number | undefined) {
    this.engine = engine
    this.viewDistance = viewDistance
    this.compression = compression
    this.#players = players
    this.#workdir = mkdtempSync(join(tmpdir(), "mpt-"))
    this.#server = this.#startServer(engine.chain?.[0] ?? engine, { remove: this.#workdir })
    void players.process.exited.then((code) => this.#break(`the test player exited with ${code}`, players.process))
  }

  #startServer(engine: Engine, more: { env?: Record<string, string>; remove?: string }, readyFile = this.#readyFile): Supervised {
    rmSync(readyFile, { force: true })
    const server = new Supervised({
      command: engine.server.map((part) => part.replace("{workdir}", this.#workdir)),
      cwd: engine.cwd,
      ...more,
      env: {
        MPT_READY: readyFile,
        MPT_WORLD: join(this.#workdir, "world"),
        ...(this.viewDistance !== undefined && { MPT_VIEW: String(this.viewDistance) }),
        ...(this.compression !== undefined && { MPT_COMPRESSION: String(this.compression) }),
        ...more.env,
      },
    })
    server.logOutput()
    return server
  }

  get #readyFile(): string {
    return join(this.#workdir, "ready.json")
  }

  /** Where the server listens for players. */
  get port(): number {
    return this.#ports.game
  }

  get players(): string[] {
    return [...this.#sent.keys()]
  }

  get log(): string {
    return [...section("server", this.#server.log), ...section("player", this.#players.process.log)].join("\n")
  }

  /** What this player sees at a position now. */
  block(player: string, position: string): string {
    return this.#views.get(player)?.get(position) ?? AIR
  }

  /** Every block that is not air for this player, by world position. */
  view(player: string): ReadonlyMap<string, string> {
    return new Map([...(this.#views.get(player) ?? [])].filter(([, state]) => state !== AIR))
  }

  /** Where this player began to miss something during the last step. */
  outOfSight(player: string): LostSight | undefined {
    return this.#outOfSight.get(player)
  }

  /** What this player knows besides blocks, or nothing if the test player cannot tell. */
  knowledge(player: string): View | undefined {
    return this.#knowledge.get(player)
  }

  /** What this player saw besides blocks and messages in the last step. */
  probes(player: string): Probe[] | undefined {
    return this.#probes.get(player)
  }

  async spawn(type: string, pos: Place, data?: string, seed?: string, dimension?: string): Promise<void> {
    await this.#drive("spawn", { type, pos, ...(data !== undefined && { data }), ...(seed !== undefined && { seed }), ...(dimension !== undefined && { dimension }) })
  }

  /** What is inside every entity that is not a player, by rising id. */
  async entities(dimension?: string): Promise<InnerEntity[]> {
    return ((await this.#drive("entities", dimension === undefined ? {} : { dimension })) as { entities: InnerEntity[] }).entities
  }

  async blockState(pos: Pos, dimension?: string): Promise<string> {
    return ((await this.#drive("block", { pos, ...(dimension !== undefined && { dimension }) })) as { state: string }).state
  }

  async setRights(player: string, level: number): Promise<void> {
    await this.#drive("set_rights", { player, level })
  }

  async worldRandom(seed?: string): Promise<string> {
    return ((await this.#drive("world_random", seed === undefined ? {} : { seed })) as { random: string }).random
  }

  async spawnInChunk(wanted: SpawnInChunk): Promise<SpawnedInChunk> {
    return (await this.#drive("spawn_in_chunk", wanted)) as SpawnedInChunk
  }

  async give(player: string, slot: string, item: string, count: number): Promise<void> {
    await this.#drive("give", { player, slot, item, count })
  }

  /** Joins between two ticks. */
  async joinNow(player: string): Promise<void> {
    await this.#join(player, () => this.#drive("connect", {}))
    const blocks = await this.blocksOf(player)
    if (this.#seesProbes) this.#learn(player, [])
    this.#views.set(player, new Map(blocks.map(({ pos, state }) => [formatPos(pos), state])))
  }

  /** The player is gone in the next tick. */
  async leaveNow(player: string): Promise<void> {
    await this.#players.rpc.request("leave", { player })
    this.#forget(player)
  }

  /** Replaces a data pack of the world. The server is not used for another test then, which would still have the pack. */
  addPack(name: string, files: Readonly<Record<string, string>>): void {
    const { datapacks } = this.#ports
    if (!datapacks) throw new Failure("unsupported", `${this.hello.engine} does not say where the data packs of its world are ("datapacks" in mpt/docs/protocol.md)`)
    this.worn = true
    const folder = join(datapacks, name)
    rmSync(folder, { recursive: true, force: true })
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(folder, path)), { recursive: true })
      writeFileSync(join(folder, path), text)
    }
  }

  /** The folder of the world, for a look into its files. */
  get world(): string {
    this.#requireSavedWorld("does not say that it keeps the world where others find it")
    return join(this.#workdir, "world")
  }

  /** The server saves the world and ends, or is killed in the middle of whatever it does. Everybody is outside then. */
  async stop({ kill = false } = {}): Promise<void> {
    if (!this.#isRunning) throw new Failure("error", "the server does not run, so it cannot stop")
    if (this.#next !== this.#current) this.#requireSavedWorld(`cannot give its world to ${this.#next.name}`)
    if (!kill) await this.#drive("stop", {})
    this.worn = true
    this.#socket = undefined
    if (kill) await this.#server.kill()
    else await this.#exit()
    this.#isRunning = false
    for (const player of this.players) await this.leaveNow(player)
    await this.#sendVisitorsAway()
    this.#stopped.push(this.#server)
    this.#earlier = this.tick
  }

  async #exit(): Promise<void> {
    const exit = await Promise.race([this.#server.exited, sleep(START_TIMEOUT, "timeout", { ref: false })])
    if (exit === "timeout") throw new Failure("error", `the server did not stop within ${START_TIMEOUT / 1000} s${reasonIn(this.#server)}`)
    if (exit !== "0") throw new Failure("error", `the server exited with code ${exit} when it was asked to stop${reasonIn(this.#server)}`)
  }

  /** The next server of the chain goes on with the world, or the same one again. */
  async start(): Promise<void> {
    if (this.#isRunning) throw new Failure("error", "the server runs already")
    const isAnother = this.#next !== this.#current
    this.#server = this.#startServer(this.#next, { env: { MPT_RESTARTED: "1" } })
    this.#isRunning = true
    this.#turn++
    await this.#connect()
    if (isAnother) this.#requireSavedWorld("cannot go on with the world of another server")
  }

  /**
   * Starts the next server once more on the world, also while one runs there, and tells how it ended before it was ready.
   * One that gets ready is killed.
   */
  async refusal(): Promise<{ code: string | undefined; reason: string | undefined } | undefined> {
    this.worn = true
    const readyFile = join(this.#workdir, "refused.json")
    const server = this.#startServer(this.#next, { env: { MPT_RESTARTED: "1" } }, readyFile)
    this.#stopped.push(server)
    try {
      await this.#ready(server, readyFile)
      return undefined
    } catch (error) {
      if (!server.hasEnded) throw error
      const code = await server.exited
      // The last of its output comes when the shell around it is gone, too.
      await server.stop()
      await server.closed
      return { code, reason: lastLine(server) }
    } finally {
      await server.stop()
    }
  }

  get #current(): Engine {
    return this.engine.chain?.[Math.min(this.#turn, this.engine.chain.length - 1)] ?? this.engine
  }

  get #next(): Engine {
    return this.engine.chain?.[Math.min(this.#turn + 1, this.engine.chain.length - 1)] ?? this.engine
  }

  #requireSavedWorld(otherwise: string): void {
    if (!this.hello.capabilities.includes("saves-world")) throw new Failure("unsupported", `${this.hello.engine} ${otherwise} ("saves-world" in mpt/docs/protocol.md)`)
  }

  status(): Promise<Status> {
    return this.#players.rpc.request<Status>("status", { port: this.port })
  }

  welcome(player: string): Promise<Welcome> {
    return this.#players.rpc.request<Welcome>("player:welcome", { player })
  }

  received(player: string): Promise<Received> {
    return this.#players.rpc.request<Received>("player:received", { player })
  }

  /** Every block that somebody has, also from the chunks they were sent. */
  async blocksOf(player: string): Promise<{ pos: Pos; state: string }[]> {
    return (await this.#players.rpc.request<{ blocks: { pos: Pos; state: string }[] }>("debug:blocks", { player })).blocks
  }

  /** Lets them all in at the same time, with `tick` for every tick that it takes, and returns what to call them here. */
  async invite(names: readonly string[], tick: () => Promise<void>): Promise<string[]> {
    const visitors = names.map((name) => ({ name, player: `visitor ${++visits}` }))
    await this.within(this.#comeIn(visitors, tick), `join of ${names.join(", ")}`)
    return visitors.map(({ player }) => player)
  }

  async #comeIn(visitors: { name: string; player: string }[], tick: () => Promise<void>): Promise<void> {
    let waiting = visitors.length
    for (const { name } of visitors) this.#coming.add(name)
    const coming = visitors.map(async ({ name, player }) => {
      try {
        const { sent } = await this.#players.rpc.request<Acted>("join", {
          player, name, port: this.port, ...(this.viewDistance !== undefined && { view: this.viewDistance }),
        })
        this.#visitors.set(player, { name, sent })
      } finally {
        this.#coming.delete(name)
        waiting--
      }
    })
    const everybody = Promise.all(coming)
    everybody.catch(() => {})
    while (waiting) {
      await tick()
      await Promise.race([Promise.allSettled(coming), sleep(JOIN_PACE)])
    }
    await everybody
  }

  /** Why this visitor lost the connection, as of the last step, or nothing if they still have it. */
  goodbye(visitor: string): string | undefined {
    return this.#visitors.get(visitor)?.goodbye
  }

  async sendAs(visitor: string, packets: readonly Uint8Array[]): Promise<void> {
    const encoded = packets.map((packet) => Buffer.from(packet).toString("base64"))
    const { sent } = await this.#players.rpc.request<Acted>("player:send", { player: visitor, packets: encoded })
    const known = this.#visitors.get(visitor)
    if (known) known.sent = sent
  }

  /** Sends away the visitors of the last test, and lets the others see that they are gone. */
  async dismiss(): Promise<void> {
    if (!this.#visitors.size) return
    await this.#sendVisitorsAway()
    await this.step(1)
  }

  async #sendVisitorsAway(): Promise<void> {
    await Promise.all([...this.#visitors.keys()].map((player) => this.#players.rpc.request("leave", { player })))
    this.#visitors.clear()
  }

  /** Each caller connects, sends these bytes and hangs up. The server must do the same then. */
  async call(callers: readonly Uint8Array[], tick: () => Promise<void>): Promise<void> {
    for (let first = 0; first < callers.length; first += CALLERS_AT_ONCE) {
      const calls = Promise.all(callers.slice(first, first + CALLERS_AT_ONCE).map((bytes) => this.#call(bytes)))
      calls.catch(() => {})
      await tick()
      await calls
    }
  }

  async #call(bytes: Uint8Array): Promise<void> {
    const socket = connect(this.port, "127.0.0.1")
    const closing = new Promise<boolean>((resolve) => socket.once("close", () => resolve(true)))
    // It may be cut off in the middle, which is as good as a close.
    socket.on("error", () => {}).resume().end(bytes)
    const closed = await Promise.race([closing, sleep(HANG_UP_TIMEOUT, false, { ref: false })])
    socket.destroy()
    if (!closed) throw new Failure("error", `the server keeps a connection whose client hung up ${HANG_UP_TIMEOUT / 1000} s ago`)
  }

  /** Lets go of the driver, after which the server has to end by itself, and returns its exit code. */
  async end(): Promise<string> {
    this.worn = true
    const socket = this.#socket
    this.#socket = undefined
    socket?.end()
    const exit = await Promise.race([this.#server.exited, sleep(START_TIMEOUT, "timeout", { ref: false })])
    return exit ?? "killed"
  }

  #forget(player: string): void {
    this.#sent.delete(player)
    this.#views.delete(player)
    this.#knowledge.delete(player)
    this.#probes.delete(player)
    this.#outOfSight.delete(player)
  }

  async join(players: readonly string[]): Promise<void> {
    for (const player of players) if (!this.#sent.has(player)) await this.#join(player)
  }

  /** An empty world at tick 0, with all players back at the joining position. */
  async reset(seed: string, test: string, dimensions = false): Promise<void> {
    const start: TestStart = { at: Date.now(), test }
    if (this.#ports.tests) appendFileSync(this.#ports.tests, `${JSON.stringify(start)}\n`)
    // Only a new server restores the other dimensions.
    if (dimensions) this.worn = true
    await this.#drive("reset", { seed, ...(dimensions && { dimensions: true as const }) })
    this.tick = 0
    await this.#observe()
    for (const player of this.players) {
      const left = [...this.#views.get(player)!].find(([, state]) => state !== AIR)
      if (left) throw new Failure("setup-failed", `after reset ${player} still sees ${left[1]} at world position ${left[0]}`)
    }
  }

  async scene(blocks: { pos: Pos; state: string }[], dimension?: string): Promise<void> {
    await this.#drive("scene", { blocks, ...(dimension !== undefined && { dimension }) })
  }

  /** With `counts` the driver handles exactly these packets, and later ones in a later step. */
  async step(ticks: number, counts = this.packetCounts()): Promise<Seen> {
    const before = this.tick
    const tick = this.#earlier + (await this.#drive<StepResult>("step", { ticks, received: counts })).tick
    if (tick !== before + ticks) throw new Failure("error", `the driver was asked for ${ticks} ticks from tick ${before}, but reports tick ${tick}`)
    this.tick = tick
    const seen = await this.#observe()
    for (const [player, events] of Object.entries(seen)) {
      const stray = events.find((event) => event.tick <= before || event.tick > tick)
      if (stray) throw new Failure("error", `${player} saw something at tick ${stray.tick}, outside of ${before + 1} to ${tick}`)
    }
    return seen
  }

  /** A request to the driver as it is. */
  ask<T>(method: string, params: unknown): Promise<T> {
    return this.#drive<T>(method, params)
  }

  /** Returns how many packets this player has sent then. */
  async act(player: string, action: Action): Promise<number> {
    const { sent } = await this.#players.rpc.request<Acted>("act", { player, action })
    this.#sent.set(player, sent)
    return sent
  }

  /** What this player holds and wears, as of the last observed tick. */
  inventory(player: string): Promise<Items> {
    return this.#players.rpc.request<Items>("player:inventory", { player })
  }

  /** Saves what the server recorded so far, because its folder goes away with it. */
  async keepRecording(path: string): Promise<void> {
    const { recording } = this.engine
    if (!recording) throw new Failure("error", `${this.engine.name} has no "recording" in its engine file`)
    // A server may write the end of a tick together with the next one.
    if (!this.broken) await this.step(1)
    mkdirSync(dirname(path), { recursive: true })
    copyFileSync(recording.file.replace("{workdir}", this.#workdir), path)
  }

  /** Every open and later request fails with this reason. */
  abort(reason: string): void {
    this.broken = true
    const error = new Failure("error", reason)
    this.#driver?.fail(error)
    this.#players.rpc.fail(error)
  }

  async close(): Promise<void> {
    this.abort("the session was closed")
    this.#socket?.destroy()
    await Promise.all([this.#stopServer(), this.#players.process.stop()])
  }

  /** Stops only the server and gives the test players to the next session, unless something broke. */
  async closeServer(): Promise<TestPlayers | undefined> {
    const players = this.broken ? undefined : await this.#leave()
    if (!players) {
      await this.close()
      return undefined
    }
    this.broken = true
    this.#socket?.destroy()
    await this.#stopServer()
    return players
  }

  async #stopServer(): Promise<void> {
    await this.#server.stop()
    await Promise.all(this.#stopped.map((server) => server.stop()))
  }

  async #leave(): Promise<TestPlayers | undefined> {
    const left = Promise.all(this.players.map((player) => this.#players.rpc.request("leave", { player })))
    const done = await Promise.race([left.then(() => true).catch(() => false), sleep(LEAVE_TIMEOUT, false, { ref: false })])
    return done ? this.#players : undefined
  }

  async #connect(): Promise<void> {
    this.#ports = await this.#ready()
    const socket = connect(this.#ports.driver, "127.0.0.1")
    this.#socket = socket
    socket.setNoDelay(true)
    this.#driver = new Rpc("the driver", socket, socket)
    socket.once("close", () => {
      if (this.#socket === socket) void this.#serverLost()
    })
    await once(socket, "connect")
    this.hello = await this.within(this.#drive<Hello>("hello", { protocol: PROTOCOL_VERSION }), "hello")
    if (this.hello.protocol !== PROTOCOL_VERSION) {
      throw new Failure("error", `protocol mismatch: the driver uses version ${this.hello.protocol}, this runner version ${PROTOCOL_VERSION}`)
    }
  }

  async #ready(server = this.#server, file = this.#readyFile): Promise<Ready> {
    const deadline = Date.now() + START_TIMEOUT
    let exit: { code: string | undefined } | undefined
    void server.exited.then((code) => (exit = { code }))
    while (!existsSync(file)) {
      if (exit) throw new Failure("error", `the server exited with ${exit.code} before it was ready${reasonIn(server)}`)
      if (Date.now() > deadline) throw new Failure("error", `timeout: the server was not ready within ${START_TIMEOUT / 1000} s`)
      await sleep(10)
    }
    return JSON.parse(readFileSync(file, "utf8")) as Ready
  }

  async #join(player: string, tick = () => this.#drive("step", { ticks: 1, received: this.packetCounts() })): Promise<void> {
    let answered = false
    const joining = this.#players.rpc
      .request<Acted>("join", { player, port: this.#ports.game, ...(this.viewDistance !== undefined && { view: this.viewDistance }) })
      .finally(() => (answered = true))
    joining.catch(() => {})
    const tickUntilAnswered = async () => {
      while (!answered) {
        await tick()
        await Promise.race([joining.catch(() => {}), sleep(JOIN_PACE)])
      }
      return joining
    }
    const { sent } = await this.within(tickUntilAnswered(), `join of ${player}`)
    this.#sent.set(player, sent)
    this.#views.set(player, new Map())
    this.#knowledge.delete(player)
  }

  async #observe(): Promise<Seen> {
    const tick = this.tick
    const visitors = [...this.#visitors].filter(([, { goodbye }]) => goodbye === undefined)
    const visits = visitors.map(async ([player, visitor]) => {
      const { events, sent } = await this.#players.rpc.request<Observed>("observe", { player, tick: tick - this.#earlier })
      visitor.sent = sent
      const goodbye = events.find((event) => event.kind === "disconnect")
      if (goodbye) visitor.goodbye = goodbye.reason
    })
    const answers = await Promise.all(
      this.players.map(async (player) => {
        const { events, probes, sent, outOfSight } = await this.#players.rpc.request<Observed>("observe", { player, tick: tick - this.#earlier })
        this.#sent.set(player, sent)
        for (const seen of [...events, ...(probes ?? [])]) seen.tick += this.#earlier
        this.#outOfSight.set(player, outOfSight && { ...outOfSight, tick: outOfSight.tick + this.#earlier })
        this.#learn(player, probes)
        const view = this.#views.get(player)!
        for (const event of events) {
          if (event.kind === "block") view.set(formatPos(event.pos), event.state)
          if (event.kind === "disconnect") this.broken = true
        }
        return [player, events] as const
      }),
    )
    await Promise.all(visits)
    return Object.fromEntries(answers)
  }

  #learn(player: string, probes: Probe[] | undefined): void {
    if (!probes) return
    this.#seesProbes = true
    if (!this.#knowledge.has(player)) this.#knowledge.set(player, new View())
    for (const probe of probes) this.#knowledge.get(player)!.apply(probe)
    this.#probes.set(player, probes)
  }

  /** How many packets the server has to have from each player before the next tick. */
  packetCounts(): Record<string, number> {
    const visitors = [...this.#visitors.values()].filter(({ name, goodbye }) => goodbye === undefined && !this.#coming.has(name))
    return { ...this.guests, ...Object.fromEntries(visitors.map(({ name, sent }) => [name, sent])), ...Object.fromEntries(this.#sent) }
  }

  async #drive<T>(method: string, params: unknown): Promise<T> {
    if (!this.#isRunning) throw new Failure("error", `the server is stopped, so it cannot answer ${method}`)
    return this.#driver!.request<T>(method, params)
  }

  /** Gives up on a server that never answers. */
  async within<T>(work: Promise<T>, what: string): Promise<T> {
    const timer = setTimeout(() => this.abort(`timeout: no answer to ${what} within ${START_TIMEOUT / 1000} s`), START_TIMEOUT)
    try {
      return await work
    } finally {
      clearTimeout(timer)
    }
  }

  async #serverLost(): Promise<void> {
    const code = await Promise.race([this.#server.exited, sleep(500, undefined, { ref: false })])
    this.#break(code === undefined ? "the server closed the driver connection" : `the server exited with ${code}`, this.#server)
  }

  #break(reason: string, process: Supervised): void {
    if (!this.broken) this.abort(reason + reasonIn(process))
  }
}

const lastLine = (process: Supervised): string | undefined => process.log.findLast((line) => line.trim() !== "")?.trim()

function reasonIn(process: Supervised): string {
  const line = lastLine(process)
  return line ? `: ${line}` : ""
}

function section(name: string, lines: string[]): string[] {
  return lines.length ? [`---- ${name}`, ...lines] : []
}
