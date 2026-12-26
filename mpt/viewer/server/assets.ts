import { createHash } from "node:crypto"
import { mkdir, readdir, readFile, rename, writeFile } from "node:fs/promises"
import { homedir } from "node:os"
import { dirname, join } from "node:path"
import { unzipSync, zipSync } from "fflate"
import type { AssetStatus } from "../shared/api.ts"
import { MANIFEST, ROOT, WANTED } from "../shared/textures.ts"

/** Packs with other files in them are of no use, so they have another name. */
const KIND = createHash("sha256").update(WANTED.source).digest("hex").slice(0, 8)
const VERSION = /^[0-9][\w.-]{0,40}$/

export interface AssetOptions {
  /** A folder like `.mc`, with `src/version.json` and `src/assets`. */
  minecraft?: string
  cache?: string
}

/** Block models and textures, one zip for each Minecraft version. They belong to Mojang and stay outside the repository. */
export class Assets {
  private readonly options: AssetOptions
  private readonly changed: (version: string, status: AssetStatus) => void
  private readonly packs = new Map<string, Uint8Array>()
  private readonly statuses = new Map<string, AssetStatus>()

  constructor(options: AssetOptions, changed: (version: string, status: AssetStatus) => void) {
    this.options = options
    this.changed = changed
  }

  async status(version: string): Promise<AssetStatus> {
    if (!VERSION.test(version)) return { state: "failed", message: `"${version}" is not a Minecraft version.` }
    const known = this.statuses.get(version)
    if (known && known.state !== "missing") return known
    const status = await this.find(version)
    this.statuses.set(version, status)
    return status
  }

  pack(version: string): Uint8Array | undefined {
    return this.packs.get(version)
  }

  /** Call only after the person agreed in the page. */
  async download(version: string): Promise<void> {
    const { state } = await this.status(version)
    if (state === "ready" || state === "downloading" || !VERSION.test(version)) return
    try {
      this.set(version, { state: "downloading", received: 0, total: 0 })
      const jar = await clientJar(version, (received, total) => this.set(version, { state: "downloading", received, total }))
      const pack = repack(jar)
      const path = this.cached(version)
      await mkdir(dirname(path), { recursive: true })
      await writeFile(`${path}.${process.pid}.tmp`, pack)
      await rename(`${path}.${process.pid}.tmp`, path)
      this.packs.set(version, pack)
      this.set(version, { state: "ready", source: "downloaded" })
    } catch (error) {
      const { message, cause } = error as Error
      this.set(version, { state: "failed", message: cause instanceof Error ? `${message}: ${cause.message}` : message })
    }
  }

  private async find(version: string): Promise<AssetStatus> {
    const local = this.options.minecraft && await localPack(this.options.minecraft, version)
    const pack = local || await readFile(this.cached(version)).catch(() => undefined)
    if (!pack) return { state: "missing" }
    this.packs.set(version, pack)
    return { state: "ready", source: local ? "local" : "downloaded" }
  }

  private cached(version: string): string {
    const cache = this.options.cache ?? join(process.env.XDG_CACHE_HOME || join(homedir(), ".cache"), "mpt")
    return join(cache, "client", `${version}-${KIND}.zip`)
  }

  private set(version: string, status: AssetStatus) {
    this.statuses.set(version, status)
    this.changed(version, status)
  }
}

async function localPack(minecraft: string, version: string): Promise<Uint8Array | undefined> {
  const source = join(minecraft, "src")
  try {
    if (JSON.parse(await readFile(join(source, "version.json"), "utf8")).id !== version) return undefined
    const names = (await readdir(join(source, ROOT), { recursive: true })).map((name) => ROOT + name.replaceAll("\\", "/"))
    const wanted = names.filter((name) => WANTED.test(name))
    if (!wanted.some((name) => name.endsWith(".png"))) return undefined
    return zipSync(Object.fromEntries(await Promise.all(wanted.map(async (name) => [name, await readFile(join(source, name))] as const))))
  } catch {
    return undefined
  }
}

async function clientJar(version: string, progress: (received: number, total: number) => void): Promise<Uint8Array> {
  const manifest = await json(MANIFEST) as { versions: { id: string; url: string; sha1: string }[] }
  const entry = manifest.versions.find(({ id }) => id === version)
  if (!entry) throw new Error(`Mojang has no version ${version}`)
  const meta = JSON.parse(new TextDecoder().decode(await fetchBytes(entry.url, entry.sha1)))
  const { url, sha1, size } = meta.downloads.client as { url: string; sha1: string; size: number }
  return fetchBytes(url, sha1, (received) => progress(received, size))
}

async function json(url: string): Promise<unknown> {
  return JSON.parse(new TextDecoder().decode(await fetchBytes(url)))
}

async function fetchBytes(url: string, sha1?: string, progress?: (received: number) => void): Promise<Uint8Array> {
  const { hostname, protocol } = new URL(url)
  if (protocol !== "https:" || !hostname.endsWith(".mojang.com")) throw new Error(`${hostname} is not a server of Mojang`)
  const response = await fetch(url)
  if (!response.ok || !response.body) throw new Error(`${hostname} answered ${response.status}`)
  const chunks: Uint8Array[] = []
  let received = 0
  let reported = 0
  for await (const chunk of response.body) {
    chunks.push(chunk)
    received += chunk.length
    if (received - reported > 1_000_000) {
      progress?.(received)
      reported = received
    }
  }
  const bytes = Buffer.concat(chunks)
  if (sha1 && createHash("sha1").update(bytes).digest("hex") !== sha1) throw new Error(`${hostname} sent a damaged file`)
  return bytes
}

export function repack(jar: Uint8Array): Uint8Array {
  const files = unzipSync(jar, { filter: ({ name }) => WANTED.test(name) })
  if (Object.keys(files).length === 0) throw new Error("the client has no block textures")
  return zipSync(files)
}
