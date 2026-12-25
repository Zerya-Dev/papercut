import { setTimeout as wait } from "node:timers/promises"
import type { Event, RunFile } from "../../src/protocol.ts"
import type { ComparedPacket, Direction, NetworkRequest, Packet, PacketDifference, PacketSource } from "../shared/network.ts"
import { fixtureRun, fixtureRuns } from "./runs.ts"

const REFERENCE = "vanilla"
const TICK_US = 50_000
const CHUNKS = 48

type Content = Record<string, unknown>
type Made = Packet & { data: Content; name: string; text: string }

/** Made-up packets for the made-up runs: nothing here was ever sent. `padding` adds chunks and movement to each recording. */
export function fakePackets({ padding = 0, pace = 700, recorded = ["redstone.test.ts"] }: { padding?: number; pace?: number; recorded?: string[] } = {}): PacketSource {
  const since = Date.now() - 5 * 60_000
  const times = new Map(fixtureRuns.filter(({ test }) => recorded.includes(test.file)).map((run) => [idOf(run.engine.engine, run.test), since]))
  const captures = new Map<string, Made[]>()

  function made(engine: string, test: { file: string; name: string }): { capture: string; packets: Made[] } {
    const capture = `${engine}/${1 + fixtureRuns.findIndex((run) => run.test.name === test.name)}`
    const packets = captures.get(capture) ?? packetsOf(fixtureRun(engine, test), padding)
    captures.set(capture, packets)
    return { capture, packets }
  }

  return {
    async network({ file, name, engine }) {
      const wanted = fixtureRuns.some((run) => run.engine.engine === engine && run.test.name === name && run.operations.length > 0)
      const at = times.get(idOf(engine, { file, name }))
      if (at === undefined) return { state: "none", record: wanted ? [...new Set([REFERENCE, engine])] : [] }
      const own = made(engine, { file, name })
      const list = own.packets.map(({ data: _, ...packet }) => packet)
      if (engine === REFERENCE) return { state: "ready", record: [engine], capture: own.capture, recorded: at, packets: list }
      const reference = made(REFERENCE, { file, name })
      return {
        state: "ready", record: [engine], capture: own.capture, recorded: at, packets: list,
        comparison: { reference: REFERENCE, capture: reference.capture, recorded: since, differences: differencesOf(reference.packets, own.packets) },
      }
    },
    async packet(capture, n) {
      const packet = captures.get(capture)?.find((each) => each.n === n)
      return packet && JSON.stringify(packet)
    },
    async bytes(capture, n) {
      const { text = "", size = 0 } = captures.get(capture)!.find((each) => each.n === n)!
      return Buffer.alloc(size, text || "\0").toString("hex")
    },
    records: async (engine) => fixtureRuns.some((run) => run.engine.engine === engine),
    async *record({ file, name, engine }: NetworkRequest, signal) {
      yield { kind: "started", test: { file, name } }
      await wait(pace, undefined, { signal })
      for (const each of [REFERENCE, engine]) times.set(idOf(each, { file, name }), Date.now())
      yield { kind: "finished", test: { file, name }, outcome: "explored" }
    },
  }
}

const idOf = (engine: string, { file, name }: { file: string; name: string }): string => JSON.stringify([engine, file, name])

function packetsOf({ engine: { engine }, operations, observed, lastTick }: RunFile, padding: number): Made[] {
  const events = Object.values(observed)[0] ?? []
  const packets: Made[] = []
  const send = (tick: number, dir: Direction, name: string, data: Content, size = 2 + JSON.stringify(data).length) => {
    const n = 100 + packets.length
    packets.push({ n, us: tick * TICK_US + packets.length, tick, dir, phase: "play", name, size, text: textOf(data), data })
  }
  const extra = Math.ceil(padding / (lastTick + 1))
  for (let tick = 1; tick <= lastTick; tick++) {
    if (tick === 1) for (let x = 0; x < CHUNKS; x++) send(tick, "s>c", "level_chunk_with_light", { x: x % 7, z: Math.floor(x / 7), sections: Array.from({ length: 24 }, (_, y) => ({ y, blocks: "air" })) }, 4_321 + x)
    for (let index = 0; index < extra; index++) send(tick, index % 2 ? "s>c" : "c>s", index % 2 ? "level_chunk_with_light" : "move_player_pos_rot", { x: index, y: 1, z: tick, flags: { onGround: true } })
    for (const operation of operations) {
      if (operation.kind !== "act" || operation.tick + 1 !== tick || operation.action.kind !== "use") continue
      const { pos, face } = operation.action
      send(tick, "c>s", "use_item_on", { hand: "main_hand", hitResult: { blockPos: pos, direction: face, inside: false }, sequence: tick })
      if (engine === REFERENCE) send(tick, "s>c", "sound", { sound: "block.lever.click", source: "blocks", x: pos[0] * 8, y: pos[1] * 8, z: pos[2] * 8, volume: 0.3 })
      send(tick, "s>c", "block_changed_ack", { sequence: tick })
    }
    for (const event of events) if (event.tick === tick && tick > 1) send(tick, "s>c", ...contentOf(event))
    if (tick % 20 === 0) send(tick, "s>c", "set_time", { gameTime: tick, clocks: {} })
    if (tick % 30 === 0) send(tick, "s>c", "keep_alive", { id: tick })
    if (tick === 3 && engine !== REFERENCE) send(tick, "s>c", "set_experience", { experienceLevel: 0, totalExperience: 0 })
    send(tick, "s>c", "custom_payload", { channel: "mpt:tick", tick })
  }
  return packets
}

function contentOf(event: Event): [string, Content] {
  if (event.kind === "block") return ["block_update", { pos: event.pos, blockState: event.state }]
  return event.kind === "message" ? ["system_chat", { content: event.text }] : ["disconnect", { reason: event.reason }]
}

const textOf = (data: Content): string => Object.entries(data).map(([key, value]) => `${key}=${typeof value === "string" ? value : JSON.stringify(value).replaceAll('"', "")}`).join(" ").slice(0, 200)

/** Enough for made-up packets. The real comparison is `mpt/proxy`. */
function differencesOf(reference: readonly Made[], own: readonly Made[]): PacketDifference[] {
  const streamOf = ({ dir, name, data }: Made) => JSON.stringify([dir, name, data.pos ?? data.sound])
  const compared = ({ n, tick, dir, name, text }: Made): ComparedPacket => ({ n: n!, tick: tick!, dir, name, text })
  const streams = [reference, own].map((side) => Map.groupBy(side.filter(({ name }) => ["block_update", "sound", "set_experience"].includes(name)), streamOf))
  return [...new Set(streams.flatMap((side) => [...side.keys()]))].flatMap((stream) => {
    const [before, after] = streams.map((side) => side.get(stream) ?? []) as [Made[], Made[]]
    return Array.from({ length: Math.max(before.length, after.length) }, (_, index): PacketDifference | undefined => {
      const [a, b] = [before[index], after[index]]
      const rest = { a: a ? compared(a) : null, b: b ? compared(b) : null, more: 0 }
      if (!a || !b) return { kind: a ? "missing" : "extra", ...rest, details: [] }
      const moved = b.tick! - a.tick!
      if (a.text !== b.text) return { kind: "changed", ...rest, ...(moved !== 0 && { moved }), details: [`blockState: ${String(a.data.blockState)} -> ${String(b.data.blockState)}`] }
      return moved === 0 ? undefined : { kind: "moved", ...rest, moved, details: [] }
    }).filter((difference) => difference !== undefined)
  })
}
