import type { Direction, Packet, PacketDifference } from "../../shared/network.ts"

/** Packets that come all the time and rarely explain anything. */
const QUIET: Record<string, readonly string[]> = {
  "keep-alive": ["keep_alive", "ping", "pong", "ping_request", "pong_response"],
  time: ["set_time", "client_tick_end"],
  chunks: [
    "level_chunk_with_light", "light_update", "forget_level_chunk", "chunks_biomes", "chunk_batch_start", "chunk_batch_finished",
    "chunk_batch_received", "set_chunk_cache_center", "set_chunk_cache_radius",
  ],
  movement: [
    "move_player_pos", "move_player_pos_rot", "move_player_rot", "move_player_status_only", "move_entity_pos", "move_entity_pos_rot",
    "move_entity_rot", "rotate_head", "entity_position_sync", "set_entity_motion",
  ],
}
const GROUPS = new Map(Object.entries(QUIET).flatMap(([group, names]) => names.map((name) => [name, group] as const)))
const TICK_MARKER = /\bchannel=mpt:tick\b/

export type Mark = PacketDifference["kind"]
const MARKS: Mark[] = ["missing", "extra", "changed", "moved"]

export interface PacketRow {
  key: string
  tick: number | undefined
  dir: Direction
  name: string
  text: string
  size: number | undefined
  /** The number in the recording of the open engine. */
  own: number | undefined
  reference: number | undefined
  broken: boolean
  mark: Mark | undefined
  differences: PacketDifference[]
  /** The kind of noise that this packet is, unless it differs. */
  quiet: string | undefined
  search: string
}

/** The packets in the order in which they came. Those that only the reference has follow the others of their tick. */
export function rowsOf(packets: readonly Packet[], differences: readonly PacketDifference[] = []): PacketRow[] {
  const known = Map.groupBy(differences.filter(({ b }) => b), ({ b }) => b!.n)
  const missing = [...Map.groupBy(differences.filter(({ b }) => !b), ({ a }) => a!.n)].map(([n, all]) => missingRow(n, all)).sort((a, b) => at(a.tick) - at(b.tick))
  const rows: PacketRow[] = []
  let next = 0
  for (const packet of packets) {
    while (next < missing.length && at(missing[next]!.tick) < at(packet.tick)) rows.push(missing[next++]!)
    rows.push(ownRow(packet, known.get(packet.n ?? -1) ?? []))
  }
  return [...rows, ...missing.slice(next)]
}

/** What follows the last tick has none. */
const at = (tick: number | undefined): number => tick ?? Infinity

function ownRow({ n, us, tick, dir, phase, name = "problem", size, text, error, problem }: Packet, differences: PacketDifference[]): PacketRow {
  return row({
    key: n === undefined ? `problem ${us}` : String(n),
    tick,
    dir,
    name: phase === undefined || phase === "play" ? name : `${phase}/${name}`,
    text: problem ?? error ?? text ?? "",
    size,
    own: n,
    reference: differences.find(({ a }) => a)?.a?.n,
    broken: problem !== undefined || error !== undefined,
  }, differences)
}

function missingRow(n: number, differences: PacketDifference[]): PacketRow {
  const { tick, dir, name } = differences[0]!.a!
  return row({
    key: `reference ${n}`, tick, dir, name, text: differences.map(({ a }) => a!.text).join("; "), size: undefined, own: undefined, reference: n, broken: false,
  }, differences)
}

function row(base: Omit<PacketRow, "mark" | "differences" | "quiet" | "search">, differences: PacketDifference[]): PacketRow {
  const mark = MARKS.find((kind) => differences.some((difference) => difference.kind === kind))
  const loud = mark !== undefined || base.broken
  return {
    ...base,
    mark,
    differences,
    quiet: loud ? undefined : TICK_MARKER.test(base.text) ? "test ticks" : GROUPS.get(base.name.slice(base.name.indexOf("/") + 1)),
    search: `${base.name} ${base.text}`.toLowerCase(),
  }
}

export interface PacketFilter {
  text: string
  name: string | undefined
  dir: Direction | undefined
  /** Only what is not as in the reference. */
  different: boolean
  everything: boolean
}

export const NO_FILTER: PacketFilter = { text: "", name: undefined, dir: undefined, different: false, everything: false }

/** `hidden` counts the noise that the rest of the filter would let through. */
export function filterRows(rows: readonly PacketRow[], { text, name, dir, different, everything }: PacketFilter): { shown: PacketRow[]; hidden: Map<string, number> } {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean)
  const hidden = new Map<string, number>()
  const shown = rows.filter((row) => {
    if ((name !== undefined && row.name !== name) || (dir !== undefined && row.dir !== dir) || (different && !row.mark)) return false
    if (!words.every((word) => row.search.includes(word))) return false
    // Somebody who asks for one name wants to see it.
    if (row.quiet === undefined || everything || name !== undefined) return true
    hidden.set(row.quiet, (hidden.get(row.quiet) ?? 0) + 1)
    return false
  })
  return { shown, hidden }
}

/** The first row of a tick, or of the next one that has any. */
export function rowOfTick(rows: readonly PacketRow[], tick: number): number {
  return rows.findIndex((row) => at(row.tick) >= tick)
}

export function describeDifference({ kind, moved }: PacketDifference, engine: string, reference: string): string {
  const ticks = moved === undefined ? undefined : `${Math.abs(moved)} ${Math.abs(moved) === 1 ? "tick" : "ticks"} ${moved > 0 ? "later" : "earlier"} than with ${reference}`
  switch (kind) {
    case "missing":
      return `Only the recording of ${reference} has this packet.`
    case "extra":
      return `Only the recording of ${engine} has this packet.`
    case "changed":
      return `Not the same content as with ${reference}${ticks ? `, and ${ticks}` : ""}.`
    case "moved":
      return ticks ? `Came ${ticks}.` : `Came at another moment than with ${reference}.`
  }
}

const LINE = 16

/** Bytes as in a hex editor: offset, numbers and letters. */
export function hexLines(hex: string, most: number): string {
  const lines: string[] = []
  for (let from = 0; from < Math.min(hex.length / 2, most); from += LINE) {
    const bytes = hex.slice(from * 2, Math.min(from + LINE, most) * 2).match(/../g) ?? []
    const letters = bytes.map((byte) => {
      const code = Number.parseInt(byte, 16)
      return code >= 0x20 && code < 0x7f ? String.fromCharCode(code) : "."
    })
    lines.push(`${from.toString(16).padStart(4, "0")}  ${bytes.join(" ").padEnd(LINE * 3)} ${letters.join("")}`)
  }
  return lines.join("\n")
}
