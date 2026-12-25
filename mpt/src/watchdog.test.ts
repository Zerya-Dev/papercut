import { spawn } from "node:child_process"
import { once } from "node:events"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { setTimeout as sleep } from "node:timers/promises"
import { expect, onTestFinished, test } from "vitest"

/** A process of its own with a watchdog of 6 s, and nothing in it that would turn a blocked thread into a failed test. */
async function blocked(work: string) {
  const folder = mkdtempSync(join(tmpdir(), "mpt-test-"))
  onTestFinished(() => rmSync(folder, { recursive: true }))
  const program = join(folder, "blocked.ts")
  writeFileSync(program, `
    const { watch } = await import(${JSON.stringify(new URL("watchdog.ts", import.meta.url).href)})
    watch()
    setTimeout(() => { console.log("blocked"); ${work} }, 200)`)
  const child = spawn(process.execPath, [program], { env: { ...process.env, MPT_BLOCK_LIMIT: "6000" }, stdio: ["ignore", "pipe", "ignore"] })
  const exited = once(child, "exit")
  await once(child.stdout, "data")
  return { child, exited }
}

test("a process that stood still was not blocked", async () => {
  const { child, exited } = await blocked("const start = process.threadCpuUsage().user; while (process.threadCpuUsage().user - start < 200_000) for (let i = 0; i < 1e6; i++);")
  child.kill("SIGSTOP")
  await sleep(7_000)
  child.kill("SIGCONT")
  expect(await exited).toEqual([0, null])
})

test("an endless loop is ended, also after the process stood still", async () => {
  const { child, exited } = await blocked("for (;;);")
  child.kill("SIGSTOP")
  await sleep(100)
  child.kill("SIGCONT")
  expect(await exited).not.toEqual([0, null])
})
