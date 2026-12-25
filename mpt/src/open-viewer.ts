import { existsSync } from "node:fs"
import { basename, dirname, join, resolve } from "node:path"
import { pathToFileURL } from "node:url"
import type { BenchRunner } from "./bench/runner.ts"
import type { Captures } from "./captures.ts"
import { Failure } from "./failure.ts"
import { projectOf } from "./files.ts"
import { PACKAGE } from "./paths.ts"
import type { Runner } from "./runner.ts"
import { EXTENSIONS } from "./schematic/load.ts"

/** What mpt/viewer offers. It is loaded only here, so nothing else needs its dependencies. */
interface ViewerModule {
  startViewer(options: { runs: string; runner?: Runner; benches?: BenchRunner; packets?: Captures; project?: string }): Promise<{ url: string }>
}

/** Shows a folder with runs, a schematic file or a chunk that `mpt worldgen` saved. */
export async function view(target?: string): Promise<undefined> {
  const entry = join(PACKAGE, "viewer/server/start.ts")
  if (!existsSync(entry)) throw new Failure("error", "the viewer is missing from mpt/viewer")
  const { startViewer } = (await import(pathToFileURL(entry).href)) as ViewerModule
  if (target && EXTENSIONS.test(target)) {
    const { writePicture } = await import("./schematic/client.ts")
    const { runs, run } = writePicture(resolve(target))
    const { url } = await startViewer({ runs })
    console.log(`viewer: ${url}?run=${run}`)
    return
  }
  const { Runner } = await import("./runner.ts")
  const { Captures } = await import("./captures.ts")
  const { BenchRunner } = await import("./bench/runner.ts")
  const chunk = target && /\.json$/.test(target) ? resolve(target) : undefined
  if (chunk && (!existsSync(chunk) || basename(dirname(chunk)) !== "terrain")) throw new Failure("error", `${target} is not a chunk in the folder .mpt/terrain`)
  const runs = chunk ? dirname(dirname(chunk)) : resolve(target ?? join(projectOf(process.cwd()), ".mpt"))
  const runner = new Runner()
  const { url } = await startViewer({ runs, runner, benches: new BenchRunner(), packets: new Captures(), project: runner.project })
  console.log(`viewer: ${url}${chunk ? `terrain.html?chunk=${encodeURIComponent(basename(chunk))}` : ""}`)
}
