import { readFileSync } from "node:fs"
import { expect, test } from "vitest"
import { parseRunFile } from "../shared/run-file.ts"
import { openRun } from "../src/model/opened.ts"
import { stepsOf } from "../src/model/steps.ts"
import { describeProbe } from "../src/model/probe.ts"
import { describeOperation } from "../src/ui/tick-panel.ts"

const run = parseRunFile(readFileSync(new URL("../fixtures/probes.json", import.meta.url), "utf8"))

test("a run with probes, spawning, gifts, a restart and late joins opens for every player", () => {
  expect(new Set(run.operations.map(({ kind }) => kind))).toEqual(new Set(["join", "leave", "act", "step", "spawn", "give", "restart"]))
  for (const player of openRun("a", run).players) {
    const opened = openRun("a", run, player)
    expect(opened.actual.events.size).toBeGreaterThan(0)
    const shown = run.operations.filter((operation) => operation.kind !== "step" || operation.until)
    for (const operation of shown) expect(describeOperation(operation, opened)).not.toMatch(/^\{|undefined/)
  }
})

test("a probe or an operation of an unknown kind is shown by its name", () => {
  const unknown = Object.values(run.probes!).flat().find(({ kind }) => (kind as string) === "from_the_future")!
  expect(describeProbe(unknown)).toBe('from_the_future zombie, mood angry, since {"tick":3}')
  const text = JSON.stringify({ ...run, operations: [...run.operations, { tick: 1, kind: "weather", rain: true }] })
  const newer = parseRunFile(text)
  expect(describeOperation(newer.operations.at(-1)!, openRun("a", newer))).toContain("weather")
  expect(stepsOf(newer, ["Alice"])).toContainEqual(expect.objectContaining({ kind: "other", title: expect.stringContaining("weather") }))
})

test("the steps say what the new operations did", () => {
  const titles = stepsOf(run, ["Alice"]).map(({ title }) => title)
  expect(titles).toEqual(expect.arrayContaining(["Alice gets 3 diamond", "cow appears at -1.5 1 0.5", "The server restarts", "Bob leaves", "Bob joins"]))
  expect(titles).not.toContain("")
})

test("says what a player noticed in words", () => {
  expect(describeProbe({ tick: 1, kind: "sound", sound: "block.lever.click", source: "block", volume: 0.3, pitch: 0.6, pos: [0.5, 1.5, 0.5] })).toBe(
    "sound, sound block.lever.click, source block, volume 0.3, pitch 0.6, pos 0.5 1.5 0.5")
  expect(describeProbe({ tick: 1, kind: "entity", entity: "cow", change: "disappear" })).toBe("entity cow disappear")
})
