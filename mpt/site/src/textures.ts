import { MANIFEST, WANTED } from "@mpt/viewer/textures"
import { inflateSync, unzipSync, zipSync } from "fflate"

export type Progress = (received: number, total: number) => void

const CACHE = "mpt-textures"
/** Wanted files that are closer than this are fetched together with what lies between them. */
const GAP = 200_000
const TAIL = 65_557
const LOCAL_HEADER = 30

const keyOf = (version: string) => new URL(`textures-${encodeURIComponent(version)}.zip`, document.baseURI).href

/** What an earlier visit downloaded. This never asks another server. */
export async function savedTextures(version: string): Promise<Uint8Array | undefined> {
  if (!("caches" in globalThis)) return undefined
  const response = await (await caches.open(CACHE)).match(keyOf(version))
  return response && new Uint8Array(await response.arrayBuffer())
}

/** Loads block models and textures from Mojang into this browser. Call only after the person agreed. */
export async function downloadTextures(version: string, progress: Progress): Promise<Uint8Array> {
  const manifest = await (await get(MANIFEST)).json() as { versions: { id: string; url: string }[] }
  const entry = manifest.versions.find(({ id }) => id === version)
  if (!entry) throw new Error(`Mojang has no version ${version}`)
  const { downloads } = await (await get(entry.url)).json() as { downloads: { client: { url: string; size: number } } }
  const { url, size } = downloads.client
  const files = await parts(url, size, progress).catch(async (error) => {
    if (error instanceof Unusable) return whole(url, size, progress)
    throw error
  })
  if (Object.keys(files).length === 0) throw new Error("the client has no block textures")
  const pack = zipSync(files, { level: 0 })
  if ("caches" in globalThis) {
    await (await caches.open(CACHE)).put(keyOf(version), new Response(pack as Uint8Array<ArrayBuffer>)).catch(() => {})
  }
  return pack
}

async function get(url: string, headers?: Record<string, string>): Promise<Response> {
  const { hostname, protocol } = new URL(url)
  if (protocol !== "https:" || !hostname.endsWith(".mojang.com")) throw new Error(`${hostname} is not a server of Mojang`)
  const response = await fetch(url, { ...(headers && { headers }), credentials: "omit", referrerPolicy: "no-referrer" })
    .catch((cause: unknown) => {
      throw new Unreachable(`${hostname} could not be reached`, { cause })
    })
  if (!response.ok) throw new Error(`${hostname} answered ${response.status}`)
  return response
}

class Unreachable extends Error {}

type Files = Record<string, Uint8Array>

async function whole(url: string, size: number, progress: Progress): Promise<Files> {
  const response = await get(url)
  const chunks: Uint8Array<ArrayBuffer>[] = []
  let received = 0
  for (const reader = response.body!.getReader(); ;) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(value)
    received += value.length
    progress(received, size)
  }
  if (received !== size) throw new Error("the download was cut off")
  return unzipSync(new Uint8Array(await new Blob(chunks).arrayBuffer()), { filter: ({ name }) => WANTED.test(name) })
}

/** The browser or the server does not give parts of a file. */
class Unusable extends Error {}

/** Reads only the wanted files out of the archive, a few megabytes instead of all of it. */
async function parts(url: string, size: number, progress: Progress): Promise<Files> {
  let received = 0
  let total = 0
  const range = async (from: number, to: number): Promise<Uint8Array> => {
    // A browser that asks for permission first is refused by Mojang's server, which looks like a network error.
    const response = await get(url, { Range: `bytes=${from}-${to - 1}` }).catch((error: unknown) => {
      throw error instanceof Unreachable ? new Unusable() : error
    })
    if (response.status !== 206) {
      await response.body?.cancel()
      throw new Unusable()
    }
    const bytes = new Uint8Array(await response.arrayBuffer())
    if (bytes.length !== to - from) throw new Error("the download was cut off")
    received += bytes.length
    if (total > 0) progress(received, total)
    return bytes
  }

  const list = locate(await range(Math.max(0, size - TAIL), size))
  const wanted = entries(await range(list.offset, list.offset + list.size)).filter(({ name }) => WANTED.test(name))
  const groups = group(wanted, size)
  total = received + groups.reduce((sum, { from, to }) => sum + to - from, 0)
  progress(received, total)
  const files: Files = {}
  for (const { from, to, inside } of groups) {
    const bytes = await range(from, to)
    for (const entry of inside) files[entry.name] = extract(bytes, entry, entry.offset - from)
  }
  return files
}

export interface ZipEntry {
  name: string
  offset: number
  packed: number
  size: number
  deflated: boolean
}

const view = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)

/** Finds the list of files from the end of an archive. */
export function locate(tail: Uint8Array): { offset: number; size: number } {
  const data = view(tail)
  for (let at = tail.length - 22; at >= 0; at--) {
    if (data.getUint32(at, true) === 0x06054b50) return { size: data.getUint32(at + 12, true), offset: data.getUint32(at + 16, true) }
  }
  throw new Error("Mojang's file is not an archive")
}

export function entries(list: Uint8Array): ZipEntry[] {
  const data = view(list)
  const text = new TextDecoder()
  const found: ZipEntry[] = []
  for (let at = 0; at + 46 <= list.length && data.getUint32(at, true) === 0x02014b50;) {
    const [name, extra, comment] = [28, 30, 32].map((offset) => data.getUint16(at + offset, true)) as [number, number, number]
    found.push({
      name: text.decode(list.subarray(at + 46, at + 46 + name)),
      deflated: data.getUint16(at + 10, true) === 8,
      packed: data.getUint32(at + 20, true),
      size: data.getUint32(at + 24, true),
      offset: data.getUint32(at + 42, true),
    })
    at += 46 + name + extra + comment
  }
  return found
}

function group(wanted: ZipEntry[], end: number): { from: number; to: number; inside: ZipEntry[] }[] {
  const groups: { from: number; to: number; inside: ZipEntry[] }[] = []
  for (const entry of wanted.toSorted((a, b) => a.offset - b.offset)) {
    // The length of the extra field before the data is only in the file itself, so leave room for it.
    const to = Math.min(end, entry.offset + LOCAL_HEADER + new TextEncoder().encode(entry.name).length + 1024 + entry.packed)
    const last = groups.at(-1)
    if (last && entry.offset - last.to < GAP) {
      last.to = Math.max(last.to, to)
      last.inside.push(entry)
    } else groups.push({ from: entry.offset, to, inside: [entry] })
  }
  return groups
}

export function extract(bytes: Uint8Array, { name, packed, size, deflated }: ZipEntry, at: number): Uint8Array {
  const data = view(bytes)
  if (data.getUint32(at, true) !== 0x04034b50) throw new Error(`${name} is not where the archive says`)
  const start = at + LOCAL_HEADER + data.getUint16(at + 26, true) + data.getUint16(at + 28, true)
  const content = bytes.subarray(start, start + packed)
  const file = deflated ? inflateSync(content) : content.slice()
  if (file.length !== size) throw new Error(`${name} is damaged`)
  return file
}
