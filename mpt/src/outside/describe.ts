import { existsSync, readdirSync, readFileSync } from "node:fs"
import { homedir } from "node:os"
import { basename, dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import type { Engine, NamedCommand } from "../engines.ts"

/** One file in `mpt/engines`. See the README there. */
export interface Description {
  /** What it is, for people. */
  about: string
  version: string
  minecraft: string
  /** MPT needs it for itself, so nobody compares servers with it. */
  internal?: boolean
  /** Whether running it means running Mojang's server, which needs the accepted EULA. */
  eula: boolean
  downloads?: { url: string; to: string; sha256?: string; sha1?: string; executable?: boolean; bytes?: number }[]
  /** Runs once after the download, in its folder. */
  prepare?: string[]
  /** `{files}` is the folder with the downloads, `{mc}` the Minecraft data, `{port}` the port it must listen on. */
  start: string[]
  /** How people run it, for benchmarks, if `start` was chosen to be ready soon. */
  benchStart?: string[]
  /** Files to write into the empty work folder. A list is joined to lines. */
  files?: Record<string, string | string[]>
  /** Writes an empty flat world in vanilla's format into the work folder, if no setting can ask for one. */
  emptyWorld?: boolean
  /** The line that says that the server accepts players. */
  ready: string
  commands?: Partial<Commands>
  /** Commands of players run beside the tick and may overtake each other, so MPT waits for the answer to each one. */
  commandsRunBeside?: boolean
  /** Holds the tick of this server, for the tests that commands cannot play. */
  plugin?: Plugin
}

export interface Plugin {
  /** The commit of the server that `downloads` was built from. The plugin is built against the same one. */
  commit: string
  /** Relative to the file with the description. `{plugin}` stands for it in `build`. */
  folder: string
  build: string[]
  /** What the build leaves in the folder. */
  file: string
}

/** Commands that differ between servers. */
export interface Commands {
  place: string
  clear: string
  gameTime: string
}

export const COMMANDS: Commands = {
  place: "setblock {pos} {state} strict",
  clear: "fill {from} {to} air strict",
  gameTime: "time query gametime",
}

export const ENGINES = fileURLToPath(new URL("../../engines", import.meta.url))
export const REPOSITORY = fileURLToPath(new URL("../../..", import.meta.url))
export const MINECRAFT = join(REPOSITORY, ".mc")

const SERVER = fileURLToPath(new URL("server.ts", import.meta.url))
const PREPARE = fileURLToPath(new URL("prepare.ts", import.meta.url))

export const nameOf = (file: string): string => basename(file, ".json")

export const readDescription = (file: string): Description => JSON.parse(readFileSync(file, "utf8")) as Description

/** Downloads live outside the repository, shared by all worktrees. */
export const filesOf = (name: string, { version }: Description): string =>
  join(process.env.MPT_CACHE ?? join(process.env.XDG_CACHE_HOME ?? join(homedir(), ".cache"), "papercut/servers"), `${name}-${version}`)

export const isDownloaded = (name: string, description: Description): boolean => !description.downloads || existsSync(filesOf(name, description))

/** The library that `plugin.build` makes. */
export const pluginFile = (file: string, plugin: Plugin): string => resolve(dirname(file), plugin.folder, plugin.file)

/** Servers that MPT starts unchanged. Without a plugin it has only ordinary commands to drive them. */
export function describedEngines(player: string[], preparePlayer: NamedCommand): Engine[] {
  if (!existsSync(ENGINES)) return []
  return readdirSync(ENGINES)
    .filter((file) => file.endsWith(".json"))
    .map((file) => resolve(ENGINES, file))
    .map((file) => {
      const description = readDescription(file)
      const { plugin, internal } = description
      const name = nameOf(file)
      const before = [{ command: ["node", PREPARE, file], doing: `${isDownloaded(name, description) ? "Checking" : "Downloading"} ${name}` }, preparePlayer]
      const engine = {
        name,
        server: ["node", SERVER, file, "{workdir}"],
        player,
        cwd: REPOSITORY,
        description: file,
        ...(internal && { internal: true }),
      }
      if (!plugin) return { ...engine, before, withoutDriver: true }
      const folder = resolve(dirname(file), plugin.folder)
      const build = { command: plugin.build.map((part) => part.replace("{plugin}", folder)), doing: `Building the driver of ${name}` }
      // A benchmark lets the server run by its own clock and needs no plugin.
      return { ...engine, before: [...before, build], measured: { before } }
    })
}
