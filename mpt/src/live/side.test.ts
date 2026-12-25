import { afterEach, expect, test } from "vitest"
import { fakeEngine } from "../fake/engine.ts"
import { emptyScript, type Step } from "./script.ts"
import { Side } from "./side.ts"

const sides: Side[] = []

afterEach(async () => {
  await Promise.all(sides.splice(0).map((side) => side.close()))
})

test("a step that cannot be done is known at once, without waiting for a tick", async () => {
  const side = new Side(fakeEngine("correct"), { file: "a.test.ts", name: "a" }, "unused")
  sides.push(side)
  const script = emptyScript(["Tester"])
  await side.play(script, { saved: false })
  expect(side.trouble).toBeUndefined()
  const attack: Step = { kind: "act", player: "Tester", action: { kind: "attack", entity: "cow" } }
  await side.play({ ...script, steps: [attack] }, { saved: false })
  expect(side.trouble).toBe("internal: there is no cow")
})
