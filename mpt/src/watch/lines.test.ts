import { afterEach, expect, test, vi } from "vitest"
import type { Report } from "../execute.ts"
import { followAsText } from "./lines.ts"
import type { Entry, Watch, WatchEvent } from "./watch.ts"

afterEach(() => vi.restoreAllMocks())

test("the name of a test cannot control the terminal", () => {
  let hear = (_: WatchEvent): void => {}
  const watch = { listen: (listener: typeof hear) => ((hear = listener), () => {}), verdictOf: () => "bad" } as unknown as Watch
  const log = vi.spyOn(console, "log").mockImplementation(() => {})
  followAsText(watch)
  const report = { outcome: "fail", reason: "dark", engine: "built", runFile: "run.json" } as unknown as Report
  const entry = { file: "lamp.test.ts", title: "a \u001b[31mred\nlamp", report } as Entry
  hear({ kind: "finished", entry } as WatchEvent)
  expect(log.mock.calls[0]).toEqual(["fail: a \\u001b[31mred\\u000alamp (lamp.test.ts)"])
})
