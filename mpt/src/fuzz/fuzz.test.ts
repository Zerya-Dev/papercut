import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { afterAll, expect, test } from "vitest"
import { Project, removeProjects } from "../fake/project.ts"
import type { Script } from "../live/script.ts"
import { PARTS, standing } from "./blocks.ts"
import { generate } from "./generate.ts"
import { shrink } from "./shrink.ts"

const SHAPE = { size: [4, 3, 4], actions: 8 } as const
// Every block that the fake servers do not know costs them a restart, so there is only one: glass.
const BLOCKS = ["--blocks", "stone,lever,redstone_lamp,glass"]
const ALL = new Set(PARTS.map(({ name }) => name))

afterAll(removeProjects)

test("a seed always gives the same scene, and a missing block only leaves a gap", () => {
  const script = generate(7, PARTS, ALL, SHAPE)
  expect(generate(7, PARTS, ALL, SHAPE)).toEqual(script)
  expect(generate(8, PARTS, ALL, SHAPE)).not.toEqual(script)
  const without = generate(7, PARTS, new Set([...ALL].filter((name) => name !== "honey_block")), SHAPE)
  for (const [pos, state] of Object.entries(without.scene)) expect(script.scene[pos]).toBe(state)
})

test("nothing hangs in the air", () => {
  expect(standing({ "0 0 0": "glass", "0 1 0": "redstone_wire", "1 1 0": "redstone_wire" })).toEqual({
    "0 0 0": "glass",
    "0 1 0": "redstone_wire",
  })
  expect(standing({ "0 0 0": "stone", "1 0 0": "lever[facing=east]", "0 0 1": "lever[facing=north]" })).toEqual({
    "0 0 0": "stone",
    "1 0 0": "lever[facing=east]",
  })
  const door = { "0 0 0": "stone", "0 1 0": "oak_door[half=lower]", "0 2 0": "oak_door[half=upper]" }
  expect(standing(door)).toEqual(door)
  expect(standing({ ...door, "0 2 0": "stone" })).toEqual({ "0 0 0": "stone", "0 2 0": "stone" })
})

test("shrinking keeps only what the difference needs", async () => {
  const script = generate(7, PARTS, ALL, SHAPE)
  const cause = Object.keys(script.scene).find((pos) => script.scene[pos] !== "stone")!
  const differs = async ({ scene, steps }: Script) =>
    cause in scene && steps.reduce((sum, step) => sum + (step.kind === "step" ? step.ticks : 0), 0) >= 3
  const small = await shrink(script, differs)
  expect(Object.keys(small.script.scene).length).toBeLessThanOrEqual(3)
  expect(small.script.steps).toEqual([{ kind: "step", ticks: 3 }])
})

test.concurrent("finds a wrong server, makes the scene small and saves a test that shows it", async () => {
  const project = new Project("empty")
  const { code, text } = await project.mpt("fuzz", "-e", "reference", "-e", "wrong", "--seed", "1", "--count", "50", ...BLOCKS, "--pairs", "1")
  expect(text).toContain("left out because one engine lacks them")
  expect(text).toMatch(/wrong differs from reference at tick \d+/)
  expect(code).toBe(1)
  const [, seed] = /seed (\d+): wrong differs/.exec(text)!
  const source = readFileSync(join(project.folder, `.mpt/fuzz/${seed}.test.ts`), "utf8")
  expect(source).toContain("redstone_lamp")
  expect(source.match(/^ {4}"/gm)!.length).toBeLessThanOrEqual(4)

  const check = (engine: string) => project.mpt("test", "-e", engine, "--dir", ".mpt/fuzz")
  expect(await check("wrong")).toMatchObject({ code: 1, text: expect.stringContaining("1 fail on wrong") })
  // The draft comes from one run, so doing the same is not a pass yet.
  expect(await check("correct")).toMatchObject({ code: 1, text: expect.stringContaining("1 unconfirmed on correct") })
})

test.concurrent("counts every scene that differs when asked for all", async () => {
  const project = new Project("empty")
  const { code, text } = await project.mpt("fuzz", "-e", "reference", "-e", "wrong", "--seed", "1", "--count", "40", ...BLOCKS, "--all")
  expect(text).toContain("40 scenes")
  expect(Number(/(\d+) of 40 scenes differ, seeds \d+/.exec(text)![1])).toBeGreaterThan(1)
  expect(text.match(/wrong differs from reference/g)).toHaveLength(1)
  expect(code).toBe(1)
})

test.concurrent("plays only the second engine when the first one is known, and still finds the same", async () => {
  const project = new Project("empty")
  const search = (engine: string) =>
    project.mpt("fuzz", "-e", "reference", "-e", engine, "--seed", "1", "--count", "40", ...BLOCKS, "--known", ".mpt/known.jsonl")
  expect(await search("correct")).toMatchObject({ code: 0, text: expect.stringContaining("0 runs of reference are known") })
  const { code, text } = await search("wrong")
  expect(code).toBe(1)
  expect(text).toMatch(/[1-9]\d+ runs of reference are known/)
  expect(text).toMatch(/wrong differs from reference at tick \d+/)
})

test.concurrent("finds nothing when both do the same, and notices a server that dies", async () => {
  const project = new Project("empty")
  const same = await project.mpt("fuzz", "-e", "reference", "-e", "correct", "--seed", "1", "--count", "60", ...BLOCKS)
  expect(same).toMatchObject({ code: 0, text: expect.stringMatching(/60 scenes, .* 0 findings/) })
  expect(existsSync(join(project.folder, ".mpt/fuzz"))).toBe(false)
  const crash = await project.mpt("fuzz", "-e", "reference", "-e", "crash", "--seed", "1", "--count", "5", ...BLOCKS)
  expect(crash).toMatchObject({ code: 1, text: expect.stringContaining("the server exited with 3") })
  expect(await project.mpt("fuzz", "-e", "reference", "-e", "correct", "--blocks", "honey_block")).toMatchObject({ code: 2 })
})
