import { once } from "node:events"
import { tmpdir } from "node:os"
import { expect, test } from "vitest"
import { Supervised } from "../process.ts"
import { usageOf } from "./usage.ts"

test("counts what a program and its children use, also after they ended", { retry: 0 }, async () => {
  const burn = "const end = process.cpuUsage().user + 400000; while (process.cpuUsage().user < end);"
  const command = ["bash", "-c", `"${process.execPath}" -e "${burn}"; echo ended; sleep 600; true`]
  await using busy = Object.assign(new Supervised({ command, cwd: tmpdir() }), { [Symbol.asyncDispose]: () => busy.stop() })
  await once(busy.stdout, "data")
  const { cpuMs, memoryMb } = usageOf(busy.pid)
  expect(cpuMs).toBeGreaterThanOrEqual(400)
  expect(cpuMs).toBeLessThan(2000)
  expect(memoryMb).toBeGreaterThan(1)
})
