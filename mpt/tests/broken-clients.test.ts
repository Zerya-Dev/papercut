import { test } from "mpt"
import { COMPONENTS } from "./data/components.ts"

const SEED = 26
const CALLS = 600
const LONGEST_CALL = 400
const GUESTS = 40
const PACKETS_EACH = 2000
const LONGEST_PACKET = 40
const SPOILED_ITEMS = 600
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

/** Values that some component refuses, to be put where others stood. */
const ODD_VALUES = [
  "{}", "[]", "[[]]", "5", "-1", "300b", "1e39", "0.5f", "x", '""', '"a b"', "[I;1,2]", "{text:5}", "{text:a,color:x}", '{selector:"@a["}', "{nbt:a}", "[a,{}]", "{id:nothing}", '{id:stick,components:{"a:b":1}}',
  "{text:a,hover_event:{action:show_item,id:stick,components:{lore:[{}]}}}", '{text:a,click_event:{action:open_url,url:"x"}}', "{type:x}", "[x,x]", "true", "9223372036854775807L",
]

/** One value in the text is another now, and sometimes a letter is gone. */
function spoiled(random: (below: number) => number, text: string): string {
  let from = random(text.length)
  if (random(4) === 0) return text.slice(0, from) + text.slice(from + 1)
  while (from > 0 && !":=[,".includes(text[from - 1]!)) from--
  let to = from
  while (to < text.length && !",}]".includes(text[to]!)) to++
  return text.slice(0, from) + ODD_VALUES[random(ODD_VALUES.length)] + text.slice(to)
}

test("connection: a client reads every item that a command could make", { players: ["Alice", "Bob"], timeout: 180_000 }, async ({ scene, players: { Alice, Bob }, step, check }) => {
  const random = randomFrom(SEED)
  await scene.floor("stone", { size: 9 })
  await Bob.moveTo("2.5 1 2.5")
  const good = Object.values(COMPONENTS).flat()
  let taken = 0
  for (let n = 0; n < SPOILED_ITEMS; n++) {
    const before = Alice.inventory["hotbar.0"]
    await Alice.command(`item replace entity Alice hotbar.0 with stick[${spoiled(random, good[n % good.length]!)}]`, { mayBeUnknown: true })
    await step()
    if (Alice.inventory["hotbar.0"] !== before) taken++
  }
  check("many are taken", taken > SPOILED_ITEMS / 10)
  await Alice.command("item replace entity Alice hotbar.0 with stick[custom_name=End]")
  await step(2)
  check("both go on", [Alice.inventory["hotbar.0"], { ...Bob.entity("Alice")?.equipment }])
})

type Nbt = string | number | Nbt[] | { [name: string]: Nbt }

const text = (value: string) => [Buffer.byteLength(value) >> 8, Buffer.byteLength(value) & 255, ...Buffer.from(value)]
const int = (value: number) => [value >>> 24, (value >>> 16) & 255, (value >>> 8) & 255, value & 255]
const kindOf = (value: Nbt) => (typeof value === "string" ? 8 : typeof value === "number" ? 3 : Array.isArray(value) ? 9 : 10)

function nbt(value: Nbt): number[] {
  if (typeof value === "string") return text(value)
  if (typeof value === "number") return int(value)
  if (Array.isArray(value)) return [value.length ? kindOf(value[0]!) : 0, ...int(value.length), ...value.flatMap(nbt)]
  return [...Object.entries(value).flatMap(([name, one]) => [kindOf(one), ...text(name), ...nbt(one)]), 0]
}

const CREATIVE_SLOT = 57
const HELD = 36
const STICK = 1083
const CUSTOM_DATA = 0
const CUSTOM_NAME = 6
const deep = (levels: number): Nbt => (levels === 0 ? "a" : { text: "a", extra: [deep(levels - 1)] })

/** A stack of one with this component, as a client in creative mode asks for it. */
function wish(item: number, component: number, value: Nbt): number[] {
  const bytes = [kindOf(value), ...nbt(value)]
  return [CREATIVE_SLOT, 0, HELD, 1, ...varint(item), 1, 0, component, ...varint(bytes.length), ...bytes]
}

const WISHES: Record<string, number[]> = {
  "a name": wish(STICK, CUSTOM_NAME, "a"),
  "no such item": wish(60_000, CUSTOM_NAME, "a"),
  "no such item, without a component": [CREATIVE_SLOT, 0, HELD, 1, ...varint(60_000), 0, 0],
  "no such component": wish(STICK, 127, "a"),
  "an empty text": wish(STICK, CUSTOM_NAME, {}),
  "a number": wish(STICK, CUSTOM_NAME, { text: 5 }),
  "a wrong color": wish(STICK, CUSTOM_NAME, { text: "a", color: "x" }),
  "nothing behind it": wish(STICK, CUSTOM_NAME, { text: "a", extra: [] }),
  "a wrong text behind it": wish(STICK, CUSTOM_NAME, { text: "a", extra: ["b", {}] }),
  "a wrong word in it": wish(STICK, CUSTOM_NAME, { translate: "a", with: ["b", {}] }),
  "a wrong selector": wish(STICK, CUSTOM_NAME, { selector: "@x" }),
  "a wrong link": wish(STICK, CUSTOM_NAME, { text: "a", click_event: { action: "open_url", url: "x" } }),
  "a file": wish(STICK, CUSTOM_NAME, { text: "a", click_event: { action: "open_file", path: "x" } }),
  "a wrong item in it": wish(STICK, CUSTOM_NAME, { text: "a", hover_event: { action: "show_item", id: "stick", components: { custom_name: {} } } }),
  "a deep text": wish(STICK, CUSTOM_NAME, deep(150)),
  "a text that is too deep": wish(STICK, CUSTOM_NAME, deep(600)),
  "ten thousand bytes": wish(STICK, CUSTOM_DATA, { a: Array.from({ length: 100 }, () => "a".repeat(98)) }),
  "a hundred thousand texts": wish(STICK, CUSTOM_DATA, { a: Array.from({ length: 100_000 }, () => "a") }),
}

test("connection: what a client makes up for a slot reaches nobody", { players: ["Alice"], timeout: 60_000 }, async ({ server, players: { Alice }, step, check }) => {
  const guests = await server.visit(Object.keys(WISHES).map((_, index) => `Guest${index}`))
  for (const [index, packet] of Object.values(WISHES).entries()) await guests[index]!.send([Uint8Array.from(packet)])
  await step(3)
  check("thrown out", Object.keys(WISHES).filter((_, index) => guests[index]!.goodbye() !== null))
  await Alice.command("hello", { mayBeUnknown: true })
  await step(1)
  check("the player goes on", Alice.messageKeys().at(-1))
})
