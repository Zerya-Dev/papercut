import { spawn } from "node:child_process"
import { createHash, randomUUID } from "node:crypto"
import { accessSync, constants, cpSync, existsSync, globSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, statSync, utimesSync, writeFileSync, writeSync } from "node:fs"
import { setGlobalProxyFromEnv } from "node:http"
import { basename, delimiter, dirname, join, relative, resolve } from "node:path"
import { setTimeout as sleep } from "node:timers/promises"
import { fileURLToPath } from "node:url"
import { Failure } from "../failure.ts"

const MPT = fileURLToPath(new URL("../..", import.meta.url))
export const REPOSITORY = dirname(resolve(MPT))
const MINECRAFT = join(REPOSITORY, ".mc")
const JAVA = join(MPT, "java")
const BUILD = process.env.MPT_JAVA_BUILD ? resolve(process.env.MPT_JAVA_BUILD) : join(JAVA, "build")
const PROXY = join(MPT, "proxy")
const LOCK = join(BUILD, "locked")
const LOG_SETTINGS = join(JAVA, "shared/log4j2.xml")
const KEPT_BUILDS = 2

const HEARTBEAT = 1_000
/** Whoever builds may be killed, and then nobody unlocks. */
const DEAD_AFTER = 10_000
/** What a killed build left. Nobody can tell it from one that stands still. */
const ABANDONED_AFTER = 3_600_000

export type Part = "game" | "driver" | "player" | "generator" | "proxy" | "proxy-check"

const FOLDERS: Partial<Record<Part, string>> = { proxy: PROXY, "proxy-check": join(PROXY, "test") }
/** Parts that are compiled against another one. */
const NEEDED: Partial<Record<Part, Part>> = { "proxy-check": "proxy" }

/** Standard output belongs to the program that starts later. */
export const say = (message: string): void => void writeSync(2, `${message}\n`)

export const classPath = (...jars: string[]): string => jars.join(delimiter)

export interface Game {
  server: string
  libraries: string[]
}

export function minecraft(): Game {
  const server = join(MINECRAFT, "server.jar")
  if (!existsSync(server)) throw new Failure("error", `there is no ${server}. Papercut fetches it with "just setup"`)
  // The natives of other systems only make the class path longer.
  const libraries = files(join(MINECRAFT, "libraries"), "**/*.jar").filter((path) => !/osx|aarch_64/.test(basename(path)))
  return { server: realpathSync(server), libraries: libraries.map((path) => realpathSync(path)) }
}

const files = (folder: string, pattern: string): string[] =>
  existsSync(folder) ? globSync(pattern, { cwd: realpathSync(folder) }).sort().map((path) => join(realpathSync(folder), path)).filter((path) => statSync(path).isFile()) : []

const folderOf = (part: Part): string => FOLDERS[part] ?? join(JAVA, part)

const sources = (part: Part): string[] => ["src", "resources"].flatMap((folder) => files(join(folderOf(part), folder), "**/*"))

function isProgram(path: string): boolean {
  try {
    accessSync(path, constants.X_OK)
    return statSync(path).isFile()
  } catch {
    return false
  }
}

export function java(): string {
  const found = (process.env.PATH ?? "").split(delimiter).map((folder) => join(folder, "java")).find(isProgram)
  if (!found) throw new Failure("error", "no java on PATH, Java 25 is needed")
  return found
}

function fingerprint(part: Part, server: string): string {
  const digest = createHash("sha256")
  for (const path of [...files(import.meta.dirname, "*.ts").filter((path) => !path.endsWith(".test.ts")), LOG_SETTINGS, ...(NEEDED[part] ? sources(NEEDED[part]) : []), ...sources(part)]) {
    digest.update(`${relative(MPT, path)}\0`).update(readFileSync(path)).update("\0")
  }
  for (const path of [server, realpathSync(java())]) {
    const { size, mtimeMs } = statSync(path)
    digest.update(`${path} ${size} ${mtimeMs}\0`)
  }
  return digest.digest("hex").slice(0, 16)
}

/** Runs a program to its end, and shows what it wrote only if it failed. */
export function command(program: string, args: readonly string[], cwd?: string): Promise<void> {
  return new Promise((done, failed) => {
    const child = spawn(program, args, { ...(cwd && { cwd }), stdio: ["ignore", "pipe", "pipe"] })
    let output = ""
    for (const stream of [child.stdout, child.stderr]) stream.setEncoding("utf8").on("data", (text: string) => (output += text))
    child.on("error", (error) => failed(new Failure("error", `${program}: ${error.message}`)))
    child.on("close", (code) => (code === 0 ? done() : failed(new Failure("error", `${program} failed:\n${output}`))))
  })
}

export async function compile(part: Part, classes: string, target: string): Promise<string> {
  const compiled = join(target, "classes")
  const jar = join(target, `mpt-${part}.jar`)
  const code = sources(part).filter((path) => path.endsWith(".java"))
  await command("javac", ["--release", "25", "-proc:none", "-nowarn", "-cp", classes, "-d", compiled, ...code])
  const resources = join(folderOf(part), "resources")
  if (existsSync(resources)) cpSync(resources, compiled, { recursive: true })
  await command("jar", ["--create", "--file", jar, "-C", compiled, "."])
  rmSync(compiled, { recursive: true })
  return jar
}

let holds = 0
const HOLDER = randomUUID()

function isMine(): boolean {
  try {
    return readFileSync(LOCK, "utf8") === HOLDER
  } catch {
    return false
  }
}

/**
 * One build at a time on this machine. Building one part may need another, so it can be taken again inside. Who stands
 * still for long loses it without notice, so it saves work, but what is built must be right without it.
 */
export async function locked<T>(work: () => Promise<T>): Promise<T> {
  if (holds === 0) await lock()
  holds++
  const beat = setInterval(() => isMine() && utimesSync(LOCK, new Date(), new Date()), HEARTBEAT)
  try {
    return await work()
  } finally {
    clearInterval(beat)
    if (--holds === 0 && isMine()) rmSync(LOCK, { recursive: true, force: true })
  }
}

async function lock(): Promise<void> {
  mkdirSync(BUILD, { recursive: true })
  for (;;) {
    try {
      return writeFileSync(LOCK, HOLDER, { flag: "wx" })
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error
    }
    const beat = statSync(LOCK, { throwIfNoEntry: false })?.mtimeMs
    if (beat !== undefined && Date.now() - beat > DEAD_AFTER) rmSync(LOCK, { recursive: true, force: true })
    else await sleep(50)
  }
}

const ageOf = (path: string): number => Date.now() - (statSync(path, { throwIfNoEntry: false })?.mtimeMs ?? 0)

/** The first one that was finished, so that all agree if there are two. AOT caches are made for its path. */
function finished(name: string): string | undefined {
  const [first] = globSync(`${name}-*/done`, { cwd: BUILD }).map((path) => join(BUILD, path)).sort((a, b) => ageOf(b) - ageOf(a))
  return first && dirname(first)
}

/** Whether `built` would have nothing to do. */
export const isBuilt = (part: Part): boolean => finished(`${part}-${fingerprint(part, minecraft().server)}`) !== undefined

/**
 * Returns the folder with the current build. Its name begins with a hash of everything it is made of, and ends with
 * something of its own, so that two builds at once do not touch each other's files.
 */
export async function built(part: Part, assemble: (target: string, game: Game) => Promise<void>): Promise<string> {
  const game = minecraft()
  const name = `${part}-${fingerprint(part, game.server)}`
  return finished(name) ?? locked(async () => {
    const other = finished(name)
    if (other) return other
    say(`building the ${part}, this happens once per change`)
    const target = mkdtempSync(join(BUILD, `${name}-`))
    try {
      cpSync(LOG_SETTINGS, join(target, "log4j2.xml"))
      await assemble(target, game)
      writeFileSync(join(target, "done"), "")
    } catch (error) {
      rmSync(target, { recursive: true, force: true })
      throw error
    }
    removeOld(part)
    return finished(name) ?? target
  })
}

function removeOld(part: Part): void {
  const isFinished = (folder: string) => existsSync(join(folder, "done"))
  const folders = globSync(`${part}-*`, { cwd: BUILD }).map((name) => join(BUILD, name))
  const surplus = folders.filter(isFinished).sort((a, b) => ageOf(a) - ageOf(b)).slice(KEPT_BUILDS)
  const abandoned = folders.filter((folder) => !isFinished(folder) && ageOf(folder) > ABANDONED_AFTER)
  for (const folder of [...surplus, ...abandoned]) rmSync(folder, { recursive: true, force: true })
}

/** Downloads a library once. Something with another checksum never gets its final name. */
export async function download(url: string, sha256: string): Promise<string> {
  const target = join(BUILD, "deps", basename(url))
  if (existsSync(target)) return target
  say(`downloading ${basename(url)}`)
  setGlobalProxyFromEnv()
  const response = await fetch(url, { signal: AbortSignal.timeout(60_000) }).catch((error: Error) => {
    throw new Failure("error", `cannot download ${url}: ${(error.cause as Error | undefined)?.message ?? error.message}`)
  })
  if (!response.ok) throw new Failure("error", `cannot download ${url}: ${response.status}`)
  const bytes = Buffer.from(await response.arrayBuffer())
  if (createHash("sha256").update(bytes).digest("hex") !== sha256) throw new Failure("error", `wrong checksum for ${url}`)
  mkdirSync(dirname(target), { recursive: true })
  writeFileSync(`${target}.partial`, bytes)
  renameSync(`${target}.partial`, target)
  return target
}
