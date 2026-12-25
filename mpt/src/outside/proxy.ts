import { connect, createServer, type Server, type Socket } from "node:net"
import type { Pos } from "../protocol.ts"
import { changedBlocks, Frames, type Frame, packet, packPosition, type PacketIds, readText, type State, text, unpackPosition } from "./packets.ts"

const RECEIVED = /mpt-received-(\d+)-end/

/** High above every scene. A server sends its change in the same way and at the same moment as all other blocks. */
export const SIGNAL: Pos = [-8, 200, -8]

/**
 * Stands between the test players and a server without a driver. It holds what players send until a step asks for it,
 * and turns a change of the signal block into the marker that a driver would have sent.
 */
export class Proxy {
  readonly #ids: PacketIds
  readonly #target: () => number
  readonly #server: Server
  readonly #connections = new Set<PlayerConnection>()
  readonly changes = new Changes()

  constructor(ids: PacketIds, target: () => number, awaitsAnswers = false) {
    this.#ids = ids
    this.#target = target
    this.#server = createServer((client) => {
      const connection: PlayerConnection = new PlayerConnection(this.#ids, client, this.#target(), awaitsAnswers, this.changes, () =>
        this.#connections.delete(connection),
      )
      this.#connections.add(connection)
    })
  }

  listen(): Promise<number> {
    return new Promise((resolve) => {
      this.#server.listen(0, "127.0.0.1", () => resolve((this.#server.address() as { port: number }).port))
    })
  }

  get players(): PlayerConnection[] {
    return [...this.#connections].filter(({ playing }) => playing)
  }

  get someoneIsLoggingIn(): boolean {
    return this.#connections.size > this.players.length
  }

  player(name: string): PlayerConnection | undefined {
    return this.players.find((player) => player.name === name)
  }
}

/** Where players saw changes: one box for every section of 16 blocks. */
export class Changes {
  readonly #boxes = new Map<string, { from: Pos; to: Pos }>()

  add(pos: Pos): void {
    const section = pos.map((value) => value >> 4).join(" ")
    const box = this.#boxes.get(section)
    if (!box) this.#boxes.set(section, { from: [...pos], to: [...pos] })
    else {
      pos.forEach((value, axis) => {
        box.from[axis] = Math.min(box.from[axis]!, value)
        box.to[axis] = Math.max(box.to[axis]!, value)
      })
    }
  }

  get boxes(): { from: Pos; to: Pos }[] {
    return [...this.#boxes.values()]
  }

  /** The whole sections around the boxes. */
  get sections(): { from: Pos; to: Pos }[] {
    return this.boxes.map(({ from }) => {
      const corner = from.map((value) => (value >> 4) * 16) as Pos
      return { from: corner, to: corner.map((value) => value + 15) as Pos }
    })
  }

  clear(): void {
    this.#boxes.clear()
  }
}

const SIGNAL_POSITION = packPosition(SIGNAL)

export class PlayerConnection {
  name = ""
  /** Its packets wait for a step from the moment the runner knows that it has joined. */
  held = false
  /** Why the connection cannot be used, for example because the server compresses it. */
  problem: string | undefined
  readonly #awaitsAnswers: boolean
  readonly #changes: Changes
  readonly #ids: PacketIds
  readonly #client: Socket
  readonly #server: Socket
  #sending: State = "login"
  #receiving: State = "login"
  #handshake = false
  #sent = 0
  #waiting: { order: number; frame: Frame }[] = []
  #receipts = 0
  #answers = 0
  #signal: { marker: number | undefined; seen: () => void } | undefined
  #changed = () => {}
  #closed = false

  constructor(ids: PacketIds, client: Socket, port: number, awaitsAnswers: boolean, changes: Changes, closed: () => void) {
    this.#ids = ids
    this.#awaitsAnswers = awaitsAnswers
    this.#changes = changes
    this.#client = client
    this.#server = connect(port, "127.0.0.1")
    const [fromClient, fromServer] = [new Frames(), new Frames()]
    for (const socket of [this.#client, this.#server]) {
      socket.setNoDelay(true)
      socket.on("error", () => socket.destroy())
      socket.on("close", () => {
        this.#closed = true
        this.#signal?.seen()
        this.#changed()
        closed()
      })
    }
    this.#client.on("data", (chunk: Buffer) => this.#guarded(() => fromClient.read(chunk).forEach((frame) => this.#fromClient(frame))))
    this.#server.on("data", (chunk: Buffer) => this.#guarded(() => fromServer.read(chunk).forEach((frame) => this.#fromServer(frame))))
    this.#client.on("end", () => this.#server.end())
    this.#server.on("end", () => this.#client.end())
  }

  get playing(): boolean {
    return !this.#closed && this.#sending === "play" && this.#receiving === "play"
  }

  /**
   * Lets the first `count` packets of this player through and waits until the server has read them. Later ones stay
   * here. Returns whether the server got anything new.
   */
  async release(count: number): Promise<boolean> {
    while (this.#sent < count && !this.#closed) await this.#change()
    const passing = this.#waiting.filter(({ order }) => order <= count)
    if (!passing.length || this.#closed) return false
    this.#waiting = this.#waiting.slice(passing.length)
    for (const { frame } of passing) {
      const answer = this.#answers + 1
      this.#server.write(frame.bytes)
      if (!this.#awaitsAnswers || !this.#is(frame, "serverbound", "chat_command")) continue
      while (this.#answers < answer && !this.#closed) await this.#change()
    }
    const receipt = this.#receipts + 1
    this.#command(`tellraw @s "mpt-received-${receipt}-end"`)
    while (this.#receipts < receipt && !this.#closed) await this.#change()
    return true
  }

  get sent(): number {
    return this.#sent
  }

  /** Waits until this player has sent `count` packets. */
  async arrived(count: number): Promise<void> {
    while (this.#sent < count && !this.#closed) await this.#change()
  }

  /** Passes the first `count` packets on, except commands, and does not wait. */
  pass(count: number): { commands: string[]; packets: number } {
    const passing = this.#waiting.filter(({ order }) => order <= count)
    this.#waiting = this.#waiting.slice(passing.length)
    const isCommand = ({ frame }: { frame: Frame }): boolean => this.#is(frame, "serverbound", "chat_command")
    const packets = passing.filter((held) => !isCommand(held))
    for (const { frame } of packets) this.#server.write(frame.bytes)
    return { commands: passing.filter(isCommand).map(({ frame }) => readText(frame.content)), packets: packets.length }
  }

  /** The number of the oldest packet that is still here. */
  get nextHeld(): number {
    return this.#waiting[0]?.order ?? Infinity
  }

  releaseAll(): Promise<boolean> {
    return this.release(this.#sent)
  }

  /** Waits until this player is told about the signal block, and puts the marker of a tick in its place. */
  signal(marker?: number): Promise<void> {
    return new Promise((seen) => {
      if (this.#closed) seen()
      else this.#signal = { marker, seen }
    })
  }

  #command(command: string): void {
    this.#server.write(packet(this.#ids.of("play", "serverbound", "chat_command"), text(command)))
  }

  #change(): Promise<void> {
    return new Promise((resolve) => (this.#changed = resolve))
  }

  #guarded(work: () => void): void {
    try {
      work()
    } catch (error) {
      this.problem ??= String(error)
      this.#client.destroy()
      this.#server.destroy()
    }
  }

  #is(frame: Frame, direction: "clientbound" | "serverbound", name: string): boolean {
    const state = direction === "clientbound" ? this.#receiving : this.#sending
    return frame.id === this.#ids.of(state, direction, name)
  }

  #fromClient(frame: Frame): void {
    if (!this.#handshake) this.#handshake = true
    else if (this.#sending === "login") {
      if (this.#is(frame, "serverbound", "hello")) {
        this.name = readText(frame.content)
      } else if (this.#is(frame, "serverbound", "login_acknowledged")) this.#sending = "configuration"
    } else if (this.#sending === "configuration") {
      if (this.#is(frame, "serverbound", "finish_configuration")) this.#sending = "play"
    } else {
      this.#sent++
      // A server that waits for this answer would end the connection while the runner thinks.
      const urgent = this.#is(frame, "serverbound", "keep_alive")
      if (this.#is(frame, "serverbound", "configuration_acknowledged")) this.#sending = "configuration"
      if (this.held && !urgent) this.#waiting.push({ order: this.#sent, frame })
      else this.#server.write(frame.bytes)
      this.#changed()
      return
    }
    this.#server.write(frame.bytes)
  }

  #fromServer(frame: Frame): void {
    if (this.#receiving === "login") {
      if (this.#is(frame, "clientbound", "setup_compression")) throw new Error("the server compresses packets, turn that off")
      if (this.#is(frame, "clientbound", "key")) throw new Error("the server encrypts connections, turn online mode off")
      if (this.#is(frame, "clientbound", "login_finished")) this.#receiving = "configuration"
    } else if (this.#receiving === "configuration") {
      if (this.#is(frame, "clientbound", "finish_configuration")) this.#receiving = "play"
    } else if (this.#is(frame, "clientbound", "start_configuration")) this.#receiving = "configuration"
    else if (this.#is(frame, "clientbound", "system_chat")) {
      if (RECEIVED.test(frame.content.toString("latin1"))) {
        this.#receipts++
        this.#changed()
        return
      }
      // Operators also hear about the commands of others.
      if (!frame.content.includes("chat.type.admin")) {
        this.#answers++
        this.#changed()
      }
    } else if (this.#is(frame, "clientbound", "block_update") && frame.content.readBigInt64BE() === SIGNAL_POSITION) {
      const signal = this.#signal
      this.#signal = undefined
      if (signal?.marker !== undefined) this.#client.write(this.#marker(signal.marker))
      signal?.seen()
      return
    }
    if (this.#receiving === "play") this.#noteChange(frame)
    this.#client.write(frame.bytes)
  }

  #noteChange(frame: Frame): void {
    if (this.#is(frame, "clientbound", "block_update")) this.#changes.add(unpackPosition(frame.content.readBigInt64BE()))
    else if (this.#is(frame, "clientbound", "section_blocks_update")) changedBlocks(frame.content).forEach((pos) => this.#changes.add(pos))
  }

  #marker(tick: number): Buffer {
    const number = Buffer.alloc(8)
    number.writeBigInt64BE(BigInt(tick))
    return packet(this.#ids.of("play", "clientbound", "custom_payload"), text("mpt:tick"), number)
  }
}
