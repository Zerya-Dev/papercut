import { inflateSync } from "fflate"

const END = 0x06054b50
const ENTRY = 0x02014b50
const END_SIZE = 22
/** Files of so many bytes stay unpacked. */
const SMALL = 2048
const TEXT = new TextDecoder()

export interface Place {
  /** Where the entry begins in the jar. Its own short header comes first. */
  at: number
  packed: number
  size: number
  isDeflated: boolean
}

/** Where the list of files lies, from the last bytes of a jar. */
export function directoryOf(tail: Uint8Array): { at: number; size: number } {
  const view = viewOf(tail)
  for (let at = tail.length - END_SIZE; at >= 0; at--) {
    if (view.getUint32(at, true) === END) return { size: view.getUint32(at + 12, true), at: view.getUint32(at + 16, true) }
  }
  throw new Error("this is not a jar")
}

export function placesIn(directory: Uint8Array): Map<string, Place> {
  const view = viewOf(directory)
  const places = new Map<string, Place>()
  for (let at = 0; at + 46 <= directory.length && view.getUint32(at, true) === ENTRY;) {
    const [name, extra, comment] = [28, 30, 32].map((offset) => view.getUint16(at + offset, true)) as [number, number, number]
    places.set(TEXT.decode(directory.subarray(at + 46, at + 46 + name)), {
      at: view.getUint32(at + 42, true),
      packed: view.getUint32(at + 20, true),
      size: view.getUint32(at + 24, true),
      isDeflated: view.getUint16(at + 10, true) !== 0,
    })
    at += 46 + name + extra + comment
  }
  return places
}

/** Unpacks an entry. The bytes begin where the entry does. */
export function unpack(bytes: Uint8Array, { packed, size, isDeflated }: Place): Uint8Array {
  const view = viewOf(bytes)
  const from = 30 + view.getUint16(26, true) + view.getUint16(28, true)
  const content = bytes.subarray(from, from + packed)
  return isDeflated ? inflateSync(content, { out: new Uint8Array(size) }) : content
}

/** Only one that was checked can be made outside of tests, because the machine runs what is in it. */
export class Jar {
  readonly places: Map<string, Place>
  private readonly bytes: Uint8Array
  /** Such as the descriptions of variants, which are asked for again with every mob. */
  private readonly small = new Map<string, Uint8Array>()

  /** Opens a jar only if it is the one that Mojang's list of versions names. */
  static async verified(bytes: Uint8Array<ArrayBuffer>, sha1: string): Promise<Jar> {
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-1", bytes))
    const found = [...digest].map((byte) => byte.toString(16).padStart(2, "0")).join("")
    if (found !== sha1) throw new Error(`the client is not the one of Mojang: its SHA-1 is ${found} and not ${sha1}`)
    return new Jar(bytes)
  }

  static uncheckedForTests(bytes: Uint8Array): Jar {
    return new Jar(bytes)
  }

  private constructor(bytes: Uint8Array) {
    const { at, size } = directoryOf(bytes.subarray(-1024))
    this.bytes = bytes
    this.places = placesIn(bytes.subarray(at, at + size))
  }

  read(path: string): Uint8Array | undefined {
    const place = this.places.get(path)
    if (!place) return undefined
    let content = this.small.get(path)
    if (!content) {
      content = unpack(this.bytes.subarray(place.at), place)
      if (place.size <= SMALL) this.small.set(path, content)
    }
    return content
  }
}

const viewOf = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
