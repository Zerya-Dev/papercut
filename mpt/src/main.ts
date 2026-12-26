import { existsSync } from "node:fs"
import { join, resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { parseArgs } from "node:util"
import type { RunFile } from "./protocol.ts"
import { findEngine, lacking, loadEngines, prepare } from "./engines.ts"
import type { Mode } from "./execute.ts"
import { Failure, messageOf } from "./failure.ts"
import { projectOf, readRun, testFiles } from "./files.ts"
import { Gaps } from "./gaps.ts"
import { firstDifference, show } from "./judge.ts"
import { matrix } from "./matrix.ts"
import { describeCause, describeRun, place, TextReporter } from "./reporter.ts"
import { firstMessageDifference, resultOf } from "./result.ts"
import { DEFAULT_TESTS, PACKAGE } from "./paths.ts"
import type { Runner } from "./runner.ts"
import { EXTENSIONS } from "./schematic/load.ts"
import type { WarmPool } from "./watch/pool.ts"
import { workersFor } from "./workers.ts"

const HELP = `mpt: one test suite for every Minecraft server

  mpt test [file...] [-t name] [-e engine]... [--repeat n]
      Compare an engine (default: papercut) with the recorded results.
  mpt record [file...] [-t name] [-e engine] [--runs n]
      Record the expected results from vanilla, from n >= 5 fresh servers. Saves nothing if the runs differ.
      --draft writes what one run on one warm server shows. A draft is never a pass.
      --confirm makes a full recording of every test that has a draft.
  mpt why <part of a name> [-e engine]
      Say why a test fails: the first difference, what led to it, and what to do next. See mpt why --help.
  mpt fuzz [-e engine]...   Look for differences between two engines with random scenes, see mpt fuzz --help.
  mpt worldgen [world...]   Compare the chunks that a server makes with vanilla's, see mpt worldgen --help.
  mpt explore <file> [-t name] [-e engine]...
      Run scenes without an expected result. With several engines, show where they differ from the first one.
      A schematic file works too: then each of its levers, buttons and plates is tried in a scene of its own.
  mpt schematic <file>      What a .schem, .litematic or structure .nbt holds, see mpt schematic --help.
  mpt live <command>        Type a scene one operation at a time, see mpt live --help.
  mpt codegen [name]        Play in the real game and get a test of what you did, see mpt codegen --help.
  mpt replay <run file> [-e engine]...
      Repeat the actions of a run on another engine, and show the first difference from it.
  mpt show <run file>       Print a run as text.
  mpt watch [file...]       Rerun the affected tests after every save, see mpt watch --help.
  mpt view [folder]         Open the viewer in a browser, on .mpt by default. It also shows a schematic file.
  mpt bench [file...] [-t name] [-e engine]... [--full] [--rounds n]
      Measure servers from outside while they run by their own clock (default: vanilla and papercut). Each is
      compared with the first one. A scene counts only for a server that does the same as vanilla in it.
      Quick by default, with 2 rounds: numbers without a verdict, which needs --rounds 8 or more. --full takes
      hours and needs an idle machine.
  mpt bench --continue      Go on with the newest bench that was stopped, after its last whole round.
  mpt flint [part of a path...] [-e engine]...
      Run the tests of Flint, another suite. "mpt flint record" finds out which of them vanilla passes.
  mpt engines               List the engines.
  mpt driver [-e engine]... Check that the driver of a server keeps the promises of docs/protocol.md.
  mpt site build <folder> [--from <runs folder>]... [--before <runs folder>]...
      Write the public comparison of servers as static files, from .mpt/runs by default. --before adds an
      earlier set, to show what broke and what got fixed since.

  -e vanilla+papercut starts vanilla, and Papercut goes on with its world after the first restart of a test.
  -t takes a part of the name as plain text, not a pattern.
  --dir <folder>            Where to look for *.test.ts (default: mpt/tests).

Every run leaves a file under .mpt/runs. The exit code is 0 only if everything passed, apart from
tests on the engine's list of unsupported tests. That list may only get shorter.
MPT_ENGINES=<file.json> adds engines: { "name": { "server": ["command", "{workdir}"] } }`

const MINIMUM_RECORDINGS = 5

/** Commands with options of their own. */
const OWN: Record<string, ((args: string[]) => Promise<number | undefined>) | undefined> = {
  live: async (args) => (await import("./live/client.ts")).live(args),
  codegen: async (args) => (await import("./codegen/codegen.ts")).codegen(args),
  watch: async (args) => (await import("./watch/client.ts")).watch(args),
  schematic: async (args) => (await import("./schematic/client.ts")).schematic(args),
  why: async (args) => (await import("./why/why.ts")).why(args),
  worldgen: async (args) => (await import("./worldgen/worldgen.ts")).worldgen(args),
  fuzz: async (args) => (await import("./fuzz/fuzz.ts")).fuzz(args),
}

const own = OWN[process.argv[2] ?? ""]
const { values, positionals } = own ? { values: {} as ReturnType<typeof parse>["values"], positionals: [] } : parse()
const [command, ...targets] = positionals

try {
  process.exitCode = own ? await own(process.argv.slice(3)) : await main()
} catch (error) {
  console.error(`mpt: ${messageOf(error)}`)
  process.exitCode = 2
}

function parse() {
  try {
    return parseArgs({
      allowPositionals: true,
      options: {
        engine: { type: "string", short: "e", multiple: true },
        name: { type: "string", short: "t" },
        repeat: { type: "string", default: "1" },
        runs: { type: "string", default: String(MINIMUM_RECORDINGS) },
        rounds: { type: "string" },
        full: { type: "boolean", default: false },
        continue: { type: "boolean", default: false },
        draft: { type: "boolean" },
        confirm: { type: "boolean" },
        dir: { type: "string" },
        from: { type: "string", multiple: true },
        before: { type: "string", multiple: true },
        help: { type: "boolean", short: "h" },
      },
    })
  } catch (error) {
    console.error(`mpt: ${messageOf(error)}`)
    process.exit(2)
  }
}

async function main(): Promise<number | undefined> {
  if (values.help || !command) {
    console.log(HELP)
    return values.help ? 0 : 2
  }
  switch (command) {
    case "test":
      return report(await start("test", values.engine ?? ["papercut"], count(values.repeat, 1)))
    case "record":
      if ((values.engine?.length ?? 1) > 1) throw new Failure("error", "record from one engine at a time")
      if (values.draft) {
        const drafted = await start("draft", values.engine ?? ["vanilla"], 1)
        console.log(drafted.text)
        return drafted.finished.length > 0 && drafted.finished.every(({ report }) => report.outcome === "unconfirmed") ? 0 : 1
      }
      return report(await start("record", values.engine ?? ["vanilla"], count(values.runs, MINIMUM_RECORDINGS)))
    case "explore":
      return explore([...new Set(values.engine ?? ["papercut"])])
    case "bench":
      return measure()
    case "replay": {
      const { replay } = await import("./live/replay.ts")
      return replay(resolve(oneTarget("a run file")), values.engine ?? ["papercut"])
    }
    case "show":
      console.log(describeRun(readRun(oneTarget("a run file"))))
      return 0
    case "view":
      return (await import("./open-viewer.ts")).view(targets[0])
    case "flint": {
      const { flint } = await import("../flint/main.ts")
      return flint(targets, values.engine ?? ["papercut"], count(values.runs, MINIMUM_RECORDINGS))
    }
    case "engines":
      for (const engine of loadEngines().values()) {
        const missing = lacking(engine)
        console.log(`${engine.name}${engine.reference ? " (reference)" : ""}: ${missing ? `${place(missing)} is missing` : "ready to start"}`)
      }
      return 0
    case "site":
      return site()
    case "driver": {
      const { checkDriver } = await import("./driver-check.ts")
      let isGood = true
      for (const name of values.engine ?? ["papercut"]) {
        const engine = findEngine(name)
        await prepare(engine)
        console.log(name)
        if (!(await checkDriver(engine, (line) => console.log(`  ${line.replaceAll("\n", "\n  ")}`)))) isGood = false
      }
      return isGood ? 0 : 1
    }
    default:
      throw new Failure("error", `unknown command "${command}", see mpt --help`)
  }
}

async function measure(): Promise<number> {
  if (values.continue && (targets.length || values.name !== undefined || values.engine || values.full || values.rounds !== undefined)) {
    throw new Failure("error", "--continue takes all settings from the stopped run, so the only other option allowed is --dir")
  }
  const { continueBench, runBench } = await import("./bench/main.ts")
  const { path, text, isWhole } = values.continue
    ? await continueBench(values.dir)
    : await runBench({
        engines: values.engine ?? ["vanilla", "papercut"],
        files: targets,
        name: values.name,
        full: values.full,
        rounds: values.rounds === undefined ? undefined : count(values.rounds, 1),
        from: values.dir,
      })
  console.log(`${text}\n\nresult file ${place(path)}`)
  return isWhole ? 0 : 1
}

function report(reporter: TextReporter): number {
  console.log(reporter.text)
  if (command === "test" && new Set(values.engine).size > 1) console.log(`\n${matrix(reporter.finished)}`)
  return reporter.green ? 0 : 1
}

async function explore(engines: string[]): Promise<number> {
  const target = resolve(oneTarget("a scene file"))
  const file = EXTENSIONS.test(target) ? (await import("./schematic/client.ts")).writeTrials(target) : target
  const reporter = await start("explore", engines, 1, file)
  const names = [...new Set(reporter.finished.map(({ name }) => name.replace(/ \[[^\]]*\]$/, "")))]
  if (engines.length === 1) {
    for (const { report } of reporter.finished) console.log(`${describeRun(readRun(report.runFile))}\n\nrun file ${place(report.runFile)}\n`)
  } else {
    for (const name of names) {
      const runs = engines.flatMap((engine) => {
        const report = reporter.finished.find((finished) => finished.name === `${name} [${engine}]`)?.report
        return report ? [{ engine, path: report.runFile, file: readRun(report.runFile) }] : []
      })
      console.log(name)
      for (const { engine, path, file } of runs) console.log(`  ${engine}: ${summary(file)}, run file ${place(path)}`)
      const [first, ...others] = runs
      for (const { engine, file } of others) {
        const messages = firstMessageDifference(first!.file, file)
        if (messages) {
          console.log(`  ${engine} sent other messages than ${first!.engine}, first at tick ${messages.tick}, ${messages.where}`)
          console.log(`    ${first!.engine}: ${show(messages.expected)}\n    ${engine}: ${show(messages.actual)}`)
        }
        const difference = firstDifference(first!.file, file)
        if (!difference) {
          const complete = first!.file.outcome === "explored" && file.outcome === "explored"
          console.log(complete ? `  ${engine} changed the same blocks as ${first!.engine}` : "  no difference until a run stopped")
          continue
        }
        console.log(`  ${engine} differs from ${first!.engine} at tick ${difference.tick}, ${difference.where}`)
        console.log(`    ${first!.engine}: ${show(difference.expected)}\n    ${engine}: ${show(difference.actual)}`)
        console.log(describeCause(first!.file, file, difference.tick).replace(/^(?=.)/gm, "    "))
      }
      console.log()
    }
  }
  return report(reporter)
}

function summary(file: RunFile): string {
  if (file.reason) return `${file.outcome}: ${file.reason}`
  const changes = Object.values(resultOf(file).changes).reduce((sum, list) => sum + list.length, 0)
  return `${changes} block changes in ${file.lastTick} ticks`
}

async function start(mode: Mode, engines: string[], runs: number, from = values.dir ?? DEFAULT_TESTS): Promise<TextReporter> {
  const isWhole = targets.length === 0 && values.name === undefined
  const reporter = new TextReporter(mode === "test" ? new Gaps(engines, resolve(from), isWhole) : undefined)
  const files = mode === "explore" ? [] : targets.map((target) => (existsSync(target) ? resolve(target) : target))
  // A recording starts fresh servers and players for every run, so it has no use for early ones.
  const isWarm = mode === "test" || mode === "explore"
  const pool = isWarm ? await startEarly(engines, resolve(from), files) : undefined
  const { runTests } = await import("./start.ts")
  try {
    await runTests({ mode, engines, runs, from: resolve(from), files, name: values.name, confirm: values.confirm ?? false, ...pool }, reporter)
  } finally {
    await pool?.pool.close()
  }
  return reporter
}

async function startEarly(engines: string[], from: string, files: string[]): Promise<{ pool: WarmPool; workers: number }> {
  const { WarmPool } = await import("./watch/pool.ts")
  // One name is mostly in one file, and then only one worker needs its players.
  const workers = values.name === undefined ? workersFor(testFiles(from, files).length, engines) : 1
  const pool = new WarmPool(workers)
  pool.startEarly(findEngine(engines[0]!))
  return { pool, workers }
}

interface SiteModule {
  buildSite(options: { out: string; runs: string[]; before: string[]; tests: Runner }): Promise<{ tests: number; servers: string[]; outdated: number; broken: string[] }>
}

async function site(): Promise<number> {
  const [action, out, ...rest] = targets
  if (action !== "build" || !out || rest.length > 0) throw new Failure("error", "usage: mpt site build <folder> [--from <runs folder>]... [--before <runs folder>]...")
  const { Runner } = await import("./runner.ts")
  const { buildSite } = (await import(pathToFileURL(join(PACKAGE, "site/build.ts")).href)) as SiteModule
  const runs = values.from?.map((folder) => resolve(folder)) ?? [join(projectOf(process.cwd()), ".mpt/runs")]
  const before = (values.before ?? []).map((folder) => resolve(folder))
  const tests = new Runner(...(values.dir === undefined ? [] : [resolve(values.dir)]))
  const built = await buildSite({ out: resolve(out), runs, before, tests })
  console.log(`${built.tests} tests on ${built.servers.join(", ")}: ${place(join(resolve(out), "index.html"))}`)
  if (built.outdated > 0) console.log(`left out ${built.outdated} runs of tests that are not in the suite`)
  for (const problem of built.broken) console.error(`cannot read ${problem}`)
  return built.broken.length > 0 ? 1 : 0
}

function oneTarget(what: string): string {
  if (targets.length !== 1) throw new Failure("error", `mpt ${command} needs ${what}, see mpt --help`)
  return targets[0]!
}

function count(text: string, minimum: number): number {
  const number = Number(text)
  if (!Number.isInteger(number) || number < minimum) throw new Failure("error", `"${text}" is not a number from ${minimum} up`)
  return number
}
