import { type ChildProcess, spawn } from "node:child_process"
import { once } from "node:events"
import { cpSync, globSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { setTimeout as sleep } from "node:timers/promises"
import { fileURLToPath } from "node:url"
import type { RunFile } from "../protocol.ts"
import { type FakeOptions, fakeEngine } from "./engine.ts"
import type { Behaviour } from "./world.ts"

const CLI = fileURLToPath(new URL("../cli.ts", import.meta.url))
// Not the real tests: the fakes know only these scenes, and a new test must not break the tests of the runner.
const SCENES = fileURLToPath(new URL("../../fixtures", import.meta.url))
const folders: string[] = []

export function removeProjects(): void {
  for (const folder of folders) rmSync(folder, { recursive: true, force: true })
}

/** The source of a test that presses a lever. */
export const press = (name: string, after = "") => `test("${name}", async ({ scene, player, step }) => {
  await scene.place({ "0 0 0": "stone", "0 1 0": "lever[face=floor]" }); await player.use("0 1 0"); await step(2)${after} })`

export interface Output {
  code: number | null
  text: string
}

/** A folder with scenes and fake engines, as if it were another worktree. */
export class Project {
  readonly folder = mkdtempSync(join(tmpdir(), "mpt-test-"))
  blockLimit = "10000"
  /** Each one has a server and test players of its own. */
  workers = 1
  /** Options for every Node process, for example for its memory. */
  nodeOptions = ""
  readonly #engines: Record<string, unknown> = {}

  constructor(scenes: "scenes" | "empty" = "scenes") {
    folders.push(this.folder)
    mkdirSync(join(this.folder, "tests"))
    mkdirSync(join(this.folder, ".git"))
    if (scenes === "scenes") cpSync(SCENES, join(this.folder, "tests"), { recursive: true })
    this.engine("reference", "correct", { reference: true })
    for (const name of ["correct", "nothing", "static", "wrong", "late", "crash", "hang"] as const) this.engine(name, name)
  }

  engine(name: string, behaviour: Behaviour, options: FakeOptions = {}): void {
    this.#engines[name] = fakeEngine(behaviour, { marker: this.folder, ...options })
    writeFileSync(join(this.folder, "engines.json"), JSON.stringify(this.#engines))
  }

  write(name: string, body: string): string {
    const path = join(this.folder, "tests", name)
    writeFileSync(path, `import { test } from "mpt"\n${body}\n`)
    return path
  }

  /** Recording takes seconds, so tests of something else use what another project has recorded. */
  takeResults(from: Project): void {
    for (const name of globSync("*.expected", { cwd: join(from.folder, "tests") })) cpSync(join(from.folder, "tests", name), join(this.folder, "tests", name))
  }

  read = (name: string): string => readFileSync(join(this.folder, "tests", name), "utf8")

  runs(): RunFile[] {
    return globSync(join(this.folder, ".mpt/runs/**/*.json")).map((path) => JSON.parse(readFileSync(path, "utf8")) as RunFile)
  }

  spawn(...args: string[]): ChildProcess {
    const needsFolder = ["test", "record", "watch"].includes(args[0]!) && !args.includes("--dir")
    return this.#node([CLI, ...args, ...(needsFolder ? ["--dir", "tests"] : [])])
  }

  #node(args: string[]): ChildProcess {
    const inherited = Object.entries(process.env).filter(([name]) => !/^(VITEST|MPT_|TEST$|NODE_ENV$|NODE_V8)/.test(name))
    return spawn(process.execPath, args, {
      cwd: this.folder,
      env: { ...Object.fromEntries(inherited), MPT_ENGINES: "engines.json", MPT_WORKERS: String(this.workers), MPT_BUSY_PROCESSES: "1", MPT_BLOCK_LIMIT: this.blockLimit, ...(this.nodeOptions && { NODE_OPTIONS: this.nodeOptions }) },
      stdio: ["ignore", "pipe", "pipe"],
    })
  }

  mpt = (...args: string[]) => this.#output(this.spawn(...args))

  /** Runs a module that gets `Runner`, in a process of its own like the viewer. */
  script(source: string): Promise<Output> {
    const imports = `const { Runner } = await import(${JSON.stringify(new URL("../runner.ts", import.meta.url).href)})\n`
    return this.#output(this.#node(["--input-type=module", "-e", imports + source]))
  }

  async #output(child: ChildProcess): Promise<Output> {
    let text = ""
    for (const stream of [child.stdout!, child.stderr!]) stream.setEncoding("utf8").on("data", (chunk: string) => (text += chunk))
    const [code] = (await once(child, "close")) as [number | null]
    return { code, text }
  }

  processes(): string[] {
    return readdirSync("/proc").filter((pid) => {
      try {
        return /^\d+$/.test(pid) && readFileSync(`/proc/${pid}/cmdline`, "utf8").includes(this.folder)
      } catch {
        return false
      }
    })
  }
}

/** Waits long, because only a test that fails anyway waits to the end. */
export async function until(condition: () => boolean): Promise<boolean> {
  for (const deadline = Date.now() + 90_000; Date.now() < deadline; await sleep(50)) if (condition()) return true
  return condition()
}
