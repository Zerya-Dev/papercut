// The stream of the Java library lz4-java: blocks that begin with "LZ4Block", each with a checksum of its content.
const MAGIC = Buffer.from("LZ4Block")
const HEADER = MAGIC.length + 13
const BLOCK = 1 << 16
const [RAW, LZ4] = [0x10, 0x20]
/** log2 of the size of a block, minus 10. */
const LEVEL = 6
const SEED = 0x9747b28c

const LEAST_MATCH = 4
/** The format wants the last 5 bytes as they are, and no match that begins in the last 12. */
const [LAST_LITERALS, LAST_MATCH] = [5, 12]

export function lz4Blocks(data: Buffer): Buffer {
  const blocks: Buffer[] = []
  for (let start = 0; start < data.length; start += BLOCK) {
    const content = data.subarray(start, start + BLOCK)
    const packed = packBlock(content)
    const isSmaller = packed.length < content.length
    blocks.push(header(isSmaller ? LZ4 : RAW, isSmaller ? packed.length : content.length, content.length, checksum(content)), isSmaller ? packed : content)
  }
  return Buffer.concat([...blocks, header(RAW, 0, 0, 0)])
}

function header(method: number, packed: number, length: number, sum: number): Buffer {
  const bytes = Buffer.alloc(HEADER)
  MAGIC.copy(bytes)
  bytes[8] = method | LEVEL
  bytes.writeInt32LE(packed, 9)
  bytes.writeInt32LE(length, 13)
  bytes.writeUInt32LE(sum, 17)
  return bytes
}

export function unpackLz4Blocks(bytes: Buffer): Buffer {
  const blocks: Buffer[] = []
  for (let at = 0; at < bytes.length; ) {
    if (!bytes.subarray(at, at + MAGIC.length).equals(MAGIC)) throw new Error("a block of LZ4 has no beginning")
    const [method, packed, length, sum] = [bytes[at + 8]! & 0xf0, bytes.readInt32LE(at + 9), bytes.readInt32LE(at + 13), bytes.readUInt32LE(at + 17)]
    if (length === 0) break
    const content = bytes.subarray(at + HEADER, at + HEADER + packed)
    const block = method === LZ4 ? unpackBlock(content, length) : content
    if (checksum(block) !== sum) throw new Error("the checksum of a block of LZ4 is wrong")
    blocks.push(block)
    at += HEADER + packed
  }
  return Buffer.concat(blocks)
}

function packBlock(data: Buffer): Buffer {
  const parts: Buffer[] = []
  const seen = new Map<number, number>()
  let written = 0
  let at = 0
  while (at < data.length - LAST_MATCH) {
    const next = data.readUInt32LE(at)
    const from = seen.get(next)
    seen.set(next, at)
    if (from === undefined || at - from > 0xffff) {
      at++
      continue
    }
    let length = LEAST_MATCH
    while (at + length < data.length - LAST_LITERALS && data[from + length] === data[at + length]) length++
    parts.push(sequence(data.subarray(written, at), { back: at - from, length }))
    at += length
    written = at
  }
  parts.push(sequence(data.subarray(written)))
  return Buffer.concat(parts)
}

function sequence(literals: Buffer, match?: { back: number; length: number }): Buffer {
  const more = (length: number): number[] => (length < 15 ? [] : [...new Array<number>(Math.floor((length - 15) / 255)).fill(255), (length - 15) % 255])
  const extra = match ? match.length - LEAST_MATCH : 0
  const token = (Math.min(literals.length, 15) << 4) | Math.min(extra, 15)
  const end = match ? [match.back & 255, match.back >> 8, ...more(extra)] : []
  return Buffer.concat([Buffer.from([token, ...more(literals.length)]), literals, Buffer.from(end)])
}

function unpackBlock(bytes: Buffer, length: number): Buffer {
  const block = Buffer.alloc(length)
  let [at, to] = [0, 0]
  const lengthFrom = (start: number): number => {
    let sum = start
    if (start === 15) for (let more = 255; more === 255; sum += more) more = bytes[at++]!
    return sum
  }
  while (at < bytes.length) {
    const token = bytes[at++]!
    const literals = lengthFrom(token >> 4)
    bytes.copy(block, to, at, at + literals)
    at += literals
    to += literals
    if (at >= bytes.length) break
    const back = bytes.readUInt16LE(at)
    at += 2
    for (const end = to + lengthFrom(token & 15) + LEAST_MATCH; to < end; to++) block[to] = block[to - back]!
  }
  return block
}

/** xxHash32, of which the library keeps 28 bits. */
function checksum(data: Buffer): number {
  const [P1, P2, P3, P4, P5] = [0x9e3779b1, 0x85ebca77, 0xc2b2ae3d, 0x27d4eb2f, 0x165667b1]
  const turn = (value: number, bits: number) => (value << bits) | (value >>> (32 - bits))
  const round = (sum: number, at: number) => Math.imul(turn((sum + Math.imul(data.readUInt32LE(at), P2)) | 0, 13), P1)
  let at = 0
  let sum: number
  if (data.length >= 16) {
    const lanes = [(SEED + P1 + P2) | 0, (SEED + P2) | 0, SEED | 0, (SEED - P1) | 0]
    for (; at <= data.length - 16; at += 16) for (let lane = 0; lane < 4; lane++) lanes[lane] = round(lanes[lane]!, at + 4 * lane)
    sum = turn(lanes[0]!, 1) + turn(lanes[1]!, 7) + turn(lanes[2]!, 12) + turn(lanes[3]!, 18)
  } else sum = SEED + P5
  sum = (sum + data.length) | 0
  for (; at <= data.length - 4; at += 4) sum = Math.imul(turn((sum + Math.imul(data.readUInt32LE(at), P3)) | 0, 17), P4)
  for (; at < data.length; at++) sum = Math.imul(turn((sum + Math.imul(data[at]!, P5)) | 0, 11), P1)
  sum = Math.imul(sum ^ (sum >>> 15), P2)
  sum = Math.imul(sum ^ (sum >>> 13), P3)
  return ((sum ^ (sum >>> 16)) & 0xfffffff) >>> 0
}
