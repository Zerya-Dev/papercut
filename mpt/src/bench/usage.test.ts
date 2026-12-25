import { tmpdir } from "node:os"
import { setTimeout as sleep } from "node:timers/promises"
import { expect, test } from "vitest"
import { Supervised } from "../process.ts"
import { usageOf } from "./usage.ts"

test("counts what a program and its children use, also after they ended", { retry: 0 }, async () => {
  const burn = "const end = process.cpuUsage().user + 400000; while (process.cpuUsage().user < end);"
  const command = ["bash", "-c", `"${process.execPath}" -e "${burn}"; sleep 20; true`]
  await using busy = Object.assign(new Supervised({ command, cwd: tmpdir() }), { [Symbol.asyncDispose]: () => busy.stop() })
  for (const deadline = Date.now() + 20_000; usageOf(busy.pid).cpuMs < 400 && Date.now() < deadline; ) await sleep(50)
  await sleep(200)
  const { cpuMs, memoryMb } = usageOf(busy.pid)
  expect(cpuMs).toBeGreaterThanOrEqual(400)
  expect(cpuMs).toBeLessThan(2000)
  expect(memoryMb).toBeGreaterThan(1)
})
