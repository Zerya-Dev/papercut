import { execFile } from "node:child_process"
import { createHash } from "node:crypto"
import { mkdir, readdir, readFile, rename, writeFile } from "node:fs/promises"
import { homedir } from "node:os"
import { delimiter, join } from "node:path"
import { fileURLToPath } from "node:url"
import { promisify } from "node:util"
import { Jar } from "../src/jar/zip.ts"

/** The game is not in the repository and must not be. */
export const GAME = process.env.MPT_SCENE_GAME
export const WITHOUT_GAME = "MPT_SCENE_GAME has to name a folder with client.jar of Minecraft, and the client's libraries in lib/"

const JUDGE = fileURLToPath(new URL("../judge/", import.meta.url))

export async function openJar(): Promise<Jar> {
  return Jar.uncheckedForTests(await readFile(join(GAME!, "client.jar")))
}

/** With the SHA-1 that it has, for those who check it. */
export async function readClient(): Promise<{ bytes: Uint8Array<ArrayBuffer>; sha1: string }> {
  const bytes = new Uint8Array(await readFile(join(GAME!, "client.jar")))
  return { bytes, sha1: createHash("sha1").update(bytes).digest("hex") }
}

/** What real Java makes of the same classes, kept outside of the repository because it is Mojang's. */
export async function judged<T>(question: "shapes" | "movements" | "drawings", input: unknown = {}): Promise<T> {
  const cache = join(process.env.XDG_CACHE_HOME || join(homedir(), ".cache"), "mpt", "scene")
  const jar = join(GAME!, "client.jar")
  const hash = createHash("sha256").update(question).update(JSON.stringify(input)).update(await readFile(jar))
  for (const name of (await readdir(JUDGE)).toSorted()) hash.update(await readFile(join(JUDGE, name)))
  const path = join(cache, hash.digest("hex").slice(0, 24))
  const known = await readFile(`${path}.json`, "utf8").catch(() => undefined)
  if (known) return JSON.parse(known)
  await mkdir(cache, { recursive: true })
  await writeFile(`${path}.input`, JSON.stringify(input))
  const libraries = (await readdir(join(GAME!, "lib"))).map((name) => join(GAME!, "lib", name))
  const { stdout } = await promisify(execFile)("java", ["-cp", [jar, ...libraries].join(delimiter), join(JUDGE, "Judge.java"), question, `${path}.input`], { cwd: cache, maxBuffer: 2 ** 30 })
  await writeFile(`${path}.${process.pid}`, stdout)
  await rename(`${path}.${process.pid}`, `${path}.json`)
  return JSON.parse(stdout)
}

/** Every number below a value with the way to it, so that a difference says where it is. */
export function numbersIn(value: unknown, path = ""): Map<string, unknown> {
  if (typeof value !== "object" || value === null) return new Map([[path, value]])
  return new Map(Object.entries(value).flatMap(([key, inner]) => [...numbersIn(inner, path ? `${path}/${key}` : key)]))
}

/** The same number to the last bit, and 0 is not -0. JSON has no way to write what is not a number but as a text. */
const same = (ours: unknown, theirs: unknown) => Object.is(typeof theirs === "string" && typeof ours === "number" ? String(ours) : ours, theirs)

/** With a tolerance, a whole turn makes no difference either. */
export function differences(ours: unknown, theirs: unknown, tolerance = 0): string[] {
  const [a, b] = [numbersIn(ours), numbersIn(theirs)]
  const isNear = (path: string) => {
    const apart = Math.abs((a.get(path) as number) - (b.get(path) as number))
    return tolerance > 0 && Math.min(apart, Math.abs(apart - 2 * Math.PI)) <= tolerance
  }
  return [...new Set([...a.keys(), ...b.keys()])].filter((path) => !same(a.get(path), b.get(path)) && !isNear(path))
    .map((path) => `${path}: ${a.get(path)}, but Java has ${b.get(path)}`)
}
