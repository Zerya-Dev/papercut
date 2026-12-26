const MANIFEST = "https://piston-meta.mojang.com/mc/game/version_manifest_v2.json"
const CACHE = "mpt-client"
const SHA1 = "X-Sha1"

export interface ClientJar {
  bytes: Uint8Array<ArrayBuffer>
  /** From Mojang's list of versions, not of these bytes. */
  sha1: string
}

const keyOf = (version: string) => new URL(`client-${encodeURIComponent(version)}.jar`, document.baseURI).href

/** What an earlier visit downloaded. This never asks another server. */
export async function savedClient(version: string): Promise<ClientJar | undefined> {
  if (!("caches" in globalThis)) return undefined
  const response = await (await caches.open(CACHE)).match(keyOf(version))
  const sha1 = response?.headers.get(SHA1)
  return response && sha1 ? { bytes: new Uint8Array(await response.arrayBuffer()), sha1 } : undefined
}

/** Loads Minecraft's client from Mojang into this browser. Call only after the person agreed. */
export async function downloadClient(version: string, progress: (received: number, total: number) => void): Promise<ClientJar> {
  const manifest = await (await get(MANIFEST)).json() as { versions: { id: string; url: string }[] }
  const entry = manifest.versions.find(({ id }) => id === version)
  if (!entry) throw new Error(`Mojang has no version ${version}`)
  const { downloads } = await (await get(entry.url)).json() as { downloads: { client: { url: string; size: number; sha1: string } } }
  const { url, size, sha1 } = downloads.client
  const response = await get(url)
  const bytes = new Uint8Array(size)
  let received = 0
  for (const reader = response.body!.getReader(); ;) {
    const { done, value } = await reader.read()
    if (done) break
    if (received + value.length > size) throw new Error("the download is longer than Mojang says")
    bytes.set(value, received)
    received += value.length
    progress(received, size)
  }
  if (received !== size) throw new Error("the download was cut off")
  return { bytes, sha1 }
}

/** For the next visit. A browser without room for it downloads again. */
export async function saveClient(version: string, { bytes, sha1 }: ClientJar): Promise<void> {
  if (!("caches" in globalThis)) return
  await (await caches.open(CACHE)).put(keyOf(version), new Response(bytes, { headers: { [SHA1]: sha1 } })).catch(() => {})
}

async function get(url: string): Promise<Response> {
  const { hostname, protocol } = new URL(url)
  if (protocol !== "https:" || !hostname.endsWith(".mojang.com")) throw new Error(`${hostname} is not a server of Mojang`)
  const response = await fetch(url, { credentials: "omit", referrerPolicy: "no-referrer" }).catch((cause: unknown) => {
    throw new Error(`${hostname} could not be reached`, { cause })
  })
  if (!response.ok) throw new Error(`${hostname} answered ${response.status}`)
  return response
}
