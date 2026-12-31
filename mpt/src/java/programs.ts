import { existsSync, globSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { rm } from "node:fs/promises"
import { basename, join } from "node:path"
import { setTimeout as sleep } from "node:timers/promises"
import { PACK_FORMAT } from "../blocks.ts"
import { Failure } from "../failure.ts"
import { Supervised } from "../process.ts"
import { get, SavedWorld } from "../saved/index.ts"
import { built, classPath, command, compile, download, type Game, java, locked, minecraft, say } from "./build.ts"
import { checkEula } from "./eula.ts"

const FABRIC = "https://maven.fabricmc.net"
const LIBRARIES = {
  "net/fabricmc/fabric-loader/0.20.1/fabric-loader-0.20.1.jar": "d0c5a082e07410aaff9de7ab196aa6b4236002870f9ba3ad5c1260fcce5110ad",
  "net/fabricmc/sponge-mixin/0.17.5+mixin.0.8.7/sponge-mixin-0.17.5+mixin.0.8.7.jar": "03f0065023bfc3045d71bfb99872451d9ad5a0800a5a0dac34ab8c7d5c134f5d",
  "org/ow2/asm/asm/9.10.1/asm-9.10.1.jar": "ed825d10ab1399c8c0cb669e688cf0c8c82629b4c8399b58352b68e92ca10fcb",
  "org/ow2/asm/asm-analysis/9.10.1/asm-analysis-9.10.1.jar": "dede75a21306b65974ecd8f87114ff6970f09fb794157a4ca09ab25c888c2bfc",
  "org/ow2/asm/asm-commons/9.10.1/asm-commons-9.10.1.jar": "6d0abefb7cbf972ea16edb37ec14835372505063a45f976ab7ea889ed9497895",
  "org/ow2/asm/asm-tree/9.10.1/asm-tree-9.10.1.jar": "3dfb0d5b6a106cd40b5b250e39935fbf2f927f4477546a5369a3ac609cf0506b",
  "org/ow2/asm/asm-util/9.10.1/asm-util-9.10.1.jar": "1bb99d091fba2597dc6d51193e9bbcf0d8447e7ed96bd8f0198b18152f09655c",
}

const VANILLA_START_TIMEOUT = 120_000

const MODES = ["survival", "creative", "adventure", "spectator"]

/** Vanilla lets these settings win over what the world says, so that a world from another server would lose them. */
function keptByWorld(folder: string): { difficulty: string; mode: string } {
  try {
    const level = new SavedWorld(join(folder, "world")).read("level.dat")
    return { difficulty: get(level, "Data.difficulty_settings.difficulty", "text"), mode: MODES[get(level, "Data.GameType", "int")]! }
  } catch {
    return { difficulty: "easy", mode: "creative" }
  }
}

function serverProperties({ difficulty, mode }: { difficulty: string; mode: string }): string {
  const distance = process.env.MPT_VIEW ?? "6"
  return `server-ip=127.0.0.1
server-port=0
online-mode=false
enforce-secure-profile=false
white-list=false
gamemode=${mode}
difficulty=${difficulty}
spawn-protection=0
max-players=200
view-distance=${distance}
simulation-distance=${distance}
level-seed=0
level-type=minecraft\\:flat
generator-settings={"biome"\\:"minecraft\\:plains","layers"\\:[]}
generate-structures=false
max-tick-time=-1
pause-when-empty-seconds=-1
allow-flight=true
sync-chunk-writes=false
network-compression-threshold=${process.env.MPT_COMPRESSION ?? "-1"}
command-spam-threshold-seconds=0
chat-spam-threshold-seconds=0
`
}

/** By default the JVM prints its own warnings on stdout, where the runner expects answers. */
export const javaCommand = (build: string, ...options: string[]): string[] => [
  "java", "-Xlog:disable", "-Xlog:all=error:stderr", ...options, ...(options.some((option) => option.endsWith("GC")) ? [] : ["-XX:+UseSerialGC"]), "--enable-native-access=ALL-UNNAMED",
  "--sun-misc-unsafe-memory-access=allow", `-Dlog4j.configurationFile=${join(build, "log4j2.xml")}`,
]

const run = ([program, ...args]: string[], cwd?: string): Promise<void> => command(program!, args, cwd)

const fabric = (): Promise<string[]> =>
  Promise.all(Object.entries(LIBRARIES).map(([path, sha256]) => download(`${FABRIC}/${path}`, sha256)))

export async function gameJar(): Promise<string> {
  return join(await built("game", assembleGame), "server.jar")
}

/** The JVM checks the signature of Mojang's jar at every start, and leaves signed classes out of its AOT cache. */
async function assembleGame(target: string, { server }: Game): Promise<void> {
  const content = join(target, "content")
  mkdirSync(content)
  await command("jar", ["--extract", "--file", server], content)
  rmSync(join(content, "META-INF"), { recursive: true })
  await command("jar", ["--create", "--no-compress", "--no-manifest", "--file", join(target, "server.jar"), "-C", content, "."])
  // Thousands of files, and meanwhile the lock has to show signs of life.
  await rm(content, { recursive: true })
}

async function assembleDriver(target: string, { server, libraries }: Game): Promise<void> {
  const jars = await fabric()
  const [extras] = await unpack(jars[0]!, "META-INF/jars", "mixinextras*.jar", target)
  renameSync(extras!, join(target, "mixinextras.jar"))
  rmSync(join(target, "META-INF"), { recursive: true })
  const driver = await compile("driver", classPath(server, ...libraries, ...jars, join(target, "mixinextras.jar")), target)

  // Saves Mojang's classes as the driver changes them. The server then starts without Fabric, and from an AOT cache.
  const baked = join(target, "baked")
  mkdirSync(baked)
  await run([
    ...javaCommand(target, "-Dmixin.debug.export=true"), `-Dfabric.gameJarPath=${await gameJar()}`, `-Dfabric.addMods=${driver}`,
    "-cp", classPath(...jars, ...libraries), "net.fabricmc.loader.impl.launch.knot.KnotServer", "nogui",
  ], baked)
  await command("jar", ["--update", "--file", driver, "-C", join(baked, ".mixin.out/class"), "."])
  rmSync(baked, { recursive: true })
}

async function unpack(jar: string, folder: string, pattern: string, target: string): Promise<string[]> {
  await command("jar", ["--extract", "--file", jar, folder], target)
  return globSync(pattern, { cwd: join(target, folder) }).map((name) => join(target, folder, name))
}

async function assemblePlayer(target: string, { server, libraries }: Game): Promise<void> {
  const jar = await compile("player", classPath(server, ...libraries), target)
  const changed = join(target, "changed")
  await run(["java", "-cp", classPath(jar, server), "mpt.player.WithoutShapes", changed])
  await command("jar", ["--update", "--file", jar, "-C", changed, "."])
  rmSync(changed, { recursive: true })
  await run([...(await playerWith(target, `-XX:AOTCacheOutput=${join(target, "player.aot")}`)), "--train"])
}

async function playerWith(build: string, aot: string): Promise<string[]> {
  return [
    ...javaCommand(build, "-Xmx512M", "-XX:TieredStopAtLevel=1", aot),
    "-cp", classPath(join(build, "mpt-player.jar"), await gameJar(), ...minecraft().libraries), "mpt.player.Main",
  ]
}

async function vanillaWith(build: string, hasDriver: boolean, ...options: string[]): Promise<string[]> {
  // What the driver adds to vanilla's classes still calls Mixin and one method of Fabric Loader.
  const needed = (await fabric()).filter((path) => /^(fabric-loader|sponge-mixin)/.test(basename(path)))
  const changed = hasDriver ? [join(build, "mpt-driver.jar"), ...needed, join(build, "mixinextras.jar")] : []
  return [
    ...javaCommand(build, "-Xms512M", "-Xmx2G", "-XX:TieredStopAtLevel=1", ...options),
    "-cp", classPath(...changed, await gameJar(), ...minecraft().libraries), "net.minecraft.server.Main", "--nogui",
  ]
}

export async function buildPlayer(): Promise<string> {
  await gameJar()
  return built("player", assemblePlayer)
}

export const buildDriver = (): Promise<string> => built("driver", assembleDriver)

export async function player(): Promise<string[]> {
  const build = await buildPlayer()
  return playerWith(build, `-XX:AOTCache=${join(build, "player.aot")}`)
}

async function assembleGenerator(target: string, { server, libraries }: Game): Promise<void> {
  await compile("generator", classPath(server, ...libraries), target)
}

/** World generation without a server, so it needs no EULA. It uses many threads, like the server of a player. */
export async function generator(): Promise<string[]> {
  const server = await gameJar()
  const build = await built("generator", assembleGenerator)
  return [
    ...javaCommand(build, "-Xmx3G", "-XX:+UseG1GC"),
    "-cp", classPath(join(build, "mpt-generator.jar"), server, ...minecraft().libraries), "mpt.generator.Main",
  ]
}

/** Builds the driver, with an AOT cache from one start of the server. */
export async function buildVanilla(): Promise<string> {
  checkEula()
  await gameJar()
  const build = await buildDriver()
  const cache = join(build, "vanilla.aot")
  if (existsSync(cache)) return build
  await locked(async () => {
    if (existsSync(cache)) return
    say("preparing a faster start of vanilla, this happens once per change")
    await trainVanilla(build, cache)
  })
  return build
}

async function trainVanilla(build: string, cache: string): Promise<void> {
  const folder = mkdtempSync(join(tmpdir(), "mpt-train-"))
  const ready = join(folder, "ready.json")
  const partial = join(build, `${basename(folder)}.aot`)
  const training = await vanillaWith(build, true, `-XX:AOTCacheOutput=${partial}`)
  prepareFolder(folder)
  const server = new Supervised({ command: training, cwd: folder, env: { MPT_READY: ready }, remove: folder })
  server.logOutput()
  try {
    for (const deadline = Date.now() + VANILLA_START_TIMEOUT; !existsSync(ready); await sleep(20)) {
      if (server.hasEnded || Date.now() > deadline) {
        throw new Failure("error", `vanilla did not start while preparing its AOT cache:\n${server.log.join("\n")}`)
      }
    }
    server.terminate()
    const code = await Promise.race([server.exited, sleep(VANILLA_START_TIMEOUT, undefined, { ref: false })])
    if (code === undefined || !existsSync(partial)) throw new Failure("error", "vanilla did not write its AOT cache")
  } finally {
    await server.stop()
  }
  renameSync(partial, cache)
}

function prepareFolder(folder: string): void {
  mkdirSync(folder, { recursive: true })
  writeFileSync(join(folder, "server.properties"), serverProperties(keptByWorld(folder)))
  writeFileSync(join(folder, "eula.txt"), "eula=true\n")
  writeEmptyDimensions(join(folder, "world", "datapacks", "mpt-dimensions"))
}

/** Like the overworld of the settings, the Nether and the End hold nothing but what a test puts there. */
function writeEmptyDimensions(pack: string): void {
  const stems = join(pack, "data", "minecraft", "dimension")
  mkdirSync(stems, { recursive: true })
  writeFileSync(join(pack, "pack.mcmeta"), JSON.stringify({ pack: { description: "", min_format: PACK_FORMAT, max_format: PACK_FORMAT } }))
  for (const [dimension, biome] of [["the_nether", "minecraft:nether_wastes"], ["the_end", "minecraft:the_end"]]) {
    const settings = { biome, layers: [], structure_overrides: [] }
    const stem = { type: `minecraft:${dimension}`, generator: { type: "minecraft:flat", settings } }
    writeFileSync(join(stems, `${dimension}.json`), JSON.stringify(stem))
  }
}

/** With `MPT_READY` the server has the driver, without it this is plain vanilla. */
export async function vanilla(folder: string): Promise<string[]> {
  const build = await buildVanilla()
  prepareFolder(folder)
  return process.env.MPT_READY ? vanillaWith(build, true, `-XX:AOTCache=${join(build, "vanilla.aot")}`) : vanillaWith(build, false)
}

/** Becomes this program, with the same process id. */
export function become([, ...args]: string[], cwd = process.cwd()): never {
  process.chdir(cwd)
  return process.execve!(java(), ["java", ...args], process.env)
}
