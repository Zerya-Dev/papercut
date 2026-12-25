import type { BenchFile } from "../../src/bench/result.ts"
import type { SavedTerrain } from "../../src/worldgen/saved.ts"
import type { About, AssetStatus, RunEntry, ServerEvent, Tests } from "../shared/api.ts"
import type { Benches, BenchWish } from "../shared/bench.ts"
import type { Network, NetworkRequest } from "../shared/network.ts"
import type { JobRequest } from "../shared/runner.ts"
import type { TerrainEntry } from "../shared/terrain.ts"

async function get(path: string, query: Record<string, string> = {}): Promise<Response> {
  const response = await fetch(`${path}?${new URLSearchParams(query)}`)
  if (!response.ok) throw new Error(await response.text())
  return response
}

async function post(path: string, body: unknown): Promise<void> {
  const response = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
  if (!response.ok) throw new Error(await response.text())
}

export const client = {
  runs: async (): Promise<RunEntry[]> => (await get("/api/runs")).json(),
  run: async (id: string): Promise<string> => (await get("/api/run", { id })).text(),
  terrain: async (): Promise<TerrainEntry[]> => (await get("/api/terrain")).json(),
  chunk: async (id: string): Promise<SavedTerrain> => (await get("/api/terrain-file", { id })).json(),
  tests: async (): Promise<Tests> => (await get("/api/tests")).json(),
  source: async (file: string): Promise<string> => (await get("/api/source", { file })).text(),
  about: async (): Promise<About> => (await get("/api/about")).json(),
  openInEditor: (file: string, line: number) => post("/api/open", { file, line }),
  assets: async (version: string): Promise<AssetStatus> => (await get("/api/assets", { version })).json(),
  assetPack: async (version: string): Promise<Uint8Array> => new Uint8Array(await (await get("/api/assets.zip", { version })).arrayBuffer()),
  downloadAssets: (version: string) => post("/api/assets/download", { version }),
  network: async (request: NetworkRequest): Promise<Network> => (await get("/api/network", { ...request })).json(),
  packet: async (capture: string, n: number): Promise<unknown> => (await get("/api/packet", { capture, n: String(n) })).json(),
  packetBytes: async (capture: string, n: number): Promise<string> => (await get("/api/packet-bytes", { capture, n: String(n) })).text(),
  record: (request: NetworkRequest) => post("/api/record", request),
  start: (request: JobRequest) => post("/api/job", request),
  stop: () => post("/api/job/stop", {}),
  benches: async (): Promise<Benches> => (await get("/api/benches")).json(),
  bench: async (id: string): Promise<BenchFile> => (await get("/api/bench", { id })).json(),
  startBench: (wish: BenchWish | "continue") => post("/api/bench", wish),
  stopBench: () => post("/api/bench/stop", {}),

  /**
   * The browser connects again by itself when the server comes back. A hidden page lets go of its connection, because a
   * browser allows only six to one server, and the seventh open tab would wait forever.
   */
  listen(received: (event: ServerEvent) => void, connected: (yes: boolean) => void) {
    let events: EventSource | undefined
    const close = () => {
      events?.close()
      events = undefined
    }
    const follow = () => {
      if (document.hidden) return close()
      if (events) return
      events = new EventSource("/api/events")
      events.onopen = () => connected(true)
      events.onerror = () => connected(false)
      events.onmessage = ({ data }) => received(JSON.parse(data))
    }
    document.addEventListener("visibilitychange", follow)
    addEventListener("pagehide", close)
    addEventListener("pageshow", follow)
    follow()
  },
}
