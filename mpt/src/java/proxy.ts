import { spawnSync } from "node:child_process"
import { existsSync, globSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs"
import { tmpdir } from "node:os"
import { basename, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import type { Engine } from "../engines.ts"
import { Failure } from "../failure.ts"
import { built, classPath, compile, minecraft, REPOSITORY, say } from "./build.ts"
import { checkEula } from "./eula.ts"
import { become, gameJar, javaCommand } from "./programs.ts"

const inside = (path: string): string => fileURLToPath(new URL(`../../${path}`, import.meta.url))

const capturesFolder = (): string => process.env.MPT_CAPTURES ?? join(REPOSITORY, ".mpt/captures")

/** The command line of the packet proxy, or of one of its checks, see `proxy/` beside `src/`. */
async function commandOf(main: "Main" | "Verify" | "Examples" | "Bench", args: string[], captures = capturesFolder()): Promise<string[]> {
  const server = await gameJar()
  const { libraries } = minecraft()
  const build = await built("proxy", async (target) => void (await compile("proxy", classPath(server, ...libraries), target)))
  const jars = [join(build, "mpt-proxy.jar"), server, ...libraries]
  if (main !== "Main") {
    const check = await built("proxy-check", async (target) => void (await compile("proxy-check", classPath(...jars), target)))
    jars.unshift(join(check, "mpt-proxy-check.jar"))
  }
  return [
    ...javaCommand(build, "-Xmx2G"), "-Dmpt.log=error", "-Dmpt.log.status=OFF", `-Dmpt.captures=${captures}`,
    `-Dmpt.driver-check=${inside("proxy/test/driver.ts")}`, `-Dmpt.run=${inside("java/run")}`,
    "-cp", classPath(...jars), `mpt.proxy.${main}`, ...args,
  ]
}

export async function proxy(args: string[]): Promise<number> {
  return args[0] === "explore" && !args.includes("--help") ? explore(args.slice(1)) : become(await commandOf("Main", args))
}

/** Against real vanilla. The captures go to `keep`, or away with everything else. */
export function checkProxy(keep?: string): Promise<number> {
  checkEula()
  return runWithCaptures("Verify", [], keep && resolve(keep))
}

export const testProxy = (): Promise<number> => runWithCaptures("Examples", [])

export const benchProxy = (capture: string): Promise<number> => runWithCaptures("Bench", [join(capturesFolder(), capture)])

async function runWithCaptures(main: "Verify" | "Examples" | "Bench", args: string[], keep?: string): Promise<number> {
  const work = mkdtempSync(join(tmpdir(), "mpt-proxy-"))
  const captures = join(keep ?? work, "captures")
  try {
    const [program, ...rest] = await commandOf(main, args, captures)
    return spawnSync(program!, rest, { stdio: "inherit", env: { ...process.env, MPT_CAPTURES: captures } }).status ?? 1
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

/** Runs scenes on servers behind the proxy. `--name` belongs to the captures, the rest to `mpt explore`. */
function explore(args: string[]): number {
  const at = args.indexOf("--name")
  const label = at < 0 ? undefined : (args[at + 1] ?? "")
  if (label !== undefined && !/^[\w.-]+$/.test(label)) throw new Failure("error", "--name needs a name of letters, digits and . _ -")
  const rest = at < 0 ? args : args.toSpliced(at, 2)
  const file = process.env.MPT_ENGINES ?? inside("proxy/engines.json")
  const chosen = new Set(rest.filter((_, index) => ["-e", "--engine"].includes(rest[index - 1] ?? "")))
  for (const [name, { server }] of Object.entries(JSON.parse(readFileSync(file, "utf8")) as Record<string, Pick<Engine, "server">>)) {
    const wrap = server.indexOf("wrap")
    if (label === undefined || wrap < 0 || (chosen.size && !chosen.has(name))) continue
    const taken = join(capturesFolder(), `${server[wrap + 1]}-${label}`)
    if (existsSync(taken)) throw new Failure("error", `there is already a capture ${basename(taken)}, choose another --name or remove it: rm -r ${taken}`)
  }
  const before = Date.now()
  const { status } = spawnSync(process.execPath, [inside("src/cli.ts"), "explore", ...rest], {
    stdio: "inherit", env: { ...process.env, MPT_ENGINES: file, MPT_CAPTURE: label ?? "" },
  })
  const saved = globSync("*", { cwd: capturesFolder() }).filter((name) => statSync(join(capturesFolder(), name)).mtimeMs > before)
  if (saved.length) say(`captures: ${saved.sort().join(", ")}`)
  return status ?? 1
}
