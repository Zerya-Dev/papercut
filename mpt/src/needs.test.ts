import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterAll, beforeAll, expect, test } from "vitest"
import type { Engine } from "./engines.ts"
import { explain, needOf } from "./needs.ts"

let folder: string
const engine = (more: Partial<Engine>): Engine => ({ name: "own", server: ["node"], player: ["node"], cwd: folder, ...more })

beforeAll(() => {
  folder = mkdtempSync(join(tmpdir(), "mpt-needs-"))
  writeFileSync(join(folder, "server"), "", { mode: 0o755 })
})
afterAll(() => rmSync(folder, { recursive: true }))

test("says before a run what a server still needs", () => {
  expect(needOf(engine({}))).toEqual({ state: "ready", text: "Ready." })
  expect(needOf(engine({ server: ["./gone"], hint: "build it with make" }))).toEqual({ state: "impossible", text: `${folder}/gone does not exist: build it with make` })
  const build = { build: ["bash"], before: [["bash"]] }
  expect(needOf(engine({ server: ["./gone"], ...build }))).toEqual({ state: "prepares", text: "First it builds the server." })
  expect(needOf(engine({ server: ["./server"], ...build })).state).toBe("ready")
  expect(needOf(engine({ before: [["env", "-C", folder, "A=b", "no-such-program", "build"]] }))).toEqual({ state: "impossible", text: "no-such-program is not installed." })
})

test("a failed preparation is one sentence about what failed and one about what to do", () => {
  const after = (output: string) => explain("Building it", output).replace("Building it failed, so no test ran. ", "")
  expect(after("curl: (6) Could not resolve host: github.com")).toMatch(/^It needs the internet/)
  expect(after('the file at https://x is not the build "nightly-1" that pumpkin.json pins, so MPT does not run it')).toMatch(/^There is a newer build/)
  expect(after("mpt-supervisor: line 3: cargo: command not found")).toBe("The program cargo is not installed. Install it, then run it again.")
  expect(after("something else")).toBe("The output says why.")
})
