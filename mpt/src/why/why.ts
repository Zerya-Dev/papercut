import { existsSync, readFileSync } from "node:fs"
import { basename, join, relative, resolve } from "node:path"
import { parseArgs } from "node:util"
import type { Outcome, RunFile } from "../protocol.ts"
import { type Engine, findEngine, loadEngines } from "../engines.ts"
import { Failure } from "../failure.ts"
import { projectOf } from "../files.ts"
import { DEFAULT_TESTS, PACKAGE } from "../paths.ts"
import { shell } from "../printable.ts"
import { place, TextReporter } from "../reporter.ts"
import { type Explained, explain } from "./difference.ts"
import { type Inside, lookInside } from "./inside.ts"
import { type Kept, LastRuns } from "./runs.ts"
import { textOf } from "./text.ts"

const HELP = `mpt why: why does a test fail?

  mpt why <part of the test name> [-e engine]     Default: papercut.

Reads the last run of the test, and runs it first if there is none or if the server's code, the test or the
expected result is newer. Then it says, in this order: the first difference, what changed around it before,
what the server did if it can record that, which other tests fail in the same way, and what to do next.
The name is plain text, not a pattern. If several tests match, it explains the first one that fails.

  --json           the same as data
  --dir <folder>   Where to look for *.test.ts (default: mpt/tests).

The exit code is 0 when there is an answer, also for a test that passes.`

const LOG_LINES = 6

export interface Answer {
  test: { file: string; name: string }
  engine: string
  outcome: Outcome
  reason?: string
  /** When it ran, in ISO 8601, and why it had to run now. */
  date: string
  ranBecause?: string
  runFile: string
  /** Other tests that the name fits too. */
  alsoNamed: { name: string; outcome: Outcome }[]
  /** For an outcome that is no plain failure: what it says and what it does not. */
  meaning?: string
  isDraft?: true
  difference?: Explained
  /** The last lines that the server and the player printed before something broke. */
  log?: string[]
  /** Only for an engine that names a recording. */
  inside?: Inside
  /** The other tests that failed in this run of the suite, by their first difference. */
  others: {
    same: string[]
    /** How many of `same` are wrong in the same way too, for example as many ticks late. */
    equallyWrong: number
    /** The other first differences and how many tests start with each, the most frequent first. */
    different: [kind: string, tests: number][]
    /** Older runs say nothing, because the code or the test has changed since. */
    outdated: number
  }
  next: { what: string; command: string }[]
}

export async function why(args: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      engine: { type: "string", short: "e", default: "papercut" },
      dir: { type: "string", default: DEFAULT_TESTS },
      json: { type: "boolean" },
      help: { type: "boolean", short: "h" },
    },
  })
  if (values.help) {
    console.log(HELP)
    return 0
  }
  const name = positionals.join(" ")
  if (!name) throw new Failure("error", `name a test: mpt why "a part of its name"`)
  const from = resolve(values.dir)
  const answer = await answerFor(name, findEngine(values.engine), from, values.json ?? false)
  console.log(values.json ? JSON.stringify(answer, null, 2) : textOf(answer))
  return 0
}

async function answerFor(name: string, engine: Engine, from: string, isQuiet: boolean): Promise<Answer> {
  const project = projectOf(from)
  const runs = new LastRuns(project, engine)
  const fits = ({ file }: Kept) => file.test.name.includes(name)
  let { fresh, outdated } = runs.read()
  let ranBecause: string | undefined
  if (!fresh.some(fits)) {
    ranBecause = outdated.some(fits) ? "the last run was older than the code or the test" : "there was no run of it"
    if (!isQuiet) console.error(`running it on ${engine.name} first, ${ranBecause}`)
    await runNow(name, engine, from, isQuiet)
    ;({ fresh, outdated } = runs.read())
  }
  const named = fresh.filter(fits)
  const exact = named.filter(({ file }) => file.test.name === name)
  const chosen = (exact.length ? exact : named).toSorted((a, b) => rank(a.file) - rank(b.file))[0]
  if (!chosen) throw new Failure("error", `no test in ${place(from)} has "${name}" in its name`)

  const { file, path } = chosen
  const difference = explain(file)
  const answer: Answer = {
    test: file.test,
    engine: engine.name,
    outcome: file.outcome,
    ...(file.reason && { reason: file.reason }),
    date: file.date!,
    ...(ranBecause && { ranBecause }),
    runFile: place(path),
    alsoNamed: named.filter((other) => other !== chosen).map(({ file: { test, outcome } }) => ({ name: test.name, outcome })),
    others: { same: [], equallyWrong: 0, different: [], outdated: 0 },
    next: [],
  }
  if (file.outcome === "pass") return answer
  const meaning = meaningOf(file, engine, relative(from, join(project, file.test.file)))
  if (meaning) answer.meaning = meaning
  if (file.comparison?.draft) answer.isDraft = true
  if (difference) {
    answer.difference = difference
    const others = fresh.flatMap((other) => {
      const explained = other === chosen ? undefined : explain(other.file)
      return explained ? [{ name: other.file.test.name, explained }] : []
    })
    const { same = [], different = [] } = Object.groupBy(others, ({ explained }) => (explained.kind === difference.kind ? "same" : "different"))
    answer.others = {
      same: same.map(({ name }) => name),
      equallyWrong: same.filter(({ explained }) => explained.wrong === difference.wrong).length,
      different: [...Map.groupBy(different, ({ explained }) => explained.kind)].map(([kind, tests]): [string, number] => [kind, tests.length]).sort((a, b) => b[1] - a[1]),
      outdated: outdated.length,
    }
  }
  if (file.outcome === "error") {
    const log = path.replace(/json$/, "log")
    if (existsSync(log)) answer.log = readFileSync(log, "utf8").split("\n").filter(Boolean).slice(-LOG_LINES)
  }
  if (file.outcome === "fail" && difference?.pos) {
    const inside = await lookInside(engine, file, { pos: difference.pos, tick: difference.tick }, path.replace(/json$/, "rec"), project)
    if (inside) answer.inside = inside
  }
  answer.next = nextFor(answer, engine)
  return answer
}

/** A failing test before one that only stopped, and both before one that passes. */
const rank = ({ outcome }: RunFile): number => (outcome === "fail" ? 0 : outcome === "pass" ? 2 : 1)

async function runNow(name: string, engine: Engine, from: string, isQuiet: boolean): Promise<void> {
  const reporter = new TextReporter()
  if (isQuiet) reporter.onUserConsoleLog = () => {}
  const { runTests } = await import("../start.ts")
  await runTests({ mode: "test", engines: [engine.name], from, name }, reporter)
  if (reporter.finished.length === 0 && reporter.problems.length) throw new Failure("error", reporter.problems[0]!)
}

function meaningOf(file: RunFile, engine: Engine, test: string): string | undefined {
  switch (file.outcome) {
    case "unsupported": {
      const isListed = engine.unsupported && existsSync(engine.unsupported) && readFileSync(engine.unsupported, "utf8").split("\n").includes(`${test} > ${file.test.name}`)
      const list = engine.unsupported ? `, and ${basename(engine.unsupported)} ${isListed ? "lists it" : "does not list it, so the suite is red"}` : ""
      return `nothing was compared, so this is not a wrong result: the server lacks something that the test needs${list}`
    }
    case "setup-failed":
      return "nothing was compared: before the first action the scene was not as the test placed it. Either the test names a block or a state that does not exist, or the server changes blocks while it places the scene"
    case "flaky":
      return "the same test gave different results on one running server. So the result depends on more than the test's actions: on what an earlier test left behind, on real time, or on an order that is not fixed. Below is one of the failing runs"
    case "error":
      return "no result: the run stopped with an error before the end, for example because the server exited or did not respond"
    case "unconfirmed":
      return "it matches a draft from a single run of the reference, which is not a recorded result yet"
    default:
      return undefined
  }
}

const RECORDED_SUFFIX = "-recorded"

function nextFor({ test, engine, outcome, difference, runFile }: Answer, { reference }: Engine): Answer["next"] {
  const root = join(PACKAGE, "..")
  const tool = existsSync(join(root, "justfile")) ? ["just", "mpt"] : ["mpt"]
  const name = ["-t", test.name]
  const next = (what: string, ...command: string[]) => ({ what, command: shell(command) })
  const again = next("run it again", ...tool, "test", basename(test.file), ...name, "-e", engine)
  if (outcome === "unconfirmed") return [next("record the result", ...tool, "record", basename(test.file), ...name)]
  if (outcome === "flaky") return [next("see how often it fails", ...tool, "test", basename(test.file), ...name, "-e", engine, "--repeat", "20"), next("see one run", ...tool, "show", runFile)]
  if (!difference) return [next("see what was done until then", ...tool, "show", runFile), again]

  const isCheck = difference.pos === undefined
  const right = [...loadEngines().values()].find((other) => other.reference)?.name
  const query = new URLSearchParams({ file: test.file, test: test.name, tick: String(difference.tick), ...(difference.pos && { block: difference.pos.join(" ") }) })
  const list: Answer["next"] = [{ ...next("look at it in a browser", ...tool, "view"), what: `look at it in a browser, at <address>/?${query}` }]
  if (right && !reference) {
    const both = ["-e", right, "-e", engine]
    const live = [shell([...tool, "live", "start", ...both]), shell([...tool, "live", "load", runFile])].join(" && ")
    list.push({ what: "change the scene and try again on both", command: live })
    list.push(
      isCheck
        ? next("the result holds only the checks, so see which block differs first", ...tool, "explore", test.file, ...name, ...both)
        : next(`do the same on ${right}`, ...tool, "replay", runFile, "-e", right),
    )
    const proxied = [right, engine].map((name) => `${name}${RECORDED_SUFFIX}`)
    if (tool.length > 1 && hasProxy(proxied)) {
      const explore = shell(["just", "proxy", "explore", test.file, ...name, ...proxied.flatMap((name) => ["-e", name]), "--name", "why"])
      const compare = shell(["just", "proxy", "compare", `${right}-why`, `${engine}-why`, "--test", test.name])
      list.push({ what: "compare the packets", command: `${explore} && ${compare}` })
    }
  }
  return list
}

function hasProxy(engines: string[]): boolean {
  const path = join(PACKAGE, "proxy/engines.json")
  return existsSync(path) && engines.every((name) => name in (JSON.parse(readFileSync(path, "utf8")) as object))
}
