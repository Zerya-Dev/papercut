import { afterAll, expect, test } from "vitest"
import { Project, removeProjects } from "./fake/project.ts"

afterAll(removeProjects)

test("the check of a driver finds one that sends changes a tick late", async () => {
  const { code, text } = await new Project().mpt("driver", "-e", "correct", "-e", "late")
  const [correct, late] = text.split("\nlate\n")
  expect(correct).toContain("ok       a step handles the packets it names and no others")
  expect(late).toContain("FAILED   a step handles the packets it names and no others")
  expect(code).toBe(1)
})
