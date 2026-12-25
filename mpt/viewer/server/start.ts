import { existsSync } from "node:fs"
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http"
import { basename, dirname, join, resolve } from "node:path"
import { createServer as createVite } from "vite"
import type { About, ServerEvent, Tests } from "../shared/api.ts"
import { type BenchRunner, type BenchWish, ROUNDS, SCENE } from "../shared/bench.ts"
import { sameTest } from "../shared/job.ts"
import { type Network, type NetworkRequest, type PacketSource, RECORDED } from "../shared/network.ts"
import type { JobRequest, RunRequest, TestList, TestRef, TestRunner } from "../shared/runner.ts"
import { Assets } from "./assets.ts"
import { Benches } from "./benches.ts"
import { commitOf } from "./commit.ts"
import { findEditor } from "./editor.ts"
import { refusal, secure } from "./guard.ts"
import { Jobs, type ShownJob } from "./jobs.ts"
import { Runs } from "./runs.ts"
import { Terrain } from "./terrain.ts"

export interface ViewerOptions {
  /** The folder with run files, or the `.mpt` folder that has them in `runs`. It is created when it does not exist. */
  runs: string
  /** Lets the page list tests and run them. Without it the page only shows run files. */
  runner?: TestRunner
  /** Lets the page measure servers. Without it the page only shows finished benchmarks. */
  benches?: BenchRunner
  /** Lets the page show the packets of a test. */
  packets?: PacketSource
  /** Tried first, then the ports after it, so that saved links usually keep working. 0 takes any free port. */
  port?: number
  /** A folder like `.mc`. By default the nearest one above the runs folder. */
  minecraft?: string
  /** Where downloaded textures are kept, by default `~/.cache/mpt`. */
  cache?: string
  /** What the files of tests are relative to. */
  project?: string
}

export interface Viewer {
  url: string
  /** Shows a run that somebody else started, in the place of the current one. `stop` is the page's stop button. */
  show(request: RunRequest, stop: () => void): ShownJob
  close(): Promise<void>
}

const HOME = resolve(import.meta.dirname, "..")
/** How a benchmark is judged is written down only once. */
const BENCH = resolve(HOME, "../src/bench")
const DEFAULT_PORT = 26410
const PORTS_TRIED = 20
/** Enough for the names of all tests. */
const MAX_BODY = 1_000_000

export async function startViewer(options: ViewerOptions): Promise<Viewer> {
  const given = resolve(options.runs)
  const isHome = basename(given) === ".mpt"
  const folder = isHome ? join(given, "runs") : given
  const minecraft = options.minecraft ?? nearest(folder, ".mc")
  const pages = new Set<ServerResponse>()
  const send = (event: ServerEvent) => {
    for (const page of pages) page.write(`data: ${JSON.stringify(event)}\n\n`)
  }

  const runs = new Runs(folder, isHome ? join(given, "viewer.json") : undefined)
  const terrain = new Terrain(join(isHome ? given : folder, "terrain"))
  const assets = new Assets(
    { ...(minecraft && { minecraft }), ...(options.cache && { cache: options.cache }) },
    (version, status) => send({ kind: "assets", version, status }),
  )
  const jobs = new Jobs(options.runner, send)
  const benches = new Benches(isHome ? join(given, "bench") : undefined, options.benches, jobs, send)
  let listed: TestList | undefined
  const editor = options.project === undefined ? undefined : findEditor()

  const vite = await createVite({
    root: HOME,
    configFile: false,
    appType: "spa",
    logLevel: "warn",
    clearScreen: false,
    server: { middlewareMode: true, hmr: false, ws: false, watch: null, fs: { allow: [HOME, BENCH] } },
    optimizeDeps: { include: ["deepslate", "fflate", "gl-matrix"] },
  })

  /** Asked again each time, because people commit while the viewer is open. */
  let looking: Promise<About> | undefined
  function about(): Promise<About> {
    return looking ??= aboutCode(HOME, folder).then((code) => ({ ...code, ...(editor && { editor: editor.name }) })).finally(() => (looking = undefined))
  }

  let listing: Promise<Tests> | undefined
  function tests(): Promise<Tests> {
    return listing ??= listTests().finally(() => (listing = undefined))
  }

  async function listTests(): Promise<Tests> {
    if (!options.runner) return { runner: false }
    try {
      listed = await options.runner.list()
      return { runner: true, ...listed }
    } catch (error) {
      return { runner: false, error: error instanceof Error ? error.message : String(error) }
    }
  }

  const busy = () => (benches.current?.status === "running" ? "a benchmark is still going" : "another run is still going")

  async function api(request: IncomingMessage, response: ServerResponse, url: URL) {
    const query = (name: string) => url.searchParams.get(name) ?? ""
    switch (`${request.method} ${url.pathname}`) {
      case "GET /api/runs":
        return json(response, await runs.list())
      case "GET /api/run": {
        const text = await runs.read(query("id"))
        return text === undefined ? fail(response, 404, "no such run") : reply(response, "application/json", text)
      }
      case "GET /api/terrain":
        return json(response, await terrain.list())
      case "GET /api/terrain-file": {
        const text = await terrain.read(query("id"))
        return text === undefined ? fail(response, 404, "no such chunk") : reply(response, "application/json", text)
      }
      case "GET /api/tests":
        return json(response, await tests())
      case "GET /api/source": {
        const file = query("file")
        if (!listed) await tests()
        if (!options.runner || !listed?.tests.some((test) => test.file === file)) return fail(response, 404, "no such test file")
        return reply(response, "text/plain; charset=utf-8", await options.runner.source(file))
      }
      case "GET /api/about":
        return json(response, await about())
      case "POST /api/open": {
        const { file, line } = await body(request) as { file?: unknown; line?: unknown }
        if (!listed) await tests()
        if (!editor || !listed?.tests.some((test) => test.file === file)) return fail(response, 404, "no such test file, or no editor to open it")
        await editor.open(resolve(options.project!, file as string), line)
        return json(response, {})
      }
      case "GET /api/network": {
        const wanted = networkRequest(Object.fromEntries(url.searchParams))
        if (!wanted) return fail(response, 400, "file, name or engine is missing")
        return json(response, options.packets ? await options.packets.network(wanted) : { state: "none", record: [] } satisfies Network)
      }
      case "GET /api/packet": {
        const packet = await options.packets?.packet(query("capture"), Number(query("n")))
        return packet === undefined ? fail(response, 404, "no such packet") : reply(response, "application/json", packet)
      }
      case "GET /api/packet-bytes":
        if (!options.packets || !/^\d{1,9}$/.test(query("n"))) return fail(response, 404, "no such packet")
        return reply(response, "text/plain; charset=utf-8", await options.packets.bytes(query("capture"), Number(query("n"))))
      case "GET /api/assets":
        return json(response, await assets.status(query("version")))
      case "GET /api/assets.zip": {
        await assets.status(query("version"))
        const pack = assets.pack(query("version"))
        return pack ? reply(response, "application/zip", pack) : fail(response, 404, "no textures")
      }
      case "GET /api/events":
        response.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store" })
        for (const event of [...jobs.news(), { kind: "bench", job: benches.current } satisfies ServerEvent]) response.write(`data: ${JSON.stringify(event)}\n\n`)
        pages.add(response)
        response.on("close", () => pages.delete(response))
        return
      case "POST /api/assets/download": {
        const { version } = await body(request) as { version?: unknown }
        if (typeof version !== "string") return fail(response, 400, "version is missing")
        void assets.download(version)
        return json(response, {})
      }
      case "POST /api/job": {
        const wanted = jobRequest(await body(request))
        await tests()
        if (!options.runner || !listed) return fail(response, 404, "this viewer cannot run tests")
        if (!wanted || ![wanted.engine, ...(wanted.more ?? [])].every((engine) => allowed({ ...wanted, engine }, listed!))) return fail(response, 400, "no such engine or test")
        return jobs.start(wanted, listed.tests.filter((test) => covers(wanted, test))) ? json(response, {}) : fail(response, 409, busy())
      }
      case "GET /api/benches":
        return json(response, await benches.list())
      case "GET /api/bench": {
        const text = await benches.read(query("id"))
        return text === undefined ? fail(response, 404, "no such benchmark") : reply(response, "application/json", text)
      }
      case "POST /api/bench": {
        const wanted = benchWish(await body(request))
        await tests()
        if (!options.benches) return fail(response, 404, "this viewer cannot measure servers")
        const isKnown = wanted === "continue" || (wanted
          && wanted.engines.every((name) => Object.hasOwn(options.benches!.needs(), name))
          && wanted.scenes.every((name) => name.startsWith(SCENE) && listed?.tests.some((test) => test.name === name)))
        if (!wanted || !isKnown) return fail(response, 400, "no such server or scene")
        if (!benches.start(wanted)) return fail(response, 409, busy())
        return json(response, {})
      }
      case "POST /api/bench/stop":
        await body(request)
        benches.stop()
        return json(response, {})
      case "POST /api/record": {
        const wanted = networkRequest(await body(request) as Record<string, unknown>)
        await tests()
        const { packets } = options
        if (!packets || !wanted || !listed?.tests.some((test) => sameTest(test, wanted))) return fail(response, 400, "no such test, or nothing records packets")
        if (!await packets.records(wanted.engine)) return fail(response, 400, `nothing records the packets of ${wanted.engine}`)
        const { file, name, engine } = wanted
        const started = jobs.record({ engine: `${engine.replace(RECORDED, "")}${RECORDED}`, file, name }, [wanted], (signal) => packets.record(wanted, signal))
        return started ? json(response, {}) : fail(response, 409, busy())
      }
      case "POST /api/job/stop":
        await body(request)
        jobs.stop()
        return json(response, {})
      default:
        return fail(response, 404, "no such address")
    }
  }

  const server = createServer((request, response) => {
    secure(response)
    const refused = refusal(request, portOf(server))
    if (refused) return fail(response, 403, refused)
    const url = new URL(request.url ?? "/", "http://viewer")
    if (!url.pathname.startsWith("/api/")) return vite.middlewares(request, response)
    api(request, response, url).catch((error: unknown) => {
      if (response.headersSent) response.destroy()
      else fail(response, error instanceof BadBody ? 400 : 500, error instanceof Error ? error.message : String(error))
    })
  })

  await runs.watch(() => send({ kind: "runs" }))
  await benches.watch()
  if (isHome) await terrain.watch(() => send({ kind: "terrain" }))
  await listen(server, options.port ?? DEFAULT_PORT)
  return {
    url: `http://127.0.0.1:${portOf(server)}/`,
    show: (request, stop) => jobs.show(request, stop),
    async close() {
      jobs.stop()
      benches.close()
      runs.close()
      terrain.close()
      server.closeAllConnections()
      await new Promise((done) => server.close(done))
      await vite.close()
    },
  }
}

async function aboutCode(viewer: string, folder: string): Promise<About> {
  const [commit, runs] = await Promise.all([commitOf(viewer), commitOf(folder)])
  return { ...(commit && { commit }), ...(runs && runs.hash !== commit?.hash && { runs }) }
}

class BadBody extends Error {}

async function body(request: IncomingMessage): Promise<unknown> {
  let text = ""
  for await (const chunk of request.setEncoding("utf8")) {
    text += chunk
    if (text.length > MAX_BODY) throw new BadBody("the body is too long")
  }
  try {
    return JSON.parse(text) ?? {}
  } catch {
    throw new BadBody("the body is not JSON")
  }
}

function jobRequest(value: unknown): JobRequest | undefined {
  const wanted = runRequest(value)
  const { more } = value as { more?: unknown }
  if (!wanted || more === undefined) return wanted
  return Array.isArray(more) && more.every((name) => typeof name === "string") ? { ...wanted, more } : undefined
}

function benchWish(value: unknown): BenchWish | "continue" | undefined {
  if (value === "continue") return value
  const { engines, scenes, rounds } = value as Record<string, unknown>
  const areNames = (list: unknown): list is string[] => Array.isArray(list) && list.length > 0 && list.every((name) => typeof name === "string") && new Set(list).size === list.length
  return areNames(engines) && areNames(scenes) && ROUNDS.some((each) => each === rounds) ? { engines, scenes, rounds: rounds as number } : undefined
}

function runRequest(value: unknown): RunRequest | undefined {
  const { engine, file, name, tests } = value as Record<string, unknown>
  const text = (field: unknown) => field === undefined || typeof field === "string"
  if (typeof engine !== "string" || !text(file) || !text(name) || (name !== undefined && file === undefined)) return undefined
  if (tests !== undefined) {
    if (!Array.isArray(tests) || tests.length === 0 || !tests.every((test) => typeof test?.file === "string" && typeof test?.name === "string")) return undefined
    return { engine, tests: (tests as TestRef[]).map(({ file, name }) => ({ file, name })) }
  }
  return { engine, ...(file !== undefined && { file: file as string }), ...(name !== undefined && { name: name as string }) }
}

function networkRequest({ file, name, engine, player }: Record<string, unknown>): NetworkRequest | undefined {
  if (typeof file !== "string" || typeof name !== "string" || typeof engine !== "string") return undefined
  return { file, name, engine, ...(typeof player === "string" && player !== "" && { player }) }
}

/** Only what the runner itself listed may reach it from the page. */
function allowed({ engine, file, name, tests: chosen }: RunRequest, { engines, tests }: TestList): boolean {
  if (!engines.includes(engine)) return false
  if (chosen) return chosen.every((each) => tests.some((test) => sameTest(test, each)))
  return file === undefined || tests.some((test) => covers({ engine, file, ...(name !== undefined && { name }) }, test))
}

function covers({ file, name, tests }: RunRequest, test: TestRef): boolean {
  if (tests) return tests.some((each) => sameTest(each, test))
  return (file === undefined || test.file === file) && (name === undefined || test.name === name)
}

function json(response: ServerResponse, value: unknown) {
  reply(response, "application/json", JSON.stringify(value))
}

function reply(response: ServerResponse, type: string, content: string | Uint8Array) {
  response.writeHead(200, { "Content-Type": type, "Cache-Control": "no-store" }).end(content)
}

function fail(response: ServerResponse, status: number, message: string) {
  response.writeHead(status, { "Content-Type": "text/plain; charset=utf-8" }).end(message)
}

function portOf(server: Server): number {
  const address = server.address()
  return typeof address === "object" && address ? address.port : 0
}

async function listen(server: Server, first: number): Promise<void> {
  const last = first === 0 ? 0 : first + PORTS_TRIED
  for (let port = first; ; port++) {
    try {
      return await new Promise<void>((done, failed) => {
        server.once("error", failed)
        server.listen(port, "127.0.0.1", () => {
          server.off("error", failed)
          done()
        })
      })
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EADDRINUSE" || port >= last) throw error
    }
  }
}

function nearest(from: string, name: string): string | undefined {
  for (let folder = from; ; folder = dirname(folder)) {
    if (existsSync(join(folder, name))) return join(folder, name)
    if (folder === dirname(folder)) return undefined
  }
}
