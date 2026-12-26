import { afterEach, expect, test, vi } from "vitest"
import { workersFor } from "./workers.ts"

const machine = vi.hoisted(() => ({ cores: 16, free: 0 }))
vi.mock("node:os", () => ({ availableParallelism: () => machine.cores, freemem: () => machine.free * 1024 ** 3 }))
afterEach(() => vi.unstubAllEnvs())

test("a worker for every eight files, or for every file played on a chain, as far as memory and cores allow", () => {
  vi.stubEnv("MPT_WORKERS", undefined)
  const counts = (files: number) => [workersFor(files, ["vanilla", "papercut"]), workersFor(files, ["vanilla", "vanilla+papercut"])]
  machine.free = 20
  expect([1, 3, 9, 100].map(counts)).toEqual([[1, 1], [1, 3], [2, 4], [4, 4]])
  machine.free = 5.5
  expect(counts(9)).toEqual([2, 2])
  machine.free = 1
  expect(counts(9)).toEqual([1, 1])
  vi.stubEnv("MPT_WORKERS", "6")
  expect(counts(9)).toEqual([6, 6])
})
