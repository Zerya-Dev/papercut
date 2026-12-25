import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { expect, onTestFinished, test } from "vitest"
import type { Engine } from "../engines.ts"
import type { BenchFile } from "./result.ts"
import { findUnfinished, fingerprint, pathOf, save } from "./store.ts"

function folder(): string {
  const path = mkdtempSync(join(tmpdir(), "mpt-store-"))
  onTestFinished(() => rmSync(path, { recursive: true }))
  return path
}

test("the newest run without an end is the one to go on with, once it has a round", () => {
  const project = folder()
  expect(() => findUnfinished(project)).toThrow("stopped before its end")
  const write = (day: number, isEnded: boolean, played = 1) => {
    const file = { started: `2026-01-0${day}T00:00:00.000Z`, fingerprint: "a", played, ...(isEnded && { isEnded }) } as BenchFile
    save(pathOf(project, file), file)
  }
  write(1, false)
  write(2, false)
  write(3, true)
  write(4, false, 0)
  expect(findUnfinished(project).file.started).toBe("2026-01-02T00:00:00.000Z")
})

test("the fingerprint changes with a server's program and with a scene", () => {
  const cwd = folder()
  const scene = join(cwd, "a.test.ts")
  writeFileSync(join(cwd, "server"), "1")
  writeFileSync(scene, "1")
  const engine: Engine = { name: "a", server: ["./server", "--port", "{workdir}"], player: [], cwd }
  const first = fingerprint([engine], [scene])
  expect(fingerprint([engine], [scene])).toBe(first)
  writeFileSync(join(cwd, "server"), "2")
  const second = fingerprint([engine], [scene])
  expect(second).not.toBe(first)
  writeFileSync(scene, "2")
  expect(fingerprint([engine], [scene])).not.toBe(second)
})
