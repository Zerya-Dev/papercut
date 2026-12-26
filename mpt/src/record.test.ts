import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { afterAll, expect, test } from "vitest"
import { press, Project, removeProjects } from "./fake/project.ts"

afterAll(removeProjects)

test.concurrent("recording refuses what changes between runs", async () => {
  const project = new Project()
  project.engine("unstable", "unstable", { reference: true, starts: join(project.folder, "starts") })
  const { code, text } = await project.mpt("record", "redstone", "-t", "a lever turns", "-e", "unstable")
  expect(code).toBe(1)
  expect(text).toMatch(/flaky: a lever turns.*\n {2}not recorded, two runs differ: tick \d+, 1 0 0/)
  expect(existsSync(join(project.folder, "tests/redstone.expected"))).toBe(false)
  project.write("checked.test.ts", `test("only the lever counts", async ({ scene, player, step, check }) => {
    await scene.place({ "0 0 0": "stone", "0 1 0": "lever[face=floor]", "1 0 0": "redstone_lamp" }); await player.use("0 1 0"); await step(5)
    check("lever", player.block("0 1 0")) })`)
  expect((await project.mpt("record", "checked", "-e", "unstable")).text).toContain("1 recorded on unstable")
})

// So that a server whose behaviour depends on the real clock, or on its earlier runs, gives different runs.
test.concurrent("every recording has new processes and spreads its operations differently over real time", async () => {
  const project = new Project("empty")
  const starts = join(project.folder, "starts")
  project.engine("reference", "correct", { reference: true, starts })
  const took = join(project.folder, "took")
  project.write("a.test.ts", `import { appendFileSync } from "node:fs"
test("timed", async ({ scene, player, step }) => {
  await scene.place({ "0 0 0": "stone", "0 1 0": "lever[face=floor]" }); await player.use("0 1 0")
  const start = performance.now()
  for (let count = 0; count < 3; count++) await step(1)
  appendFileSync(${JSON.stringify(took)}, (performance.now() - start) + " ") })`)
  expect((await project.mpt("record", "-e", "reference")).code).toBe(0)
  const runs = readFileSync(took, "utf8").trim().split(" ").map(Number)
  expect(runs).toHaveLength(5)
  expect(readFileSync(starts, "utf8")).toBe(".....")
  expect(Math.max(...runs)).toBeGreaterThan(150)
})

test.concurrent("recording refuses scenes that show nothing and engines that are not a reference", async () => {
  const project = new Project("empty")
  project.write("a.test.ts", `test("nothing happens", async ({ scene, step }) => { await scene.place({ "0 0 0": "stone" }); await step(5) })`)
  const hashed = `test("nothing is hashed", async ({ scene, player, step, check }) => {
    await scene.place({ "0 0 0": "stone" }); await step(5); check("after 5 ticks", player.digest())
  })`
  project.write("b.test.ts", hashed)
  expect((await project.mpt("record", "-e", "reference")).text.match(/a server that does nothing would pass/g)).toHaveLength(2)
  expect((await project.mpt("record", "-e", "correct")).text).toContain("correct is not a reference")
  expect((await project.mpt("record", "-e", "reference", "--runs", "4")).code).toBe(2)
  expect(existsSync(join(project.folder, "tests/a.expected"))).toBe(false)
  expect(existsSync(join(project.folder, "tests/b.expected"))).toBe(false)
})

test.concurrent("recording one test keeps the others, recording the file drops removed ones", async () => {
  const project = new Project("empty")
  project.write("a.test.ts", `${press("one")}\n${press("two")}`)
  await project.mpt("record", "-e", "reference")
  const before = project.read("a.expected")
  project.write("a.test.ts", `${press("two")}\n${press("three")}`)
  await project.mpt("record", "-e", "reference", "-t", "three")
  expect(project.read("a.expected").startsWith(before)).toBe(true)
  await project.mpt("record", "-e", "reference")
  expect([...project.read("a.expected").matchAll(/^test (.*)$/gm)].map(([, name]) => name)).toEqual(["two", "three"])
})

test.concurrent("a draft is never a pass until fresh servers confirm it", async () => {
  const project = new Project()
  const lever = ["redstone", "-t", "a lever turns"]
  expect(await project.mpt("record", ...lever, "--draft", "-e", "reference")).toMatchObject({ code: 0, text: expect.stringMatching(/1 unconfirmed on reference/) })
  expect(existsSync(join(project.folder, "tests/redstone.expected"))).toBe(false)
  expect(project.read("redstone.draft")).toContain("not confirmed")
  expect(await project.mpt("test", ...lever, "-e", "correct")).toMatchObject({ code: 1, text: expect.stringContaining("unconfirmed is not a pass") })
  const wrong = await project.mpt("test", ...lever, "-e", "wrong")
  expect(wrong).toMatchObject({ code: 1, text: expect.stringContaining("compared with a draft from one run") })
  expect((await project.mpt("record", ...lever, "--draft", "-e", "correct")).text).toContain("correct is not a reference")

  const confirmed = await project.mpt("record", "--confirm", "-e", "reference")
  expect(confirmed).toMatchObject({ code: 0, text: expect.stringContaining("1 recorded on reference") })
  expect(confirmed.text).toContain("redstone.test.ts on reference: run 5 of 5")
  expect(existsSync(join(project.folder, "tests/redstone.draft"))).toBe(false)
  expect(await project.mpt("test", ...lever, "-e", "correct")).toMatchObject({ code: 0, text: expect.stringContaining("1 pass") })
})
