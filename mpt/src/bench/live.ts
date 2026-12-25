import { setTimeout as sleep } from "node:timers/promises"
import type { Acted, Action, BlockState, Pos, Watched } from "../protocol.ts"
import { add, formatPos, normalizeState, parsePlace, parsePos } from "../blocks.ts"
import { Failure } from "../failure.ts"
import type { Rpc } from "../rpc.ts"
import { ORIGIN } from "../run.ts"
import { BEAT_LEVER, BEATS, type Bench, type BenchPlayer, INSTRUMENTS, PROBE_LEVER, startBeat, TICKS_PER_BEAT } from "./bench.ts"
import type { Host } from "./host.ts"
import { middle, percentile } from "./stats.ts"
import { othersCpuMs, usageOf } from "./usage.ts"

export interface Duration {
  warmUpSeconds: number
  seconds: number
}

/** What one round of a scene cost on one server. */
export interface Sample {
  ticksPerSecond: number
  /** How much later than after 100 ms a beat came, for the 95th of 100. */
  lateMs: number
  cpuMsPerTick: number
  memoryMb: number
  /** From a click until the player saw the block change, the middle and the 95th of 100. */
  clickMs: number
  slowClickMs: number
  /** Block changes that the first player saw. The same scene must give the same number on every server. */
  changesPerTick: number
  clicks: number
  unanswered: number
  /** How many processor cores other programs used meanwhile. */
  othersCores: number
}

type Change = Watched["watched"][number]

interface Click {
  player: string
  at: number
  places: string[]
}

const TICK_MS = 50
const BEAT_MS = TICKS_PER_BEAT * TICK_MS
const SEEN_WITHIN_MS = 20_000
/** Clicks hit every part of a tick equally: the next one is always this share of a tick further. */
const GOLDEN = 0.618034
const PROBE_EVERY_MS = 200
const LAST_ANSWERS_MS = 500

const world = (pos: string): Pos => add(parsePos(pos), ORIGIN)

/** Everything one server goes through in one scene, while its own clock runs. */
export class Live {
  readonly #host: Host
  readonly #players: Rpc
  readonly #bench: Bench
  readonly #duration: Duration
  readonly #scene = new Map<string, { pos: Pos; state: string }>()
  readonly #changes = new Map<string, Change[]>()
  readonly #clicks: Click[] = []
  #counted = 0
  #ready = false
  #next = 0
  #measuring = false
  #sample: Sample | undefined

  constructor(host: Host, players: Rpc, bench: Bench, duration: Duration) {
    this.#host = host
    this.#players = players
    this.#bench = bench
    this.#duration = duration
  }

  async measure(): Promise<Sample> {
    const names = this.#bench.players
    for (const player of names) {
      this.#changes.set(player, [])
      await this.#players.request("watch", { player, blocks: [] })
    }
    await this.#host.empty(names, (player) => this.#players.request("observe", { player, tick: 0 }))
    for (const [index, player] of names.entries()) {
      const watched = index === 0 ? [BEAT_LEVER, PROBE_LEVER, ...BEATS] : [BEAT_LEVER]
      await this.#players.request("watch", { player, blocks: watched.map(world) })
    }
    this.#place(INSTRUMENTS)
    const players = names.map((name) => this.#player(name))
    await this.#bench.body({
      scene: { place: async (blocks) => this.#place(blocks) },
      step: (ticks = 1) => this.#step(ticks),
      size: this.#bench.size as never,
      players,
      measure: (round) => this.#measure(players[0]!, round),
    })
    if (!this.#sample) throw new Failure("error", `the bench "${this.#bench.name}" measured nothing`)
    return this.#sample
  }

  #place(blocks: Record<string, string>): void {
    if (this.#ready) throw new Failure("error", "place the whole scene before the first action")
    for (const [pos, state] of Object.entries(blocks)) this.#scene.set(pos, { pos: world(pos), state: normalizeState(state) })
  }

  async #setUp(): Promise<void> {
    if (this.#ready) return
    this.#ready = true
    await this.#host.place([...this.#scene.values()])
    const lever = formatPos(world(PROBE_LEVER))
    const seen = () => this.#bench.players.every((_, index) => this.#lastState(index, index ? formatPos(world(BEAT_LEVER)) : lever))
    for (const deadline = Date.now() + SEEN_WITHIN_MS; !seen(); await sleep(TICK_MS)) {
      if (Date.now() > deadline) throw new Failure("setup-failed", "the players did not see the scene")
      await this.#look()
    }
    this.#next = performance.now()
  }

  #lastState(player: number, pos: string): BlockState | undefined {
    return this.#changes.get(this.#bench.players[player]!)!.findLast((change) => formatPos(change.pos) === pos)?.state
  }

  /** By the clock, without adding up the time that the actions between two steps took. */
  async #step(ticks: number): Promise<void> {
    await this.#setUp()
    if (!this.#measuring) await this.#settle()
    this.#next = Math.max(this.#next + ticks * TICK_MS, performance.now() - 10 * TICK_MS)
    await sleep(Math.max(0, this.#next - performance.now()))
  }

  /** While the scene starts, a busy machine must not let two clicks arrive in the same tick. */
  async #settle(): Promise<void> {
    const waiting = () => this.#clicks.some((click) => this.#answer(click) === undefined)
    for (const deadline = Date.now() + SEEN_WITHIN_MS; waiting(); await sleep(TICK_MS / 5)) {
      if (Date.now() > deadline) throw new Failure("setup-failed", "a click that starts the scene had no effect")
      await this.#look()
    }
    this.#next = Math.max(this.#next, performance.now())
  }

  #player(name: string): BenchPlayer {
    const act = async (action: Action, places: string[] = []): Promise<void> => {
      await this.#setUp()
      const { at } = await this.#players.request<Required<Acted>>("act", { player: name, action })
      if (places.length) this.#clicks.push({ player: name, at, places })
    }
    const move: BenchPlayer["moveTo"] = (place, look) => act({ kind: "move", to: add(parsePlace(place), ORIGIN), ...look })
    return {
      name,
      use: (text, { face = "up" } = {}) => {
        const pos = world(text)
        const side = { up: [0, 1, 0], down: [0, -1, 0], north: [0, 0, -1], south: [0, 0, 1], west: [-1, 0, 0], east: [1, 0, 0] }[face] as Pos
        return act({ kind: "use", pos, face }, [formatPos(pos), formatPos(add(pos, side))])
      },
      break: (text) => act({ kind: "break", pos: world(text) }, [formatPos(world(text))]),
      hold: (item, count = 1) => act({ kind: "hold", item: item.replace(/^minecraft:/, ""), count }),
      command: () => Promise.reject(new Failure("error", "a bench cannot use commands: not every server supports them")),
      moveTo: move,
      tryMoveTo: move,
      block: () => notHere("block"),
      messages: () => notHere("messages"),
    }
  }

  async #measure(player: BenchPlayer, round: () => Promise<void>): Promise<void> {
    if (this.#sample) throw new Failure("error", `the bench "${this.#bench.name}" measures twice`)
    await startBeat(player, (ticks) => this.#step(ticks))
    this.#measuring = true
    const probing = this.#probe(player)
    try {
      await this.#rounds(round, this.#duration.warmUpSeconds)
      await this.#look()
      this.#counted = 0
      const [before, others, from] = [usageOf(this.#host.pid), othersCpuMs(), performance.now()]
      const firstClick = this.#clicks.length
      await this.#rounds(round, this.#duration.seconds)
      await this.#look()
      const [after, seconds] = [usageOf(this.#host.pid), (performance.now() - from) / 1000]
      const othersCores = Math.max(0, (othersCpuMs() - others) / 1000 / seconds)
      const changes = this.#counted
      const clicks = this.#clicks.slice(firstClick)
      this.#measuring = false
      await sleep(LAST_ANSWERS_MS)
      await this.#look()
      const beats = this.#beats(seconds)
      const answers = clicks.map((click) => this.#answer(click))
      const answered = answers.filter((ms) => ms !== undefined)
      if (!answered.length) throw new Failure("error", "no click was answered")
      this.#sample = {
        ...beats,
        cpuMsPerTick: (after.cpuMs - before.cpuMs) / seconds / beats.ticksPerSecond,
        memoryMb: after.memoryMb,
        clickMs: middle(answered),
        slowClickMs: percentile(answered, 0.95),
        changesPerTick: changes / seconds / beats.ticksPerSecond,
        clicks: clicks.length,
        unanswered: answers.length - answered.length,
        othersCores,
      }
    } finally {
      this.#measuring = false
      await probing
    }
  }

  async #rounds(round: () => Promise<void>, seconds: number): Promise<void> {
    for (const end = performance.now() + seconds * 1000; performance.now() < end; ) await round()
  }

  async #probe(player: BenchPlayer): Promise<void> {
    for (let count = 1; this.#measuring; count++) {
      await sleep(PROBE_EVERY_MS + ((count * GOLDEN) % 1) * TICK_MS)
      // A server that is gone ends the measuring itself.
      if (this.#measuring) await player.use(PROBE_LEVER).catch(() => {})
    }
  }

  async #look(): Promise<void> {
    await Promise.all(
      this.#bench.players.map(async (player, index) => {
        const { changes, watched } = await this.#players.request<Watched>("watched", { player })
        this.#changes.get(player)!.push(...watched)
        if (index === 0) this.#counted += changes
      }),
    )
  }

  /** The beat has a fixed number of ticks between two changes, so their times tell how the ticks came. */
  #beats(seconds: number): Pick<Sample, "ticksPerSecond" | "lateMs"> {
    const places = new Set(BEATS.map((pos) => formatPos(world(pos))))
    const times = this.#changes.get(this.#bench.players[0]!)!.filter(({ pos }) => places.has(formatPos(pos))).map(({ at }) => at / 1000)
    const last = times.at(-1) ?? 0
    const measured = times.filter((at) => at >= last - LAST_ANSWERS_MS - seconds * 1000)
    // The scene itself also changes these blocks once.
    if (measured.length < 3 || measured.at(-1)! - measured[0]! < seconds * 500) throw new Failure("error", "the clock in the scene does not run, so ticks cannot be counted")
    const gaps = measured.slice(1).map((at, index) => at - measured[index]!)
    const total = measured.at(-1)! - measured[0]!
    return {
      ticksPerSecond: (gaps.length * TICKS_PER_BEAT * 1000) / total,
      lateMs: Math.max(0, percentile(gaps, 0.95) - BEAT_MS),
    }
  }

  /** When the player saw a new state where they clicked. Servers may repeat the old one first. */
  #answer({ player, at, places }: Click): number | undefined {
    const known = new Map<string, BlockState>()
    for (const change of this.#changes.get(player)!) {
      const pos = formatPos(change.pos)
      if (!places.includes(pos)) continue
      const before = known.get(pos) ?? (this.#scene.get(pos) ? undefined : "air")
      known.set(pos, change.state)
      if (change.at >= at && before !== undefined && change.state !== before) return (change.at - at) / 1000
    }
    return undefined
  }
}

function notHere(name: string): never {
  throw new Failure("error", `${name}() is not known while a server is measured`)
}

