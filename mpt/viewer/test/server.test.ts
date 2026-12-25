import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises"
import { request } from "node:http"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { setTimeout as wait } from "node:timers/promises"
import { strToU8, unzipSync, zipSync } from "fflate"
import { afterAll, beforeAll, expect, test } from "vitest"
import type { PacketSource } from "../shared/network.ts"
import type { RunProgress, TestRunner } from "../shared/runner.ts"
import { save } from "../fixtures/fake-runner.ts"
import { fixtureRuns, runId } from "../fixtures/runs.ts"
import { Assets, repack } from "../server/assets.ts"
import { findEditor } from "../server/editor.ts"
import { COLLECT_MS, Runs } from "../server/runs.ts"
import { startViewer, type Viewer } from "../server/start.ts"

const known = { file: "a.test.ts", name: "one" }
let folder: string
let viewer: Viewer
let port: number
let release: () => void = () => {}

const runner: TestRunner = {
  list: async () => ({ engines: ["papercut"], tests: [known] }),
  source: async (file) => `source of ${file}`,
  async *run(_request, signal): AsyncGenerator<RunProgress> {
    yield { kind: "started", test: known }
    await new Promise<void>((done) => {
      release = done
      signal.addEventListener("abort", () => done())
    })
    yield { kind: "finished", test: known, outcome: "pass" }
  },
}

let recorded: string | undefined
const packets: PacketSource = {
  network: async ({ engine, player }) => ({ state: "none", record: [engine, player ?? "nobody"] }),
  packet: async (capture, n) => (capture === "papercut/1" && n === 5 ? '{"n":5}' : undefined),
  bytes: async () => "00ff",
  records: async (engine) => engine !== "paper",
  async *record({ name, engine }, signal): AsyncGenerator<RunProgress> {
    recorded = `${name} on ${engine}`
    if (engine === "slow") await new Promise<void>((done) => signal.addEventListener("abort", () => done()))
    if (signal.aborted) recorded = "stopped"
    yield { kind: "finished", test: known, outcome: "explored" }
  },
}

beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), "mpt-viewer-"))
  await mkdir(join(folder, "runs"))
  await writeFile(join(folder, "secret.json"), "{}")
  viewer = await startViewer({ runs: join(folder, "runs"), cache: join(folder, "cache"), runner, packets, port: 0 })
  port = Number(new URL(viewer.url).port)
})

afterAll(async () => {
  await viewer.close()
  await rm(folder, { recursive: true })
})

/** `fetch` does not let a test send its own Host. */
function ask(path: string, options: { method?: string; headers?: Record<string, string>; body?: unknown } = {}): Promise<{ status: number; text: string }> {
  return new Promise((done, failed) => {
    const call = request({ host: "127.0.0.1", port, path, method: options.method ?? "GET", headers: options.headers ?? {} }, async (response) => {
      let text = ""
      for await (const chunk of response) text += chunk
      done({ status: response.statusCode!, text })
    })
    call.on("error", failed)
    call.end(options.body === undefined ? undefined : JSON.stringify(options.body))
  })
}

const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  ask(path, { method: "POST", body, headers: { "Content-Type": "application/json", Origin: `http://127.0.0.1:${port}`, ...headers } })

test("answers its own page", async () => {
  expect((await ask("/")).text).toContain("<title>")
  expect((await ask("/api/runs")).status).toBe(200)
})

test.each([
  ["a foreign Host", "/api/runs", { Host: "evil.example" }],
  ["a foreign Host for the page", "/", { Host: "evil.example" }],
  ["a Host with another port", "/api/runs", { Host: "127.0.0.1:1" }],
  ["a foreign Origin", "/api/runs", { Origin: "http://evil.example" }],
  ["an opaque Origin", "/api/runs", { Origin: "null" }],
  ["another local server", "/api/runs", { Origin: "http://127.0.0.1:1" }],
  ["another site without Origin", "/api/runs", { "Sec-Fetch-Site": "cross-site", "Sec-Fetch-Mode": "no-cors" }],
  ["another site that opens the API", "/api/runs", { "Sec-Fetch-Site": "cross-site", "Sec-Fetch-Mode": "navigate" }],
])("refuses %s", async (_name, path, headers) => {
  expect((await ask(path, { headers })).status).toBe(403)
})

test("a link on another site may open the page", async () => {
  expect((await ask("/?run=x", { headers: { "Sec-Fetch-Site": "cross-site", "Sec-Fetch-Mode": "navigate" } })).status).toBe(200)
})

test("starts nothing without the right Origin and type", async () => {
  const body = { engine: "papercut" }
  expect((await post("/api/job", body, { Origin: "http://evil.example" })).status).toBe(403)
  expect((await post("/api/job", body, { "Content-Type": "text/plain" })).status).toBe(403)
  expect((await ask("/api/job", { method: "POST", body, headers: { "Content-Type": "application/json" } })).status).toBe(403)
  expect((await ask("/api/job")).status).toBe(404)
})

test("runs only what the runner listed, one job at a time", async () => {
  expect((await post("/api/job", { engine: "rm -rf" })).status).toBe(400)
  expect((await post("/api/job", { engine: "papercut", file: "../x.test.ts" })).status).toBe(400)
  expect((await post("/api/job", { engine: "papercut", tests: [known, { ...known, name: "two" }] })).status).toBe(400)
  expect((await post("/api/job", { engine: "papercut", tests: [known] })).status).toBe(200)
  expect((await post("/api/job", { engine: "papercut" })).status).toBe(409)
  release()
  await expect.poll(async () => (await post("/api/job", { engine: "papercut" })).status).toBe(200)
  expect((await post("/api/job/stop", {})).status).toBe(200)
})

test("answers questions about packets", async () => {
  expect(JSON.parse((await ask("/api/network?file=a.test.ts&name=one&engine=papercut&player=Sam")).text)).toEqual({ state: "none", record: ["papercut", "Sam"] })
  expect((await ask("/api/network?name=one")).status).toBe(400)
  expect((await ask("/api/packet?capture=papercut/1&n=5")).text).toBe('{"n":5}')
  expect((await ask("/api/packet?capture=papercut/1&n=6")).status).toBe(404)
  expect((await ask("/api/packet-bytes?capture=papercut/1&n=5")).text).toBe("00ff")
  expect((await ask("/api/packet-bytes?capture=papercut/1&n=--hex")).status).toBe(404)
})

test("records only listed tests, as a job", async () => {
  expect((await post("/api/record", { ...known, name: "two", engine: "papercut" })).status).toBe(400)
  expect((await post("/api/record", { ...known, engine: "papercut" }, { Origin: "http://evil.example" })).status).toBe(403)
  const refused = await post("/api/record", { ...known, engine: "paper" })
  expect([refused.status, refused.text]).toEqual([400, "nothing records the packets of paper"])
  expect(recorded).toBeUndefined()
  await expect.poll(async () => (await post("/api/record", { ...known, engine: "papercut" })).status).toBe(200)
  await expect.poll(() => recorded).toBe("one on papercut")
})

test("a recording ends when somebody else shows a run in its place", async () => {
  await expect.poll(async () => (await post("/api/record", { ...known, engine: "slow" })).status).toBe(200)
  await expect.poll(() => recorded).toBe("one on slow")
  viewer.show({ engine: "papercut" }, () => {}).end("done")
  await expect.poll(() => recorded).toBe("stopped")
})

test("serves the source of listed tests only", async () => {
  expect((await ask("/api/source?file=a.test.ts")).text).toBe("source of a.test.ts")
  expect((await ask("/api/source?file=/etc/passwd")).status).toBe(404)
})

test("lists runs, names what is wrong with broken ones and never leaves the folder", async () => {
  const [first] = fixtureRuns
  await save(join(folder, "runs"), first!)
  await writeFile(join(folder, "runs", "cut.json"), '{"format": 1,')
  await writeFile(join(folder, "runs", "old.json"), '{"format": 7}')
  const { checks: _, ...incomplete } = first!
  await writeFile(join(folder, "runs", "incomplete.json"), JSON.stringify(incomplete))
  await writeFile(join(folder, "runs", "ops.json"), "[]")
  const runs = JSON.parse((await ask("/api/runs")).text)
  expect(runs).toHaveLength(4)
  const find = (id: string) => runs.find((run: { id: string }) => run.id === id)
  expect(find(runId(first!))).toMatchObject({ name: "lever powers a lamp", engine: "vanilla", outcome: "recorded" })
  expect(find("cut.json").broken).toContain("not valid JSON")
  expect(find("old.json").broken).toContain("7")
  expect(find("incomplete.json").broken).toContain('"checks" is missing')
  expect((await ask(`/api/run?id=${encodeURIComponent(runId(first!))}`)).status).toBe(200)
  expect((await ask("/api/run?id=../secret.json")).status).toBe(404)
})

test("remembers what the run before had, also in the next viewer", async () => {
  const [memory, runs] = [join(folder, "viewer.json"), join(folder, "again")]
  const first = fixtureRuns[0]!
  const write = (outcome: "pass" | "fail" | "error") => save(runs, { ...first, outcome, reason: outcome })
  const outcomes = async (list: Runs) => (await list.list()).map((run) => ("broken" in run ? [] : [run.before, run.outcome]))
  const list = new Runs(runs, memory)
  await write("pass")
  expect(await outcomes(list)).toEqual([[undefined, "pass"]])
  await write("fail")
  expect(await outcomes(list)).toEqual([["pass", "fail"]])
  list.close()
  const next = new Runs(runs, memory)
  expect(await outcomes(next)).toEqual([["pass", "fail"]])
  await write("error")
  expect(await outcomes(next)).toEqual([["fail", "error"]])
  next.close()
})

test("forgets everything when the memory has a wrong entry", async () => {
  const [memory, runs] = [join(folder, "wrong.json"), join(folder, "remembered")]
  await save(runs, fixtureRuns[0]!)
  const id = runId(fixtureRuns[0]!)
  const list = new Runs(runs, memory)
  const right = await list.list()
  list.close()
  const { version, runs: known } = JSON.parse(await readFile(memory, "utf8"))
  for (const wrong of [null, {}, { ...known[id], entry: null }, { ...known[id], entry: {} }, { ...known[id], entry: { ...known[id].entry, blocks: 1 } }]) {
    await writeFile(memory, JSON.stringify({ version, runs: { [id]: wrong } }))
    const next = new Runs(runs, memory)
    expect(await next.list()).toEqual(right)
    next.close()
  }
})

test("opens only listed tests, and only in an editor that has a window", async () => {
  expect((await post("/api/open", { file: "/etc/passwd", line: 1 })).status).toBe(404)
  const bin = join(folder, "bin")
  await mkdir(bin)
  for (const name of ["vim", "zed"]) await writeFile(join(bin, name), `#!/bin/sh\necho "$@" > ${join(folder, name)}\n`, { mode: 0o755 })
  expect(findEditor({ PATH: join(folder, "none"), EDITOR: "code" })).toBeUndefined()
  const editor = findEditor({ PATH: `${bin}:/bin:/usr/bin`, EDITOR: "vim" })!
  expect(editor.name).toBe("Zed")
  await editor.open("/some/a.test.ts", 12)
  await expect.poll(() => readFile(join(folder, "zed"), "utf8").catch(() => "")).toBe("/some/a.test.ts:12\n")
  await editor.open("/some/a.test.ts", -5)
  await expect.poll(() => readFile(join(folder, "zed"), "utf8")).toBe("/some/a.test.ts:1\n")
})

test("tells about a file that never stops changing", async ({ signal }) => {
  const path = join(folder, "runs", "busy.json")
  const listening = new AbortController()
  const events = await fetch(`${viewer.url}api/events`, { signal: listening.signal })
  const start = performance.now()
  let written = start
  let longestPause = 0
  const pause = () => (longestPause = Math.max(longestPause, performance.now() - written))
  let told = 0
  const reading = (async () => {
    for await (const chunk of events.body!) {
      if (!new TextDecoder().decode(chunk).includes('"runs"')) continue
      // On a busy machine the file rests for a while by itself, and then being told proves nothing.
      if (pause() < COLLECT_MS / 2) told++
      longestPause = 0
    }
  })().catch(() => {})
  while (told < 3 && !signal.aborted) {
    await writeFile(path, "[]")
    pause()
    written = performance.now()
    await wait(5)
  }
  expect(told).toBeGreaterThanOrEqual(3)
  expect(performance.now() - start).toBeGreaterThan(2 * COLLECT_MS)
  listening.abort()
  await reading
  await rm(path)
})

test("textures stay missing until somebody agrees", async () => {
  expect(JSON.parse((await ask("/api/assets?version=26.4.1")).text)).toEqual({ state: "missing" })
  expect((await ask("/api/assets.zip?version=26.4.1")).status).toBe(404)
  expect(JSON.parse((await ask("/api/assets?version=../../x")).text).state).toBe("failed")
})

test("uses local textures of the same version without asking", async () => {
  const minecraft = join(folder, ".mc")
  await mkdir(join(minecraft, "src/assets/minecraft/textures/block"), { recursive: true })
  await writeFile(join(minecraft, "src/version.json"), '{ "id": "26.4.1" }')
  const assets = new Assets({ minecraft, cache: join(folder, "none") }, () => {})
  expect(await assets.status("26.4.1")).toEqual({ state: "missing" })
  await writeFile(join(minecraft, "src/assets/minecraft/textures/block/stone.png"), "x")
  expect(await assets.status("26.4.1")).toEqual({ state: "ready", source: "local" })
  expect(Object.keys(unzipSync(assets.pack("26.4.1")!))).toEqual(["assets/minecraft/textures/block/stone.png"])
  expect(await assets.status("26.4")).toEqual({ state: "missing" })
})

test("keeps only block models and textures of the client", () => {
  const files = ["assets/minecraft/blockstates/x.json", "assets/minecraft/textures/block/x.png", "assets/minecraft/textures/gui/x.png", "net/x.class"]
  const jar = zipSync(Object.fromEntries(files.map((name) => [name, strToU8("x")])))
  expect(Object.keys(unzipSync(repack(jar)))).toEqual(files.slice(0, 2))
})
