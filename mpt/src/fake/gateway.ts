// The gateway that belongs to the fake server. What a client sends as `deed` goes through like a packet of a real client.
import { connect, createServer, type AddressInfo, type Socket } from "node:net"
import { createInterface } from "node:readline"
import type { Heard, Taken } from "../codegen/gateway.ts"
import type { Action } from "../protocol.ts"
import type { FromPlayer, ToPlayer } from "./packets.ts"

/**
 * What a fake person sends: things done, words, and things that only a gateway notices. A `ping` is answered, and `cut` breaks the
 * connection between the gateway and the server.
 */
export type FromPerson = { type: "ping" } | { type: "cut" } | { type: "login"; name: string } | { type: "act"; action: Action } | { type: "chat"; text: string } | { type: "heard"; event: Heard }

interface Link {
  client: Socket
  upstream: Socket
  player: string
  sent: number
  tick: number
  open: { pos: [number, number, number]; state: string }[]
  hasLeft: boolean
}

const links = new Set<Link>()
let events: Taken["events"] = []
let wake = () => {}

const DEFAULTS = new Set(["powered=false", "lit=false", "facing=north", "face=wall", "delay=1", "locked=false"])

function withoutDefaults(state: string): string {
  const [name, list = ""] = state.replace("]", "").split("[")
  const properties = list.split(",").filter((pair) => pair && !DEFAULTS.has(pair))
  return properties.length ? `${name}[${properties.join(",")}]` : name!
}

function heardIn(action: Action): Heard[] {
  if (action.kind === "use") return [{ ...action, hand: "main_hand", at: action.at ?? [0.5, 1, 0.5] }]
  if (action.kind === "break") return [{ kind: "dig", action: "start_destroy_block", pos: action.pos }]
  if (action.kind === "hold") {
    return [{ kind: "item", slot: 0, item: action.item, count: action.count, plain: true }, { kind: "slot", slot: 0 }]
  }
  return action.kind === "move" || action.kind === "command" ? [action] : []
}

function serve(client: Socket, server: number): void {
  const link: Link = { client, upstream: connect(server, "127.0.0.1"), player: "", sent: 0, tick: -1, open: [], hasLeft: false }
  const add = (event: Heard, sent = link.sent) => events.push({ ...event, player: link.player, sent })
  const pass = (packet: FromPlayer) => link.upstream.write(`${JSON.stringify(packet)}\n`)
  links.add(link)
  for (const socket of [client, link.upstream]) socket.on("error", () => {})
  createInterface({ input: client }).on("error", () => {}).on("line", (line) => {
    const packet = JSON.parse(line) as FromPerson
    if (packet.type === "ping") return void client.write(`${JSON.stringify({ type: "pong" })}\n`)
    if (packet.type === "cut") return void link.upstream.destroy()
    if (packet.type === "heard") return void add(packet.event)
    if (packet.type === "chat") return void add({ kind: "chat", text: packet.text })
    if (packet.type === "login") link.player = packet.name
    else {
      const before = link.sent++
      for (const event of heardIn(packet.action)) add(event, before)
    }
    pass(packet)
  })
  createInterface({ input: link.upstream }).on("error", () => {}).on("line", (line) => {
    const packet = JSON.parse(line) as ToPlayer
    client.write(`${line}\n`)
    if (packet.type === "block") link.open.push(packet)
    if (packet.type !== "marker") return
    if (link.tick < 0) add({ kind: "joined" })
    for (const { pos, state } of link.open.splice(0)) add({ kind: "block", tick: packet.tick, pos, state, short: withoutDefaults(state) })
    link.tick = packet.tick
    wake()
  })
  link.upstream.on("close", () => {
    client.end()
    links.delete(link)
    wake()
  })
  client.on("close", () => {
    link.hasLeft = true
    if (link.tick >= 0) add({ kind: "left" })
    else link.upstream.end()
    wake()
  })
}

type Request =
  | { method: "open"; params: { server: number; host: string; port: number } }
  | { method: "take"; params: { tick: number } }
  | { method: "release"; params: { player: string } }
  | { method: "say" | "kick"; params: { player: string; text: string } }

async function answer({ method, params }: Request): Promise<unknown> {
  if (method === "open") {
    const listener = createServer((client) => serve(client, params.server))
    await new Promise<void>((resolve, reject) => listener.once("error", reject).listen(params.port, params.host, resolve))
    return { port: (listener.address() as AddressInfo).port }
  }
  if (method === "take") {
    while ([...links].some(({ tick }) => tick >= 0 && tick < params.tick)) await new Promise<void>((resolve) => (wake = resolve))
    const sent = Object.fromEntries([...links].filter(({ tick }) => tick >= 0).map(({ player, sent }) => [player, sent]))
    return { sent, events: events.splice(0) } satisfies Taken
  }
  if (method === "release") {
    for (const { player, hasLeft, upstream } of links) if (hasLeft && player === params.player) upstream.end()
    return {}
  }
  const { client, upstream } = [...links].find(({ player }) => player === params.player)!
  client.write(`${JSON.stringify({ type: method === "say" ? "message" : "kick", ...(method === "say" ? { text: params.text } : { reason: params.text }) })}\n`)
  if (method === "kick") upstream.end()
  return {}
}

createInterface({ input: process.stdin })
  .on("line", async (line) => {
    const { id, ...request } = JSON.parse(line) as Request & { id: number }
    const response = await answer(request as Request).then(
      (result) => ({ id, result }),
      (error: Error) => ({ id, error: { code: "internal", message: error.message } }),
    )
    process.stdout.write(`${JSON.stringify(response)}\n`)
  })
  .on("close", () => process.exit(0))
