import { accessSync, constants, existsSync } from "node:fs"
import { delimiter, join, resolve } from "node:path"
import { type Engine, lacking, PLAYER } from "./engines.ts"
import { isBuilt } from "./java/build.ts"
import { isEulaAccepted } from "./java/eula.ts"
import { isDownloaded, MINECRAFT, pluginFile, readDescription, REPOSITORY } from "./outside/describe.ts"

/** What stands between a server and its first test, in words for people. */
export interface Need {
  state: "ready" | "prepares" | "impossible"
  text: string
}

export function needOf(engine: Engine): Need {
  const why = obstacle(engine)
  if (why) return { state: "impossible", text: why }
  const first = preparations(engine)
  if (first.length > 0) return { state: "prepares", text: `First it ${inWords(first)}.` }
  return { state: "ready", text: engine.build ? "Ready. It is built again if its code changed." : "Ready." }
}

function obstacle(engine: Engine): string | undefined {
  const missing = lacking(engine)
  if (missing) return `${missing} does not exist${engine.hint ? `: ${engine.hint}` : "."}`
  if (engine.player === PLAYER) {
    if (!existsSync(join(MINECRAFT, "server.jar"))) return "Minecraft's files are missing. Run in a terminal: just setup"
    if (!isInstalled("java")) return "Java is not installed. The test players need version 25."
  }
  const description = engine.description === undefined ? undefined : readDescription(engine.description)
  if ((description?.eula || isVanilla(engine)) && !isEulaAccepted()) return "The owner of this machine has not accepted the Minecraft EULA yet, see mpt/java/README.md."
  const tool = (engine.before ?? []).map((step) => programOf(Array.isArray(step) ? step : step.command)).find((program) => !isInstalled(program, engine.cwd))
  return tool && `${tool} is not installed${tool === "cargo" ? ". It comes with Rust, see https://rustup.rs" : "."}`
}

function preparations(engine: Engine): string[] {
  const { name, description: file, cwd, build, server } = engine
  const description = file === undefined ? undefined : readDescription(file)
  const isDriverMissing = isVanilla(engine) ? !isBuilt("driver") : description?.plugin && !existsSync(pluginFile(file!, description.plugin))
  const sizes = description?.downloads?.map(({ bytes }) => bytes) ?? []
  const size = sizes.reduce<number>((sum, bytes) => sum + (bytes ?? NaN), 0)
  return [
    description && !isDownloaded(name, description) && `downloads the server${Number.isNaN(size) ? "" : `, ${Math.round(size / 1e6)} MB`}`,
    build && server[0]!.includes("/") && !existsSync(resolve(cwd, server[0]!)) && "builds the server",
    engine.player === PLAYER && !isBuilt("player") && "builds the test players",
    isDriverMissing && (description ? "builds its driver, which takes some minutes and needs the internet" : "builds its driver"),
  ].filter((step) => typeof step === "string")
}

const isVanilla = ({ reference, player, cwd }: Engine): boolean => reference === true && player === PLAYER && cwd === REPOSITORY

const inWords = (list: readonly string[]): string => (list.length < 2 ? list.join() : `${list.slice(0, -1).join(", ")} and ${list.at(-1)}`)

/** What `env -C folder NAME=value program` starts in the end. */
function programOf([program, ...rest]: string[]): string {
  if (program !== "env") return program!
  const isOwn = (part: string, index: number) => part === "-C" || rest[index - 1] === "-C" || part.includes("=")
  return rest.find((part, index) => !isOwn(part, index)) ?? program
}

function isInstalled(program: string, cwd = "."): boolean {
  const places = program.includes("/") ? [resolve(cwd, program)] : (process.env.PATH ?? "").split(delimiter).map((folder) => join(folder, program))
  return places.some((path) => {
    try {
      accessSync(path, constants.X_OK)
      return true
    } catch {
      return false
    }
  })
}

const REASONS: [RegExp, string][] = [
  [/could not resolve|failed to resolve|name resolution|network failure|ENOTFOUND|EAI_AGAIN|ECONNREFUSED|could not connect|connection (?:refused|timed out|reset)|operation timed out/i,
    "It needs the internet and could not reach it. Check the connection, then run it again."],
  [/is not the build ".*" that .* pins/, 'There is a newer build of this server now, and MPT knows only the older one. How to change that is in mpt/engines/README.md, "Pinned builds".'],
  [/EULA is not accepted/, "The owner of this machine has not accepted the Minecraft EULA yet, see mpt/java/README.md."],
  [/no space left on device/i, "The disk is full. Make some room, then run it again."],
  [/could not compile|error\[E\d+\]/, "Its code does not compile. The output says where."],
]

/** One plain sentence for what failed and one for what to do. */
export function explain(doing: string, output: string, effect = "no test ran"): string {
  const missing = /(?:^|\s)([\w./-]+): (?:command not found|No such file or directory)/m.exec(output)?.[1]
  const advice = REASONS.find(([pattern]) => pattern.test(output))?.[1]
    ?? (missing ? `The program ${missing} is not installed. Install it, then run it again.` : "The output says why.")
  return `${doing} failed, so ${effect}. ${advice}`
}
