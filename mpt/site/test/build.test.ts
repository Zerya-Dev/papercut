import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { strToU8, zipSync } from "fflate"
import { afterEach, beforeEach, expect, test } from "vitest"
import { buildSite } from "../build.ts"
import { sampleRun, writeRuns } from "../fixtures/sample.ts"
import type { Results } from "../shared/results.ts"
import { entries, extract, locate } from "../src/textures.ts"

const FILE = "mpt/tests/redstone.test.ts"
let folder: string
beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), "mpt-site-"))
})
afterEach(() => rm(folder, { recursive: true, force: true }))

test("builds a page for any folder of any web server, again and again", { timeout: 60_000 }, async () => {
  const [runs, out] = [join(folder, "runs"), join(folder, "site")]
  await writeRuns(runs, [
    sampleRun(FILE, "a lever", "vanilla", "pass"),
    sampleRun(FILE, "a lever", "x", "fail", { date: "2026-01-01T00:00:00.000Z" }),
    sampleRun(FILE, "a lever", "x", "pass", { date: "2026-01-03T00:00:00.000Z" }),
  ])
  await writeFile(join(runs, "cut-off.json"), JSON.stringify(sampleRun(FILE, "b", "x", "pass")).slice(0, 300))
  const tests = { list: async () => ({ tests: [{ file: FILE, name: "a lever", line: 3 }] }), source: async () => "the source" }

  await buildSite({ out, runs: [runs], tests })
  const site = await buildSite({ out, runs: [runs], tests, sample: true })

  expect(site).toMatchObject({ tests: 1, servers: ["vanilla", "x"], outdated: 0 })
  expect(site.broken).toEqual([expect.stringContaining("cut-off.json")])
  expect((await readdir(out)).sort()).toEqual(["assets", "data", "index.html"])
  const page = await readFile(join(out, "index.html"), "utf8")
  const links = [...page.matchAll(/(?:src|href)="(?!data:)([^"]+)"/g)].map(([, link]) => link!)
  expect(links.length).toBeGreaterThan(1)
  expect(links.filter((link) => !link.startsWith("./"))).toEqual([])
  const results = JSON.parse(await readFile(join(out, "data/results.json"), "utf8")) as Results
  expect(results).toMatchObject({ sample: true, files: [{ tests: [{ name: "a lever", results: "pp" }] }] })
  expect(JSON.parse(await readFile(join(out, "data/tests/redstone/a-lever.json"), "utf8"))).toMatchObject({ line: 3, source: "source/redstone.test.ts.txt" })
})

test("does not write into a folder that holds something else", async () => {
  await writeFile(join(folder, "thesis.txt"), "")
  await expect(buildSite({ out: folder, runs: [folder] })).rejects.toThrow("other files")
  expect(await readdir(folder)).toEqual(["thesis.txt"])
})

test("reads single files out of a zip", () => {
  const zip = zipSync({ "a.txt": strToU8("a".repeat(500)), "b/c.txt": [strToU8("stored"), { level: 0 }] })
  const { offset, size } = locate(zip.slice(-100))
  const read = (name: string) => {
    const entry = entries(zip.slice(offset, offset + size)).find((each) => each.name === name)!
    return new TextDecoder().decode(extract(zip, entry, entry.offset))
  }
  expect(read("a.txt")).toBe("a".repeat(500))
  expect(read("b/c.txt")).toBe("stored")
})
