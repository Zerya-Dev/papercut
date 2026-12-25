import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { afterAll, expect, test } from "vitest"
import { Project, removeProjects } from "../fake/project.ts"
import { type Blocks, litematica, sponge } from "../fake/schematics.ts"

afterAll(removeProjects)

const LAMP: Blocks = {
  "0 0 0": "stone",
  "0 1 0": "lever[face=floor,facing=north,powered=false]",
  "1 0 0": "redstone_lamp[lit=false]",
}

function projectWith(blocks: Blocks, name = "lamp.schem"): Project {
  const project = new Project("empty")
  mkdirSync(join(project.folder, "tests/machines"))
  writeFileSync(join(project.folder, "tests/machines", name), sponge(3, blocks, { entities: ["cow"] }))
  return project
}

test.concurrent("a schematic becomes a test that is recorded and passes, and what is left out is said", async () => {
  const project = projectWith(LAMP)
  const { code, text } = await project.mpt("schematic", "tests/machines/lamp.schem", "--test", "my-lamp", "--dir", "tests")
  expect({ code, text }).toMatchObject({ code: 0, text: expect.stringContaining("Sponge schematic, version 3, 2 x 2 x 1, 3 blocks\n  1 lever\n") })
  expect(text).toContain("note: left out 1 entity: 1 cow")
  expect(text).toContain("to work with\n  lever at 0 1 0\n")
  expect(project.read("my-lamp.test.ts")).toBe(`import { test } from "mpt"

test("my lamp", async ({ scene, player, step }) => {
  await scene.load("machines/lamp.schem")
  await player.use("0 1 0")
  await step(40)
})
`)
  expect(await project.mpt("record", "-e", "reference")).toMatchObject({ code: 0, text: expect.stringContaining("1 recorded") })
  expect(await project.mpt("test", "-e", "correct")).toMatchObject({ code: 0, text: expect.stringContaining("note: lamp.schem: left out 1 entity") })
  expect(project.runs()[0]).toMatchObject({ scene: [{ pos: [0, 0, 0], state: "stone" }, { pos: [0, 1, 0] }, { pos: [1, 0, 0] }] })
})

test.concurrent("a machine can stand elsewhere, with blocks beside it and over it", async () => {
  const project = projectWith(LAMP)
  project.write(
    "beside.test.ts",
    `test("beside", async ({ scene, player, step, check }) => {
  await scene.load("machines/lamp.schem", { at: "-2 1 0" })
  await scene.place({ "-1 1 0": "stone", "-3 1 0": "redstone_lamp" })
  await player.use("-2 2 0")
  await step(3)
  check("blocks", ["-1 1 0", "-3 1 0", "-2 1 0"].map((pos) => player.block(pos)))
})`,
  )
  expect((await project.mpt("explore", "tests/beside.test.ts", "-e", "correct")).text).toContain('["stone","redstone_lamp[lit=true]","stone"]')
})

test.concurrent("explore works every control of a schematic, going there first when it is far away", async () => {
  const far = { ...LAMP, "20 0 9": "stone", "20 1 9": "lever[face=floor,facing=north,powered=false]", "21 0 9": "redstone_lamp[lit=false]" }
  const project = projectWith(far)
  const { code, text } = await project.mpt("explore", "tests/machines/lamp.schem", "-e", "correct", "-e", "wrong")
  expect(text).toContain("lever at 0 1 0\n")
  expect(text).toMatch(/lever at 20 1 9\n.*2 block changes/)
  expect(text).toContain("wrong changed the same blocks as correct")
  expect(code).toBe(0)
  const written = readFileSync(join(project.folder, ".mpt/schematics/lamp-schem.test.ts"), "utf8")
  expect(written.match(/moveTo/g)!.length).toBeGreaterThan(1)
})

test.concurrent("a live session takes a schematic and keeps what was there", async () => {
  const project = projectWith(LAMP)
  await project.mpt("live", "start", "-e", "correct")
  await project.mpt("live", "place", "5,0,0=stone")
  const { text } = await project.mpt("live", "load", "tests/machines/lamp.schem", "--at", "0,0,2")
  expect(text).toContain("left out 1 entity")
  expect(text).toContain("scene of 4 blocks")
  expect((await project.mpt("live", "look", "1,0,2")).text).toContain("redstone_lamp")
  expect(await project.mpt("live", "load", "tests/machines/none.schem")).toMatchObject({ code: 2, text: expect.stringContaining("there is no such file") })
  await project.mpt("live", "stop")
})

test.concurrent("a machine that does not fit names the limits", async () => {
  const project = projectWith({ "0 0 0": "stone", "100 0 0": "stone" }, "long.schem")
  project.write("long.test.ts", `test("long", async ({ scene }) => { await scene.load("machines/long.schem") })`)
  const limits = /block at 100 0 0, .*from -49 -128 -49 to 62 255 62.*reaches about 4 blocks/
  expect(await project.mpt("explore", "tests/long.test.ts", "-e", "correct")).toMatchObject({ code: 1, text: expect.stringMatching(limits) })
  const { text } = await project.mpt("schematic", "tests/machines/long.schem", "--test", "written", "--dir", "tests")
  expect(text).toContain('so a test needs { room: "large" }')
  expect(project.read("written.test.ts")).toContain('test("written", { room: "large" }, async')
  expect(await project.mpt("explore", "tests/written.test.ts", "-e", "correct")).toMatchObject({ code: 0 })
})

test.concurrent("a broken file is a message and not a hang", async () => {
  const project = projectWith(LAMP)
  writeFileSync(join(project.folder, "tests/machines/broken.litematic"), litematica([LAMP]).subarray(0, 80))
  project.write("broken.test.ts", `test("broken", async ({ scene }) => { await scene.load("machines/broken.litematic") })`)
  expect(await project.mpt("explore", "tests/broken.test.ts", "-e", "correct")).toMatchObject({
    code: 1,
    text: expect.stringContaining("setup-failed: broken.litematic: the file is broken: it cannot be unpacked"),
  })
})
