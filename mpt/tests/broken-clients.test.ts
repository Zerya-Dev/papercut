import { test } from "mpt"

const SEED = 26
const CALLS = 600
const LONGEST_CALL = 400
const GUESTS = 40
const PACKETS_EACH = 2000
const LONGEST_PACKET = 40
/** A little more than there are, so that some have an id that does not exist. */
const PACKET_IDS = 75

const LOGIN = 2
const STATUS = 1

/** The same numbers in every run (mulberry32). */
function randomFrom(seed: number): (below: number) => number {
  let state = seed
  return (below) => {
    state = (state + 0x6d2b79f5) | 0
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state)
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed
    return ((mixed ^ (mixed >>> 14)) >>> 0) % below
  }
}

function varint(value: number): number[] {
  return value < 128 ? [value] : [(value & 127) | 128, ...varint(value >>> 7)]
}

function handshake(protocol: number, intent: number): number[] {
  const host = [...Buffer.from("localhost")]
  const packet = [0, ...varint(protocol), host.length, ...host, 0x63, 0xdd, intent]
  return [packet.length, ...packet]
}

test("connection: random bytes before login leave the server working", { timeout: 60_000 }, async ({ server, player, step, check }) => {
  const random = randomFrom(SEED)
  const { protocol } = await server.status()
  const starts = [[], handshake(protocol, LOGIN), handshake(protocol, STATUS)]
  const callers = Array.from({ length: CALLS }, (_, index) => {
    const noise = Array.from({ length: 1 + random(LONGEST_CALL) }, () => random(256))
    // Often a possible length or id, or nearly everything would be refused at its first byte.
    if (index % 2 === 0) noise[0] = random(8)
    return Uint8Array.from([...starts[index % 3]!, ...noise])
  })
  await server.call(callers)
  await player.command("hello", { mayBeUnknown: true })
  await step(1)
  check("the player goes on", player.messageKeys())
  check("status", await server.status())
  check("others come in", (await (await server.visit(["Late"]))[0]!.received()).faults)
})

test("connection: malformed play packets kick only their sender", { timeout: 60_000 }, async ({ server, player, step, check }) => {
  const random = randomFrom(SEED)
  const guests = await server.visit(Array.from({ length: GUESTS }, (_, index) => `Noise${index}`))
  for (const guest of guests) {
    const packets = Array.from({ length: PACKETS_EACH }, () => {
      const packet = Uint8Array.from({ length: 1 + random(LONGEST_PACKET) }, () => random(256))
      packet[0] = random(PACKET_IDS)
      return packet
    })
    await guest.send(packets)
  }
  await step(1)
  check("thrown out", guests.filter((guest) => guest.goodbye() !== null).length)
  await step(1)
  await player.command("hello", { mayBeUnknown: true })
  await step(1)
  check("the player goes on", player.messageKeys().at(-1))
  check("still here", player.entities("player").length)
  check("status", await server.status())
})
