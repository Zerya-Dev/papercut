import { spawn } from "node:child_process"
import { once } from "node:events"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { setTimeout as sleep } from "node:timers/promises"
import { afterAll, expect, test, type TestContext } from "vitest"
import { type Output, press, Project, removeProjects } from "./fake/project.ts"

afterAll(removeProjects)

/** A process of its own with a watchdog of 3 s, and nothing in it that would turn a blocked thread into a failed test. */
async function blocked({ onTestFinished }: TestContext, work: string) {
  const folder = mkdtempSync(join(tmpdir(), "mpt-test-"))
  onTestFinished(() => rmSync(folder, { recursive: true }))
  const program = join(folder, "blocked.ts")
  writeFileSync(program, `
    const { watch } = await import(${JSON.stringify(new URL("watchdog.ts", import.meta.url).href)})
    watch()
    setTimeout(() => { console.log("blocked"); ${work} }, 200)`)
  const child = spawn(process.execPath, [program], { env: { ...process.env, MPT_BLOCK_LIMIT: "3000" }, stdio: ["ignore", "pipe", "ignore"] })
  const exited = once(child, "exit")
  await once(child.stdout, "data")
  return { child, exited }
}

test.concurrent("a process that stood still was not blocked", async (context) => {
  const { child, exited } = await blocked(context, "const start = process.threadCpuUsage().user; while (process.threadCpuUsage().user - start < 200_000) for (let i = 0; i < 1e6; i++);")
  child.kill("SIGSTOP")
  await sleep(4_000)
  child.kill("SIGCONT")
  expect(await exited).toEqual([0, null])
})

test.concurrent("an endless loop is ended, also after the process stood still", async (context) => {
  const { child, exited } = await blocked(context, "for (;;);")
  child.kill("SIGSTOP")
  await sleep(100)
  child.kill("SIGCONT")
  expect(await exited).not.toEqual([0, null])
})

test.concurrent("an endless loop is an error of its test and the others still run", async () => {
  const project = new Project("empty")
  // Also loading Vitest blocks for a while on a busy machine, and that must not count as a loop.
  project.blockLimit = "3000"
  project.write("a.test.ts", `test("sync", async () => {
  for (;;) {}
})
test("micro", async () => { while (true) await null })
test("caught", async () => { while (true) try { for (;;); } catch {} })
${press("fine")}`)
  project.write("b.test.ts", "while (true) {}")
  const [{ code, text }, loading] = await Promise.all(["a", "b"].map((name) => project.mpt("explore", `tests/${name}.test.ts`, "-e", "correct"))) as [Output, Output]
  expect(code).toBe(1)
  const places = [...text.matchAll(/ {2}blocked for 3 s without waiting for anything, stopped at .*\/(a\.test\.ts:\d+)$/gm)]
  expect(places.map(([, place]) => place), text).toEqual(["a.test.ts:3", "a.test.ts:5", "a.test.ts:6"])
  expect(text).toMatch(/1 explored, 3 error on correct/)
  expect(loading.code).toBe(1)
  expect(loading.text).toContain("tests/b.test.ts:2")
})
