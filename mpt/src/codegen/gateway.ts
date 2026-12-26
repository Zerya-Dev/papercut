import type { Face, Pos } from "../protocol.ts"
import type { Engine } from "../engines.ts"
import { Failure } from "../failure.ts"
import { Supervised } from "../process.ts"
import { Rpc } from "../rpc.ts"

type Hand = "main_hand" | "off_hand"

export type Heard =
  | { kind: "joined" | "left" }
  | { kind: "use"; hand: Hand; pos: Pos; face: Face; at: Pos }
  | { kind: "use-item"; hand: Hand }
  | { kind: "dig"; action: string; pos: Pos }
  | { kind: "move"; to?: Pos; yaw?: number; pitch?: number }
  | { kind: "sneak"; on: boolean }
  /** The selected place of the hotbar, chosen by the player or by the server. */
  | { kind: "slot"; slot: number }
  /** `plain` is false when the item has more than its name, such as an enchantment. */
  | { kind: "item"; slot: number; item: string; count: number; plain: boolean }
  /** The server does not get a text that starts with `!`. */
  | { kind: "chat"; text: string }
  | { kind: "command"; text: string }
  /** The name of a packet that no action of a test can do. */
  | { kind: "other"; text: string }
  /** `short` leaves out the properties that have their default value. */
  | { kind: "block"; tick: number; pos: Pos; state: string; short: string }

export interface Taken {
  /** How many packets of each player the server gets before its next tick. */
  sent: Record<string, number>
  /** `sent` counts the packets of the player before the one that this is about. */
  events: (Heard & { player: string; sent?: number })[]
}

/** The process between people and the server. It speaks their protocol, so this side does not have to. */
export class Gateway {
  readonly #process: Supervised
  readonly #rpc: Rpc

  constructor(engine: Engine) {
    if (!engine.gateway) throw new Failure("error", `${engine.name} has no gateway for real clients ("gateway" in its engine file)`)
    this.#process = new Supervised({ command: engine.gateway, cwd: engine.cwd })
    this.#rpc = new Rpc("the gateway", this.#process.stdout, this.#process.stdin)
    void this.#process.exited.then((code) => {
      const last = this.#process.log.findLast((line) => line.trim() !== "")
      this.#rpc.fail(new Failure("error", `the gateway exited with ${code}${last ? `: ${last.trim()}` : ""}`))
    })
  }

  /** What it had to say since the last call, such as a packet that it could not read. */
  news(): string[] {
    return this.#process.log.splice(0).filter((line) => line.startsWith("gateway: "))
  }

  async open(server: number, host: string, port: number): Promise<number> {
    return (await this.#rpc.request<{ port: number }>("open", { server, host, port })).port
  }

  /** Everything up to the end of this tick, and what the players did for the next one. */
  take(tick: number): Promise<Taken> {
    return this.#rpc.request("take", { tick })
  }

  async say(player: string, text: string): Promise<void> {
    await this.#rpc.request("say", { player, text })
  }

  /** Who has left stays on the server until this, because it may not have handled everything yet. */
  async release(player: string): Promise<void> {
    await this.#rpc.request("release", { player })
  }

  async kick(player: string, text: string): Promise<void> {
    await this.#rpc.request("kick", { player, text })
  }

  close(): Promise<void> {
    return this.#process.stop()
  }
}
