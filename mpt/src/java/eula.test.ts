import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { checkEula } from "./eula.ts"

let cache: string

beforeEach(() => {
  cache = mkdtempSync(join(tmpdir(), "mpt-test-"))
  mkdirSync(join(cache, "papercut/mc"), { recursive: true })
  vi.stubEnv("XDG_CACHE_HOME", cache)
})

afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(cache, { recursive: true })
})

const record = (text: string) => writeFileSync(join(cache, "papercut/mc/eula-accepted.json"), text)

test("only a record of the right EULA counts", () => {
  expect(checkEula).toThrow("the Minecraft EULA is not accepted")
  for (const text of ["", "null", '{"accepted_at":"2026-12-24","eula_url":"https://example.org"}', '{"eula_url":"https://aka.ms/MinecraftEULA"}']) {
    record(text)
    expect(checkEula).toThrow("Only the owner of this machine may accept it")
  }
  record('{"accepted_at":"2026-12-24","eula_url":"https://aka.ms/MinecraftEULA"}')
  expect(checkEula).not.toThrow()
})
