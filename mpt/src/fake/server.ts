// A stand-in for a Minecraft server that follows docs/protocol.md, for testing the runner. Between it and the fake player
// the Minecraft protocol is replaced by JSON lines.
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs"
import { flushCompileCache } from "node:module"
import { createServer, type AddressInfo, type Socket } from "node:net"
import { join } from "node:path"
import { createInterface } from "node:readline"
import { setTimeout as sleep } from "node:timers/promises"
import type { DriverErrorCode, DriverRequest, Hello, Pos } from "../protocol.ts"
import type { FromPlayer, ToPlayer } from "./packets.ts"
import { type Behaviour, World } from "./world.ts"

interface Client {
  socket: Socket
  name: string
  received: (FromPlayer | undefined)[]
  handled: number
  /** After a reset, until the player has accepted its new position. */
  dropping: boolean
}

const [behaviour = "correct", version = "26.4.1"] = process.argv.slice(2) as [Behaviour?, string?, ...string[]]
// A stubborn server ignores its lost driver, so only the runner's supervision can stop it.
const stubborn = process.argv.includes("--stubborn")

const tickTime = Number(process.argv.find((argument) => argument.startsWith("--tick-time="))?.slice("--tick-time=".length) ?? 0)

const gate = process.argv.find((argument) => argument.startsWith("--gate="))?.slice("--gate=".length)
let resets = 0

const compression = process.env.MPT_COMPRESSION

const starts = process.argv.find((argument) => argument.startsWith("--starts="))?.slice("--starts=".length)
if (starts) appendFileSync(starts, ".")
const world = new World(behaviour, starts ? statSync(starts).size : 0)
const saved = join(process.env.MPT_WORLD ?? ".", "blocks.json")
if (process.env.MPT_RESTARTED) world.scene(JSON.parse(readFileSync(saved, "utf8")))
const waiting: Client[] = []
const clients = new Map<string, Client>()
let tick = 0

class Refused extends Error {
  readonly code: DriverErrorCode

  constructor(code: DriverErrorCode, message: string) {
    super(message)
    this.code = code
  }
}

const send = (client: Client, packet: ToPlayer) => client.socket.write(`${JSON.stringify(packet)}\n`)

const game = createServer({ noDelay: true }, (socket) => {
  const client: Client = { socket, name: "", received: [], handled: 0, dropping: false }
  socket.on("error", () => {})
  createInterface({ input: socket }).on("error", () => {}).on("line", (line) => {
    const packet = parse(line)
    if (!packet && !client.name) socket.destroy()
    else if (packet?.type === "status") send(client, { type: "status", minecraft: version })
    else if (packet?.type === "login") {
      client.name = packet.name
      waiting.push(client)
    } else if (client.dropping) {
      client.handled++
      client.dropping = packet?.type !== "accept"
    } else {
      if (behaviour === "crash-between" && packet?.type === "act") crash()
      client.received.push(packet)
    }
  })
  socket.on("close", () => {
    if (clients.get(client.name) === client) clients.delete(client.name)
  })
})

function parse(line: string): FromPlayer | undefined {
  try {
    return JSON.parse(line) as FromPlayer
  } catch {
    return undefined
  }
}

function kick(client: Client, reason: string): void {
  send(client, { type: "kick", reason })
  client.socket.end()
  if (clients.get(client.name) === client) clients.delete(client.name)
}

const driver = createServer({ noDelay: true }, (socket) => {
  socket.on("error", () => {})
  socket.on("close", () => {
    if (!stubborn) process.exit(0)
  })
  let queue = Promise.resolve()
  createInterface({ input: socket }).on("line", (line) => {
    const request = JSON.parse(line) as DriverRequest
    if (process.env.MPT_READY) appendFileSync(`${process.env.MPT_READY}.rec`, `${request.method}\n`)
    queue = queue.then(async () => {
      try {
        socket.write(`${JSON.stringify({ id: request.id, result: await answer(request) })}\n`)
      } catch (error) {
        const code = error instanceof Refused ? error.code : "internal"
        socket.write(`${JSON.stringify({ id: request.id, error: { code, message: (error as Error).message } })}\n`)
      }
    })
  })
})

async function answer(request: DriverRequest): Promise<unknown> {
  const { method, params } = request as Exclude<DriverRequest, { method: `${string}:${string}` }>
  switch (method) {
    case "hello":
      return {
        protocol: 1,
        engine: `fake-${behaviour}`,
        engineVersion: "1",
        minecraft: version,
        capabilities: behaviour === "unsupported" ? [] : ["exact-step", ...(behaviour === "own-format" ? [] : ["saves-world"])],
        extensions: [],
      } satisfies Hello
    case "reset":
      while (gate && resets > 0 && !existsSync(gate)) await sleep(10)
      resets++
      tick = 0
      world.reset()
      for (const client of clients.values()) {
        client.handled += client.received.splice(0).length
        client.dropping = true
      }
      endTick()
      return {}
    case "scene":
      try {
        world.scene(params.blocks)
      } catch (error) {
        throw new Refused("invalid", (error as Error).message)
      }
      return {}
    case "step":
      await receive(params.received)
      const ticks = behaviour === "short" && params.ticks > 1 ? params.ticks - 1 : params.ticks
      for (let count = 0; count < ticks; count++) {
        if (tickTime) await sleep(tickTime)
        runTick()
      }
      return { tick }
    case "connect":
      welcomeAll(world.blocks)
      return {}
    case "stop":
      mkdirSync(join(saved, ".."), { recursive: true })
      writeFileSync(saved, JSON.stringify(world.blocks))
      setTimeout(() => process.exit(0), 10)
      return {}
    default:
      throw new Refused("unsupported", `no method ${method}`)
  }
}

function crash(): never {
  console.error("fake server: segmentation fault")
  process.exit(3)
}

async function receive(counts: Record<string, number>): Promise<void> {
  const deadline = Date.now() + 10_000
  for (const [name, count] of Object.entries(counts)) {
    const client = clients.get(name)
    if (!client) continue
    while (client.handled + client.received.length < count && clients.get(name) === client) {
      if (Date.now() > deadline) throw new Refused("timeout", `${name} sent fewer than ${count} packets`)
      await new Promise((resolve) => setTimeout(resolve, 1))
    }
    for (const packet of client.received.splice(0, count - client.handled)) {
      client.handled++
      if (!packet) {
        kick(client, "that is not a packet")
        break
      }
      if (packet.type !== "act") continue
      if (behaviour === "crash") crash()
      if (behaviour === "hang") await new Promise(() => {})
      if (behaviour === "kick") {
        kick(client, "flying is not allowed")
        return
      }
      if (packet.action.kind === "command" && behaviour === "commandless" && packet.action.text.startsWith("give")) {
        send(client, { type: "message", text: "Fake-commandless has no components yet" })
      } else if (packet.action.kind === "command" && behaviour === "commandless") {
        send(client, { type: "message", text: "Unknown or incomplete command. See below for error" })
        send(client, { type: "message", text: `${packet.action.text}<--[HERE]` })
      } else if (packet.action.kind === "command") {
        send(client, { type: "message", text: `${behaviour === "wrong" ? "unknown command" : "did"} ${packet.action.text}` })
      }
      world.act(name, packet.action)
    }
  }
}

function welcomeAll(blocks?: { pos: Pos; state: string }[]): void {
  for (const client of waiting.splice(0)) {
    const other = clients.get(client.name)
    if (other) kick(other, "somebody else has your name")
    clients.set(client.name, client)
    if (blocks) send(client, { type: "world", blocks })
    send(client, { type: "welcome", ...(compression && { compression: Number(compression) }) })
  }
}

function runTick(): void {
  tick++
  welcomeAll()
  world.tick(tick)
  endTick()
}

let held: ToPlayer[] = []

function endTick(): void {
  const changes = world.takeChanges().map(({ pos, state }): ToPlayer => ({ type: "block", pos, state }))
  const late = behaviour === "late" && tick > 1
  const packets = behaviour === "nothing" ? [] : late ? held : [...held, ...changes]
  held = late ? changes : []
  for (const client of clients.values()) {
    for (const packet of packets) send(client, packet)
    if (behaviour === "misnumbered") send(client, { type: "marker", tick: tick - 1 })
    send(client, { type: "marker", tick })
  }
}

const port = (server: typeof game) => (server.address() as AddressInfo).port

game.listen(0, "127.0.0.1", () =>
  driver.listen(0, "127.0.0.1", () => {
    const file = process.env.MPT_READY
    if (!file || behaviour === "slow-start") return
    const tests = process.argv.find((argument) => argument.startsWith("--tests="))?.slice("--tests=".length)
    writeFileSync(`${file}.partial`, JSON.stringify({ game: port(game), driver: port(driver), tests }))
    renameSync(`${file}.partial`, file)
    flushCompileCache()
  }),
)
