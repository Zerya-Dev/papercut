import { spawn } from "node:child_process"
import { once } from "node:events"
import { cpSync, existsSync, globSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { basename, delimiter, join } from "node:path"
import { fileURLToPath } from "node:url"
import { afterAll, beforeAll, expect, test } from "vitest"
import { until } from "../fake/project.ts"

let home: string
let builds: string
const MPT = fileURLToPath(new URL("../..", import.meta.url))

/** Builds as `assembleGame` does, and stands still at one point until a file appears. */
const BUILDER = `
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync, writeSync } from "node:fs"
import { join } from "node:path"
import { built } from "./src/java/build.ts"
const [point, gate] = process.argv.slice(2)
const reach = (name) => {
  if (name !== point) return
  writeSync(1, "stands\\n")
  while (!existsSync(gate)) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10)
}
const folder = await built("game", async (target) => {
  const content = join(target, "content")
  mkdirSync(content)
  for (const name of ["a", "b"]) writeFileSync(join(content, name), "")
  reach("unpacked")
  if (point === "fails") throw new Error("no room")
  writeFileSync(join(target, "server.jar"), readdirSync(content).join())
  reach("packed")
  rmSync(content, { recursive: true })
})
writeSync(1, folder)
`

beforeAll(() => {
  home = mkdtempSync(join(tmpdir(), "mpt-build-"))
  builds = join(home, "mpt/java/build")
  for (const path of ["src/java/build.ts", "src/failure.ts", "java/shared/log4j2.xml"]) cpSync(join(MPT, path), join(home, "mpt", path))
  mkdirSync(join(home, ".mc"))
  writeFileSync(join(home, ".mc/server.jar"), "")
  writeFileSync(join(home, "java"), "", { mode: 0o755 })
  writeFileSync(join(home, "mpt/builder.ts"), BUILDER)
})
afterAll(() => rmSync(home, { recursive: true }))

function start(point: string) {
  const gate = join(home, `${point}.go`)
  const child = spawn(process.execPath, [join(home, "mpt/builder.ts"), point, gate], { env: { ...process.env, PATH: `${home}${delimiter}${process.env.PATH}` } })
  let [text, errors] = ["", ""]
  child.stdout.on("data", (part) => (text += part))
  child.stderr.on("data", (part) => (errors += part))
  const ended = once(child, "close").then(([code]) => ({ code, folder: text.replace("stands\n", ""), errors }))
  return { ended, stands: () => until(() => text.includes("stands")), goOn: () => writeFileSync(gate, "") }
}

const inBuilds = (pattern: string) => globSync(pattern, { cwd: builds })
const jarOf = (folder: string) => existsSync(join(folder, "server.jar")) && readFileSync(join(folder, "server.jar"), "utf8")
const age = (path: string, ms: number) => utimesSync(path, new Date(Date.now() - ms), new Date(Date.now() - ms))

test("a build that stood still for long and the one that took over do not spoil each other", async () => {
  const first = start("packed")
  expect(await first.stands()).toBe(true)
  age(join(builds, "locked"), 60_000)
  const second = start("unpacked")
  expect(await second.stands()).toBe(true)

  first.goOn()
  const { code, folder, errors } = await first.ended
  expect({ code, jar: jarOf(folder) }, errors).toEqual({ code: 0, jar: "a,b" })
  expect(existsSync(join(builds, "locked")), "the lock of the second one").toBe(true)

  second.goOn()
  const other = await second.ended
  expect({ code: other.code, jar: jarOf(other.folder) }, other.errors).toEqual({ code: 0, jar: "a,b" })
  for (const done of inBuilds("game-*/done")) expect(jarOf(join(builds, done, ".."))).toBe("a,b")
  expect(existsSync(join(builds, "locked"))).toBe(false)
})

test("a damaged folder of an earlier version is not used, and what killed builds left goes away", async () => {
  const [name] = inBuilds("game-*/done").map((done) => done.split("-").slice(0, 2).join("-"))
  for (const folder of inBuilds("game-*")) rmSync(join(builds, folder), { recursive: true })
  for (const folder of [name!, `${name}-killed`, `${name}-slow`]) mkdirSync(join(builds, folder))
  writeFileSync(join(builds, name!, "done"), "")
  age(join(builds, `${name}-killed`), 24 * 3_600_000)

  const failed = await start("fails").ended
  expect(failed).toMatchObject({ code: 1, errors: expect.stringContaining("no room") })
  expect(inBuilds("game-*").sort()).toEqual([name, `${name}-killed`, `${name}-slow`])

  const { code, folder, errors } = await start("nowhere").ended
  expect({ code, jar: jarOf(folder) }, errors).toEqual({ code: 0, jar: "a,b" })
  expect(inBuilds("game-*").sort()).toEqual([name, `${name}-slow`, basename(folder)].sort())
  expect((await start("nowhere").ended).folder).toBe(folder)
})
