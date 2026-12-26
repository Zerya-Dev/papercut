import { once } from "node:events"
import { tmpdir } from "node:os"
import { expect, test } from "vitest"
import { Supervised } from "../process.ts"
import { usageOf } from "./usage.ts"

/** The kernel cuts each of the few numbers that are added here to 10 ms. */
const ROUNDING_MS = 50

test("counts what a program and its children use, also after they ended", { retry: 0 }, async () => {
  // Between two questions there is a lot to calculate, because each question is work for the kernel.
  const burn = `
    const usedMs = () => { const { user, system } = process.cpuUsage(); return (user + system) / 1000 }
    while (usedMs() < 400) for (let step = 0; step < 1e6; step++);
    process.on("exit", () => console.log(usedMs()))`
  const command = ["bash", "-c", `used=$("${process.execPath}" -e '${burn}'); echo "$used"; sleep 600; true`]
  await using busy = Object.assign(new Supervised({ command, cwd: tmpdir() }), { [Symbol.asyncDispose]: () => busy.stop() })
  const [printed] = await once(busy.stdout, "data")
  const usedMs = Number(printed)
  const { cpuMs, memoryMb } = usageOf(busy.pid)
  expect(usedMs).toBeGreaterThanOrEqual(400)
  expect(cpuMs).toBeGreaterThan(usedMs - ROUNDING_MS)
  expect(cpuMs).toBeLessThan(usedMs * 2)
  expect(memoryMb).toBeGreaterThan(1)
})
