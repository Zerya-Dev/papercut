import { readFileSync } from "node:fs"
import type { Pos } from "../protocol.ts"

export type State = "login" | "configuration" | "play"
export type Direction = "clientbound" | "serverbound"

type Report = Record<string, Record<Direction, Record<string, { protocol_id: number }>>>

/** Packet numbers, read from the report that Mojang's own data generator wrote. */
export class PacketIds {
  readonly #report: Report

  constructor(file: string) {
    this.#report = JSON.parse(readFileSync(file, "utf8")) as Report
  }

  of(state: State, direction: Direction, name: string): number {
    const packet = this.#report[state]?.[direction]?.[`minecraft:${name}`]
    if (!packet) throw new Error(`Minecraft has no ${direction} packet ${name} in the state ${state}`)
    return packet.protocol_id
  }
}

export function varInt(value: number): Buffer {
  const bytes: number[] = []
  let rest = value >>> 0
  do {
    bytes.push((rest & 0x7f) | (rest > 0x7f ? 0x80 : 0))
    rest >>>= 7
  } while (rest)
  return Buffer.from(bytes)
}

export function readVarInt(data: Buffer, start = 0): { value: number; end: number } | undefined {
  let value = 0
  for (let index = 0; index < 5; index++) {
    const byte = data[start + index]
    if (byte === undefined) return undefined
    value |= (byte & 0x7f) << (7 * index)
    if (!(byte & 0x80)) return { value, end: start + index + 1 }
  }
  throw new Error("a number in a packet is too long")
}

export function packPosition([x, y, z]: Pos): bigint {
  const bits = (BigInt.asUintN(26, BigInt(x)) << 38n) | (BigInt.asUintN(26, BigInt(z)) << 12n) | BigInt.asUintN(12, BigInt(y))
  return BigInt.asIntN(64, bits)
}

const signed = (value: bigint, from: number, bits: number): number => Number(BigInt.asIntN(bits, value >> BigInt(from)))

export const unpackPosition = (at: bigint): Pos => [signed(at, 38, 26), signed(at, 0, 12), signed(at, 12, 26)]

/** The blocks that a packet with the changes of one section names. */
export function changedBlocks(content: Buffer): Pos[] {
  const at = content.readBigInt64BE()
  const [x, y, z] = [signed(at, 42, 22) * 16, signed(at, 0, 20) * 16, signed(at, 20, 22) * 16]
  const blocks: Pos[] = []
  let { value: left, end } = readVarInt(content, 8)!
  for (; left > 0; left--) {
    // The place is in the lowest 12 bits, the new state in the others.
    const place = (content[end]! & 0x7f) | ((content[end + 1] ?? 0) << 7)
    while (content[end++]! & 0x80);
    blocks.push([x + ((place >> 8) & 15), y + (place & 15), z + ((place >> 4) & 15)])
  }
  return blocks
}

/** The text at the start of a packet's content. */
export function readText(content: Buffer): string {
  const { value, end } = readVarInt(content)!
  return content.toString("utf8", end, end + value)
}

export function text(value: string): Buffer {
  const bytes = Buffer.from(value)
  return Buffer.concat([varInt(bytes.length), bytes])
}

/** One packet as it travels without compression and encryption: its length, its number and its content. */
export function packet(id: number, ...content: Buffer[]): Buffer {
  const body = Buffer.concat([varInt(id), ...content])
  return Buffer.concat([varInt(body.length), body])
}

export interface Frame {
  id: number
  /** The whole frame, with its length. */
  bytes: Buffer
  content: Buffer
}

/** Cuts a stream into packets. */
export class Frames {
  #rest: Buffer = Buffer.alloc(0)

  read(chunk: Buffer): Frame[] {
    const frames: Frame[] = []
    this.#rest = this.#rest.length ? Buffer.concat([this.#rest, chunk]) : chunk
    while (true) {
      const length = readVarInt(this.#rest)
      if (!length || this.#rest.length < length.end + length.value) return frames
      const bytes = this.#rest.subarray(0, length.end + length.value)
      this.#rest = this.#rest.subarray(bytes.length)
      const id = readVarInt(bytes, length.end)!
      frames.push({ id: id.value, bytes, content: bytes.subarray(id.end) })
    }
  }
}
