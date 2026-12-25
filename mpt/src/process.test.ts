import { spawn } from "node:child_process"
import { once } from "node:events"
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { expect, test } from "vitest"
import { fakeEngine } from "./fake/engine.ts"
import { until } from "./fake/project.ts"
import { Supervised } from "./process.ts"
import { Session } from "./session.ts"
import { WarmPool } from "./watch/pool.ts"

const MODULE = JSON.stringify(new URL("process.ts", import.meta.url).href)

function running(marker: string): string[] {
  return readdirSync("/proc")
    .filter((pid) => /^\d+$/.test(pid))
    .filter((pid) => {
      try {
        return readFileSync(`/proc/${pid}/cmdline`, "utf8").includes(marker)
      } catch {
        return false
      }
    })
}

test("a killed runner takes a process and its children with it", async () => {
  const folder = mkdtempSync(join(tmpdir(), "mpt-test-"))
  const marker = `marker-${process.pid}-${Date.now()}`
  const command = ["bash", "-c", `trap '' TERM; sleep 1000 & exec -a ${marker} sleep 1001`, marker]
  const source = `
    const { Supervised } = await import(${MODULE})
    new Supervised({ command: ${JSON.stringify(command)}, cwd: "/", remove: ${JSON.stringify(folder)} })
    setInterval(() => {}, 1000)`
  const runner = spawn(process.execPath, ["--input-type=module", "-e", source], { stdio: "inherit" })
  // The supervisor, its waiting copy and the command itself.
  expect(await until(() => running(marker).length >= 3)).toBe(true)
  runner.kill("SIGKILL")
  await once(runner, "exit")
  expect(await until(() => running(marker).length === 0 && !existsSync(folder))).toBe(true)
})

test("stopping takes until the last process has given its memory back", async () => {
  const program = "const memory = Buffer.alloc(400_000_000, 1); console.log(process.pid); setInterval(() => memory, 1000)"
  const child = new Supervised({ command: ["bash", "-c", `"$0" -e "$1"; true`, process.execPath, program], cwd: "/" })
  const [line] = (await once(child.stdout, "data")) as [Buffer]
  const pid = Number(line.toString())
  expect(process.kill(pid, 0)).toBe(true)
  await child.stop()
  expect(() => process.kill(pid, 0)).toThrow("ESRCH")
})

test("knows the exit code and the last output", async () => {
  const process = new Supervised({ command: ["bash", "-c", "echo to stdout; echo to stderr >&2; exit 7"], cwd: "/" })
  process.logOutput()
  expect(await process.exited).toBe("7")
  await process.stop()
  expect(process.log.toSorted()).toEqual(["to stderr", "to stdout"])
})

test("a program that is asked to end can finish its work", async () => {
  const process = new Supervised({ command: ["bash", "-c", "trap 'sleep 0.1; echo saved; exit 7' TERM; echo ready; while :; do sleep 0.01; done"], cwd: "/" })
  await once(process.stdout, "data")
  process.logOutput()
  process.terminate()
  expect(await process.exited).toBe("7")
  await process.stop()
  await process.closed
  expect(process.log).toContain("saved")
})

test("a program that does not exist is an exit, not a hang", async () => {
  const process = new Supervised({ command: ["/does/not/exist"], cwd: "/" })
  expect(await process.exited).toBe("127")
  await process.stop()
})

test("a closed session leaves nothing, even if the server and the player ignore it", async () => {
  const marker = `marker-${process.pid}-${Date.now()}`
  const session = await Session.start(fakeEngine("correct", { stubborn: true, marker }))
  await session.join(["Tester"])
  expect(running(marker).length).toBeGreaterThan(0)
  await session.close()
  expect(await until(() => running(marker).length === 0)).toBe(true)
})

test("workers and their test players start before Vitest asks for them, and end with the pool", async () => {
  const folder = mkdtempSync(join(tmpdir(), "mpt-test-"))
  const marker = `marker-${process.pid}-${Date.now()}`
  const starts = join(folder, "starts")
  const engine = fakeEngine("correct", { marker })
  const pool = new WarmPool(2)
  pool.startEarly({ ...engine, player: ["bash", "-c", `echo started >> ${starts}; exec "$@"`, "player", ...engine.player] })
  expect(await until(() => existsSync(starts) && readFileSync(starts, "utf8") === "started\nstarted\n")).toBe(true)
  await pool.close()
  expect(await until(() => running(marker).length === 0)).toBe(true)
  rmSync(folder, { recursive: true })
})
