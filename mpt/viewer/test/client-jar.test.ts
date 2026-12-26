import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { downloadClient, savedClient, saveClient } from "../src/client-jar.ts"

const URL_OF = { list: "https://piston-meta.mojang.com/mc/game/version_manifest_v2.json", version: "https://piston-meta.mojang.com/v1/packages/1/26.4.1.json", client: "https://piston-data.mojang.com/v1/objects/abc/client.jar" }
let answers: Record<string, string>

beforeEach(() => {
  answers = {
    [URL_OF.list]: JSON.stringify({ versions: [{ id: "26.4.1", url: URL_OF.version }] }),
    [URL_OF.version]: JSON.stringify({ downloads: { client: { url: URL_OF.client, size: 3, sha1: "abc" } } }),
    [URL_OF.client]: "jar",
  }
  const saved = new Map<string, Response>()
  vi.stubGlobal("document", { baseURI: "http://127.0.0.1:1/" })
  vi.stubGlobal("caches", { open: async () => ({ match: async (key: string) => saved.get(key)?.clone(), put: async (key: string, response: Response) => void saved.set(key, response) }) })
  vi.stubGlobal("fetch", async (url: string) => (url in answers ? new Response(answers[url]) : new Response("", { status: 404 })))
})
afterEach(() => vi.unstubAllGlobals())

test("the client comes from Mojang's list, and is there on the next visit with its SHA-1", async () => {
  expect(await savedClient("26.4.1")).toBeUndefined()
  const progress: number[] = []
  const jar = await downloadClient("26.4.1", (received, total) => progress.push(received / total))
  expect([new TextDecoder().decode(jar.bytes), jar.sha1, progress.at(-1)]).toEqual(["jar", "abc", 1])
  await saveClient("26.4.1", jar)
  expect(await savedClient("26.4.1")).toEqual(jar)
  expect(await savedClient("26.4")).toBeUndefined()
})

test("nothing is taken from another server, and nothing that is cut off or too long", async () => {
  await expect(downloadClient("1.0", () => {})).rejects.toThrow("Mojang has no version 1.0")
  answers[URL_OF.client] = "ja"
  await expect(downloadClient("26.4.1", () => {})).rejects.toThrow("cut off")
  answers[URL_OF.client] = "jars"
  await expect(downloadClient("26.4.1", () => {})).rejects.toThrow("longer")
  answers[URL_OF.version] = JSON.stringify({ downloads: { client: { url: "https://example.org/client.jar", size: 3, sha1: "abc" } } })
  await expect(downloadClient("26.4.1", () => {})).rejects.toThrow("not a server of Mojang")
})
