import { readFileSync } from "node:fs"
import { type AddressInfo, connect, createServer, type Socket } from "node:net"
import { inflateSync } from "node:zlib"

/** Takes the login packet without its frame, and returns what the player gets for it. */
type Change = (login: Buffer) => Buffer[]
type Phase = "login" | "configuration" | "play"

const COMPRESSED = 2

const packets = JSON.parse(readFileSync(new URL("../../.mc/generated/reports/packets.json", import.meta.url), "utf8")) as
  Record<Phase, Record<"clientbound", Record<string, { protocol_id: number }>>>

const idOf = (phase: Phase, name: string): number => packets[phase].clientbound[`minecraft:${name}`]!.protocol_id

/** Pumpkin tells a player about others before the login packet, while several join. */
export const newsBefore: Change = (login) => [Buffer.of(idOf("play", "player_info_remove"), 0), login]

/** Both packets describe the world in the same way, in a login only two flags follow. */
export const respawnInstead: Change = (login) => {
  const world = login.subarray(login.lastIndexOf("\x13minecraft:overworld") - 1, -2)
  return [Buffer.concat([Buffer.of(idOf("play", "respawn")), world, Buffer.of(0)])]
}

/** Returns a port for one player, for whom `change` replaces the login packet. */
export async function withFirstPacket(port: number, change: Change): Promise<number> {
  const relay = createServer((client) => {
    relay.close()
    const server = connect(port, "127.0.0.1")
    for (const socket of [client, server]) socket.on("error", () => {})
    client.pipe(server)
    void passOn(server, client, change)
  })
  await new Promise<void>((ready) => relay.listen(0, "127.0.0.1", ready))
  return (relay.address() as AddressInfo).port
}

async function passOn(server: Socket, client: Socket, change: Change): Promise<void> {
  let waiting: Buffer = Buffer.alloc(0)
  let phase: Phase = "login"
  let isCompressed = false
  let isDone = false
  for await (const data of server as AsyncIterable<Buffer>) {
    waiting = Buffer.concat([waiting, data])
    for (let frame; !isDone && (frame = firstFrame(waiting)); ) {
      waiting = waiting.subarray(frame.end)
      const packet: Buffer = isCompressed ? inflated(frame.content) : frame.content
      if (phase === "play") {
        for (const changed of change(packet)) client.write(framed(isCompressed ? Buffer.concat([Buffer.of(0), changed]) : changed))
        isDone = true
      } else {
        client.write(framed(frame.content))
        if (phase === "login" && packet[0] === idOf("login", "login_finished")) {
          isCompressed = (packet.at(-1)! & COMPRESSED) !== 0
          phase = "configuration"
        } else if (phase === "configuration" && packet[0] === idOf("configuration", "finish_configuration")) phase = "play"
      }
    }
    if (isDone) {
      client.write(waiting)
      waiting = Buffer.alloc(0)
    }
  }
  client.end()
}

/** The first number says how long the packet is without compression, or 0 if it is not compressed. */
function inflated(content: Buffer): Buffer {
  const { value, end } = readVarint(content)!
  return value === 0 ? content.subarray(end) : inflateSync(content.subarray(end))
}

function firstFrame(bytes: Buffer): { content: Buffer; end: number } | undefined {
  const length = readVarint(bytes)
  if (!length || bytes.length < length.end + length.value) return undefined
  const end = length.end + length.value
  return { content: bytes.subarray(length.end, end), end }
}

function readVarint(bytes: Buffer): { value: number; end: number } | undefined {
  let value = 0
  for (let index = 0; index < bytes.length; index++) {
    value |= (bytes[index]! & 127) << (7 * index)
    if (bytes[index]! < 128) return { value, end: index + 1 }
  }
  return undefined
}

function framed(content: Buffer): Buffer {
  const length: number[] = []
  let rest = content.length
  for (; rest > 127; rest >>>= 7) length.push((rest & 127) | 128)
  return Buffer.concat([Buffer.of(...length, rest), content])
}
