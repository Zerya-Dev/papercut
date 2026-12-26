// The test player that belongs to the fake server.
import { flushCompileCache } from "node:module"
import { connect, type Socket } from "node:net"
import { createInterface } from "node:readline"
import type { Event, LostSight, PlayerRequest, Pos, Received, Status, Welcome } from "../protocol.ts"
import type { FromPlayer, ToPlayer } from "./packets.ts"

interface Player {
  socket: Socket
  sent: number
  events: Event[]
  /** Seen since the last marker, so their tick is not known yet. */
  open: ({ kind: "block"; pos: [number, number, number]; state: string } | { kind: "message"; text: string; keys: string })[]
  marker: number
  gone: boolean
  /** What it was sent when it joined. */
  blocks: { pos: Pos; state: string }[]
  /** The first and the last x that it sees. */
  edges: [number, number]
  outOfSight?: LostSight
  welcome: Welcome
  wake: () => void
}

const players = new Map<string, Player>()
const stubborn = process.argv.includes("--stubborn")

function join(key: string, name: string, port: number, view?: number): Promise<unknown> {
  return new Promise((resolve) => {
    const socket = connect(port, "127.0.0.1").setNoDelay(true)
    const player: Player = { socket, sent: 0, events: [], open: [], marker: -1, gone: false, blocks: [], edges: view === undefined ? [-48, 63] : [-160, 175], welcome: welcomeOf(name), wake: () => {} }
    players.set(key, player)
    socket.write(`${JSON.stringify({ type: "login", name } satisfies FromPlayer)}\n`)
    socket.on("error", () => {})
    createInterface({ input: socket }).on("error", () => {}).on("line", (line) => {
      const packet = JSON.parse(line) as ToPlayer
      if (packet.type === "world") player.blocks = packet.blocks
      if (packet.type === "welcome") {
        if (packet.compression !== undefined) player.welcome.compression = packet.compression
        resolve({ sent: 0 })
      }
      if (packet.type === "block") player.open.push({ kind: "block", pos: packet.pos, state: packet.state })
      if (packet.type === "message") player.open.push({ kind: "message", text: packet.text, keys: `'${packet.text}'` })
      if (packet.type === "marker") {
        for (const event of player.open.splice(0)) {
          player.events.push({ tick: packet.tick, ...event })
          if (event.kind === "block" && player.edges.includes(event.pos[0])) player.outOfSight ??= { tick: packet.tick, pos: event.pos, left: false }
        }
        // A reset moves the player, who has to accept that. This is a packet the runner did not ask for.
        if (packet.tick === 0) send(player, { type: "accept" })
        player.marker = packet.tick
      }
      if (packet.type === "kick") {
        player.events.push({ tick: player.marker + 1, kind: "disconnect", reason: packet.reason })
        player.gone = true
      }
      player.wake()
    })
  })
}

function welcomeOf(name: string): Welcome {
  return { uuid: `id of ${name}`, knownPacks: [], registries: {}, dimension: "overworld", gameMode: "creative", pos: [0, 0, 0], yaw: 0, pitch: 0 }
}

function askStatus(port: number): Promise<Status> {
  return new Promise((resolve) => {
    const socket = connect(port, "127.0.0.1", () => socket.write(`${JSON.stringify({ type: "status" } satisfies FromPlayer)}\n`))
    createInterface({ input: socket }).once("line", (line) => {
      const packet = JSON.parse(line) as ToPlayer
      if (packet.type === "status") resolve({ minecraft: packet.minecraft, protocol: 1, pong: true })
      socket.end()
    })
  })
}

function send(player: Player, packet: FromPlayer): void {
  player.socket.write(`${JSON.stringify(packet)}\n`)
  player.sent++
}

async function observe(player: Player, tick: number): Promise<unknown> {
  while (player.marker !== tick && !player.gone) await new Promise<void>((resolve) => (player.wake = resolve))
  const { outOfSight } = player
  delete player.outOfSight
  return { events: player.events.splice(0), sent: player.sent, ...(outOfSight && { outOfSight }) }
}

async function answer(request: PlayerRequest): Promise<unknown> {
  const { method, params } = request
  if (method === "status") return askStatus(params.port)
  if (method === "join") return join(params.player, params.name ?? params.player, params.port, params.view)
  const player = players.get(params.player)
  if (!player) throw new Error(`${params.player} did not join`)
  if (method === "observe") return observe(player, params.tick)
  if (method === "leave") {
    player.socket.end()
    players.delete(params.player)
    return {}
  }
  if ((method as string) === "debug:blocks") return { blocks: player.blocks }
  if (method === "player:welcome") return player.welcome
  if (method === "player:received") return { chunks: 1, center: [0, 0], biomes: ["plains"], faults: [] } satisfies Received
  if (method === "player:send") {
    for (const packet of params.packets) player.socket.write(Buffer.concat([Buffer.from(packet, "base64"), Buffer.from("\n")]))
    player.sent += params.packets.length
    return { sent: player.sent }
  }
  if (request.method !== "act") throw new Error(`unknown method ${method}`)
  const { action } = request.params
  if (action.kind === "attack") throw new Error(`there is no ${action.entity}`)
  send(player, { type: "act", action })
  return { sent: player.sent }
}

createInterface({ input: process.stdin })
  .on("line", async (line) => {
    const request = JSON.parse(line) as PlayerRequest
    const response = await answer(request).then(
      (result) => ({ id: request.id, result }),
      (error: Error) => ({ id: request.id, error: { code: "internal", message: error.message } }),
    )
    process.stdout.write(`${JSON.stringify(response)}\n`)
  })
  .on("close", () => {
    if (!stubborn) process.exit(0)
  })
if (stubborn) setInterval(() => {}, 1000)
flushCompileCache()
