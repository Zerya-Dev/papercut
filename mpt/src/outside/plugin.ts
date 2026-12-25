import { createServer, type Socket } from "node:net"
import { createInterface } from "node:readline"
import type { Place, Pos, StepResult } from "../protocol.ts"
import type { Console } from "./console.ts"
import type { Commands } from "./describe.ts"
import { DRAIN_TICKS, type Driver, GAME_RULES, readRefusal, Refused, resetPlayer } from "./driver.ts"
import type { PlayerConnection, Proxy } from "./proxy.ts"

/** What `mpt/pumpkin/src/lib.rs` understands. */
type Request =
  | { do: "run"; commands: string[]; player?: string }
  | { do: "tick"; ticks: number; packets: number; first?: number; frozen: boolean }
  | { do: "open" }

/** The plugin connects to this port. It answers one request after the other. */
export class PluginChannel {
  readonly #server = createServer({ noDelay: true }, (socket) => this.#connected(socket))
  readonly #waiting: { resolve: () => void; reject: (error: Error) => void }[] = []
  #socket: Promise<Socket>
  #connected!: (socket: Socket) => void

  constructor() {
    this.#socket = new Promise((resolve) => {
      this.#connected = (socket) => {
        socket.on("error", () => {})
        createInterface({ input: socket }).on("line", (line) => {
          const { error } = JSON.parse(line) as { error?: string }
          const { resolve, reject } = this.#waiting.shift()!
          if (error) reject(new Error(error))
          else resolve()
        })
        resolve(socket)
      }
    })
  }

  listen(): Promise<number> {
    return new Promise((resolve) => {
      this.#server.listen(0, "127.0.0.1", () => resolve((this.#server.address() as { port: number }).port))
    })
  }

  async ask(request: Request): Promise<void> {
    const socket = await this.#socket
    return new Promise((resolve, reject) => {
      this.#waiting.push({ resolve, reject })
      socket.write(`${JSON.stringify(request)}\n`)
    })
  }
}

/** Drives a server through a plugin that holds the server's tick until MPT asks for one. */
export class PluginDriver implements Driver {
  readonly #plugin: PluginChannel
  readonly #console: Console
  readonly #proxy: Proxy
  readonly #commands: Commands
  readonly #operators = new Set<string>()
  /** Commands that empty the slots that a test filled. */
  readonly #taken = new Set<string>()
  #tick = 0

  constructor(plugin: PluginChannel, console: Console, proxy: Proxy, commands: Commands) {
    this.#plugin = plugin
    this.#console = console
    this.#proxy = proxy
    this.#commands = commands
  }

  async start(restarted: boolean): Promise<void> {
    if (restarted) return
    await this.#run([...Object.entries(GAME_RULES).map(([rule, value]) => `gamerule ${rule} ${value}`), "setworldspawn 0 66 0"])
    await this.#advance(1)
  }

  async reset(seed: string): Promise<object> {
    let packets = 0
    for (const player of this.#proxy.players) {
      player.held = true
      packets += player.pass(player.sent).packets
      if (!this.#operators.has(player.name)) await this.#run([`op ${player.name}`])
      this.#operators.add(player.name)
    }
    await this.#advance(1, { packets })
    const { changes } = this.#proxy
    await this.#run(empty(changes.sections, "air"))
    await this.#advance(DRAIN_TICKS)
    // A player may still see a block that the server has taken away silently. It is only sent when it changes again.
    // Whole sections would flood the players with changes.
    await this.#run(empty(changes.boxes, "glass"))
    await this.#advance(1)
    await this.#run([
      ...empty(changes.sections, "air"), "time set noon", "weather clear", "difficulty easy", `random reset * ${seed}`,
      ...this.#proxy.players.flatMap(({ name }) => resetPlayer(name)),
      // Pumpkin also shows a given item in a slot where it is not. `clear` finds nothing there, this shows it empty again.
      ...this.#taken,
    ])
    this.#taken.clear()
    // What the commands changed reaches the players in the next tick.
    await this.#advance(1)
    await this.#advance(1, { first: 0, frozen: true })
    changes.clear()
    this.#tick = 0
    return {}
  }

  async scene(blocks: { pos: Pos; state: string }[]): Promise<object> {
    return this.#checked(blocks.map(({ pos, state }) => this.#commands.place.replace("{pos}", pos.join(" ")).replace("{state}", state)))
  }

  async spawn(type: string, pos: Place, data = "{}"): Promise<object> {
    return this.#checked([`summon ${type} ${pos.join(" ")} ${data}`])
  }

  async give(player: string, slot: string, item: string, count: number): Promise<object> {
    this.#taken.add(`item replace entity ${player} ${slot} with air`)
    return this.#checked([`item replace entity ${player} ${slot} with ${item} ${count}`])
  }

  /** Players get their first chunks from their own tick, which a frozen game still has. */
  async connect(): Promise<object> {
    await this.#advance(1, { frozen: true })
    return {}
  }

  async step(ticks: number, received: Record<string, number>): Promise<StepResult> {
    const passed: { player: PlayerConnection; commands: string[]; packets: number }[] = []
    for (const player of this.#proxy.players) {
      const count = received[player.name]
      if (count === undefined) continue
      player.held = true
      await player.arrived(count)
      passed.push({ player, ...player.pass(count) })
    }
    for (const { player, commands } of passed) if (commands.length) await this.#run(commands, player.name)
    const packets = passed.reduce((sum, { packets }) => sum + packets, 0)
    await this.#advance(ticks, { packets, first: this.#tick + 1 })
    this.#tick += ticks
    return { tick: this.#tick }
  }

  /** From now on the server ticks by its own clock. It has to, to stop. */
  async stop(): Promise<void> {
    await this.#plugin.ask({ do: "open" })
    this.#console.run("stop")
  }

  async #checked(commands: string[]): Promise<object> {
    this.#console.forget()
    await this.#run(commands)
    // The console writes in order, so everything before this answer has been said.
    await this.#console.ask(this.#commands.gameTime, /time is (\d+)/i)
    const refusal = readRefusal(this.#console.lines)
    if (refusal) throw new Refused("invalid", refusal)
    return {}
  }

  #run(commands: string[], player?: string): Promise<void> {
    return this.#plugin.ask({ do: "run", commands, ...(player && { player }) })
  }

  #advance(ticks: number, { packets = 0, first, frozen = false }: { packets?: number; first?: number; frozen?: boolean } = {}): Promise<void> {
    return this.#plugin.ask({ do: "tick", ticks, packets, frozen, ...(first !== undefined && { first }) })
  }
}

function empty(boxes: { from: Pos; to: Pos }[], block: string): string[] {
  return ["kill @e[type=!player]", ...boxes.map(({ from, to }) => `fill ${from.join(" ")} ${to.join(" ")} ${block} strict`)]
}
