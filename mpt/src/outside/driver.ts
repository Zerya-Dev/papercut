import type { DriverErrorCode, Place, Pos, StepResult } from "../protocol.ts"
import type { Console } from "./console.ts"
import { TimeoutError } from "./console.ts"
import type { Commands } from "./describe.ts"
import { type Proxy, SIGNAL } from "./proxy.ts"

const FAST = 1000
const NORMAL = 20
/** Vanilla changes at most this many blocks with one command. */
const CUBE = 32
/** Old scheduled ticks must be over before the same place gets new blocks. */
export const DRAIN_TICKS = 200
const PACKET_TIMEOUT = 10_000

export const GAME_RULES = {
  advance_time: false,
  advance_weather: false,
  spawn_mobs: false,
  show_advancement_messages: false,
  block_drops: false,
  random_tick_speed: 0,
  respawn_radius: 0,
}

export class Refused extends Error {
  readonly code: DriverErrorCode

  constructor(code: DriverErrorCode, message: string) {
    super(message)
    this.code = code
  }
}

/** What both ways to drive a server from here can do. */
export interface Driver {
  start(restarted: boolean): Promise<void>
  reset(seed: string): Promise<object>
  scene(blocks: { pos: Pos; state: string }[]): Promise<object>
  spawn(type: string, pos: Place, data?: string): Promise<object>
  give(player: string, slot: string, item: string, count: number): Promise<object>
  connect(): Promise<object>
  step(ticks: number, received: Record<string, number>): Promise<StepResult>
  stop(): Promise<void>
}

/** Does what a driver does with nothing but console commands. It is slower and knows less, see mpt/engines/README.md. */
export class CommandDriver implements Driver {
  readonly #console: Console
  readonly #proxy: Proxy
  readonly #commands: Commands
  readonly #operators = new Set<string>()
  #rate = NORMAL
  #signalled = false
  #tick = 0
  #gameTime = 0
  #resets = 0
  readonly #calibrating: boolean

  constructor(console: Console, proxy: Proxy, commands: Commands, calibrating = false) {
    this.#calibrating = calibrating
    this.#console = console
    this.#proxy = proxy
    this.#commands = commands
  }

  /** Stops the time and proves that `tick step` moves it by exactly as much as asked. A restarted world stays as it is. */
  async start(restarted: boolean): Promise<void> {
    await this.#console.ask("tick freeze", /frozen/i)
    if (restarted) {
      this.#gameTime = await this.#readGameTime()
      return
    }
    for (const [rule, value] of Object.entries(GAME_RULES)) this.#console.run(`gamerule ${rule} ${value}`)
    this.#console.run("setworldspawn 0 66 0")
    await this.#consoleTick()
    await this.#consoleTick()
    this.#gameTime = await this.#readGameTime()
    for (const ticks of [1, 3]) await this.#advance(ticks)
  }

  async reset(seed: string): Promise<object> {
    this.#resets++
    for (const player of this.#proxy.players) {
      player.held = true
      await player.releaseAll()
      if (!this.#operators.has(player.name)) this.#console.run(`op ${player.name}`)
      this.#operators.add(player.name)
    }
    await this.#serverTick()
    this.#runAll(emptySpace(this.#commands))
    await this.#advance(DRAIN_TICKS)
    this.#runAll(emptySpace(this.#commands))
    this.#console.run("time set noon")
    this.#console.run("weather clear")
    this.#console.run("difficulty easy")
    this.#console.run(`random reset * ${seed}`)
    for (const { name } of this.#proxy.players) this.#runAll(resetPlayer(name))
    await this.#consoleTick()
    this.#tick = 0
    await this.#serverTick(this.#tick)
    return {}
  }

  async scene(blocks: { pos: Pos; state: string }[]): Promise<object> {
    this.#console.forget()
    for (const { pos, state } of blocks) {
      this.#console.run(this.#placing(pos, state))
    }
    await this.#accepted()
    return {}
  }

  async spawn(type: string, pos: Place, data = "{}"): Promise<object> {
    this.#console.forget()
    this.#console.run(`summon ${type} ${pos.join(" ")} ${data}`)
    await this.#accepted()
    return {}
  }

  async give(player: string, slot: string, item: string, count: number): Promise<object> {
    this.#console.forget()
    this.#console.run(`item replace entity ${player} ${slot} with ${item} ${count}`)
    await this.#accepted()
    return {}
  }

  /** A frozen server still lets players in. */
  async connect(): Promise<object> {
    await this.#setRate(NORMAL)
    await this.#consoleTick()
    return {}
  }

  async #accepted(): Promise<void> {
    await this.#consoleTick()
    const refusal = readRefusal(this.#console.lines)
    if (refusal) throw new Refused("invalid", refusal)
  }

  async stop(): Promise<void> {
    this.#console.run("stop")
  }

  async step(ticks: number, received: Record<string, number>): Promise<StepResult> {
    await this.#setRate(this.#proxy.someoneIsLoggingIn ? NORMAL : FAST)
    await this.#take(received)
    for (let index = 0; index < ticks; index++) {
      await this.#advance(1)
      this.#tick++
      await this.#serverTick(this.#tick)
    }
    return { tick: this.#tick }
  }

  async #take(received: Record<string, number>): Promise<void> {
    let anything = false
    for (const player of this.#proxy.players) {
      const count = received[player.name]
      if (count === undefined) continue
      player.held = true
      // Players tick while the game is frozen, sometimes between two of their packets. Every second run forces that case.
      while (this.#calibrating && this.#resets % 2 === 0 && player.nextHeld < count) {
        await this.#inTime(player.release(player.nextHeld), `packet from ${player.name}`)
        await this.#serverTick()
      }
      anything = (await this.#inTime(player.release(count), `${count} packets from ${player.name}`)) || anything
    }
    if (anything) await this.#serverTick()
  }

  /** Runs game ticks and waits until the game time has moved by just as much. */
  async #advance(ticks: number): Promise<void> {
    const goal = this.#gameTime + ticks
    await this.#console.ask(`tick step ${ticks}`, /step/i)
    const deadline = Date.now() + PACKET_TIMEOUT
    while ((this.#gameTime = await this.#readGameTime()) < goal) {
      if (Date.now() > deadline) throw new TimeoutError(`the game time stays at ${this.#gameTime} instead of ${goal}`)
    }
    if (this.#gameTime > goal) throw new Error(`asked for ${ticks} ticks, the game time went to ${this.#gameTime} instead of ${goal}`)
  }

  /**
   * Servers send changed blocks once in a tick. After the second signal, everything that was going on before the first
   * one is over, and everything that changed by then has been sent.
   */
  async #serverTick(marker?: number): Promise<void> {
    await this.#signal()
    await this.#signal(marker)
  }

  async #signal(marker?: number): Promise<void> {
    const players = this.#proxy.players.filter(({ held }) => held)
    if (!players.length) return this.#consoleTick()
    const seen = Promise.all(players.map((player) => player.signal(marker)))
    this.#signalled = !this.#signalled
    this.#console.run(this.#placing(SIGNAL, this.#signalled ? "structure_void" : "air"))
    await this.#inTime(seen, "sign of a changed block from the server")
  }

  /** Without players nobody sees a signal. Vanilla reads its console once in every tick. */
  async #consoleTick(): Promise<void> {
    await this.#readGameTime()
    await this.#readGameTime()
  }

  async #inTime<T>(work: Promise<T>, what: string): Promise<T> {
    const late = AbortSignal.timeout(PACKET_TIMEOUT)
    return Promise.race([work, new Promise<never>((_, reject) => {
      late.addEventListener("abort", () => reject(new TimeoutError(`no ${what} within ${PACKET_TIMEOUT / 1000} s`)))
    })])
  }

  #runAll(commands: string[]): void {
    for (const command of commands) this.#console.run(command)
  }

  #placing(pos: Pos, state: string): string {
    return this.#commands.place.replace("{pos}", pos.join(" ")).replace("{state}", state)
  }

  async #readGameTime(): Promise<number> {
    const [, time] = await this.#console.ask(this.#commands.gameTime, /time is (\d+)/i)
    return Number(time)
  }

  async #setRate(rate: number): Promise<void> {
    if (rate === this.#rate) return
    await this.#console.ask(`tick rate ${rate}`, /rate/i)
    this.#rate = rate
  }
}

/** What the console said about a command that it could not read. */
export function readRefusal(lines: string[]): string | undefined {
  const refused = lines.findIndex((line) => line.includes("<--[HERE]"))
  return refused < 0 ? undefined : lines.slice(Math.max(0, refused - 1), refused + 1).join(" ")
}

export function emptySpace({ clear }: Commands): string[] {
  const commands = ["kill @e[type=!player]"]
  for (const x of [-CUBE, 0]) {
    for (const z of [-CUBE, 0]) {
      const [from, to] = [[x, 50, z], [x + CUBE - 1, 50 + CUBE - 1, z + CUBE - 1]]
      commands.push(clear.replace("{from}", from.join(" ")).replace("{to}", to.join(" ")))
    }
  }
  return commands
}

export const resetPlayer = (name: string): string[] => [
  `gamemode creative ${name}`,
  `clear ${name}`,
  `effect clear ${name}`,
  `experience set ${name} 0 levels`,
  `experience set ${name} 0 points`,
  `tp ${name} 0.5 66 0.5 0 0`,
]
