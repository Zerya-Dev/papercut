import { once } from "node:events"
import { cpSync, existsSync, readFileSync, writeFileSync } from "node:fs"
import { basename, join } from "node:path"
import { pathToFileURL } from "node:url"
import { afterAll, beforeAll, expect, test } from "vitest"
import { fakeEngine } from "./fake/engine.ts"
import { type Output, press, Project, removeProjects, until } from "./fake/project.ts"
import { testFiles } from "./files.ts"

let recorded: Project
/** What `press` does, under the names that tests give it. */
let pressed: Project
let recording: Output

beforeAll(async () => {
  recorded = new Project()
  recorded.workers = 2
  pressed = new Project("empty")
  pressed.write("a.test.ts", `${press("one")}\n${press("changes", "; await step(1)")}`)
  const both = await Promise.all([recorded, pressed].map((project) => project.mpt("record", "-e", "reference")))
  recording = both[0]!
})

afterAll(removeProjects)

test.concurrent("records every scene and passes on an engine that does the same", async () => {
  expect(recording).toMatchObject({ code: 0, text: expect.stringMatching(/^6 recorded on reference/m) })
  expect(await recorded.mpt("test", "-e", "correct")).toMatchObject({ code: 0, text: expect.stringMatching(/^6 pass on correct/) })
})

test.concurrent("no scene passes on a server that does nothing or only stores blocks", async () => {
  expect(await recorded.mpt("test", "-e", "nothing")).toMatchObject({ code: 1, text: expect.stringMatching(/\n6 setup-failed on nothing/) })
  expect(await recorded.mpt("test", "-e", "static")).toMatchObject({ code: 1, text: expect.stringMatching(/\n6 fail on static/) })
})

test.concurrent("a wrong server fails with the first difference and the run file", async () => {
  const { code, text } = await recorded.mpt("test", "redstone", "-e", "wrong", "-t", "a lever turns")
  expect(code).toBe(1)
  expect(text).toContain(`fail: a lever turns a lamp on and off (tests/redstone.test.ts)
  tick 9, 1 0 0
  expected  no change, still redstone_lamp[lit=true] (redstone_lamp[lit=false] at tick 11)
  actual    redstone_lamp[lit=false]
  run file  .mpt/runs/tests/redstone/a-lever-turns-a-lamp-on-and-off.wrong.json

1 fail on wrong`)
  const file = recorded.runs().find(({ engine, test }) => engine.engine === "fake-wrong" && test.name.startsWith("a lever"))
  expect(file).toMatchObject({ outcome: "fail", engineName: "wrong", test: { file: "tests/redstone.test.ts" }, comparison: { equal: false, first: { tick: 9 } } })
  expect(file?.comparison?.expected.Tester).toHaveLength(4)
  const shown = await recorded.mpt("show", ".mpt/runs/tests/redstone/a-lever-turns-a-lamp-on-and-off.wrong.json")
  expect(shown.text).toContain("tick 9\n    Tester sees  1 0 0  redstone_lamp[lit=false]")
  expect((await recorded.mpt("test", "-e", "late")).text).toMatch(/\n1 pass, 5 fail on late/)
})

test.concurrent("a crash and a missing expected result are errors", async () => {
  const project = new Project()
  const missing = await project.mpt("test", "blocks", "-e", "correct")
  expect(missing.code).toBe(1)
  expect(missing.text).toContain("no expected result, record it with: mpt record blocks.test.ts")
  expect(project.runs().every(({ outcome }) => outcome === "error")).toBe(true)
  const crash = await recorded.mpt("test", "blocks", "-e", "crash")
  expect(crash.text).toContain("the server exited with 3: fake server: segmentation fault")
  expect(crash.text).toMatch(/log {7}\.mpt\S+\.crash\.log/)
  expect(crash.text).toContain("2 error on crash")
})

test.concurrent("an engine without exact steps is unsupported, which is not green", async () => {
  const project = new Project()
  project.engine("inexact", "unsupported")
  expect(await project.mpt("test", "blocks", "-e", "inexact")).toMatchObject({ code: 1, text: expect.stringMatching(/\n2 unsupported on inexact/) })
})

test.concurrent("a list of unsupported tests keeps a run green, until it is wrong", async () => {
  const project = new Project()
  project.takeResults(recorded)
  const names = recorded.runs().flatMap(({ test }) => (test.file === "tests/blocks.test.ts" ? [`blocks.test.ts > ${test.name}`] : []))
  const test = (list: string[], behaviour: "unsupported" | "correct", ...args: string[]) => {
    writeFileSync(join(project.folder, "gaps.txt"), list.join("\n"))
    project.engine("listed", behaviour, { unsupported: "gaps.txt" })
    return project.mpt("test", ...args, "-e", "listed", "-e", "correct")
  }
  const [first, ...others] = [...new Set(names)]
  const known = await test([first!, ...others], "unsupported", "blocks")
  expect(known).toMatchObject({ code: 0, text: expect.stringMatching(/^The engine's list of known gaps covers 2 unsupported tests and 0 failing tests. They do not count as passes.\n\n2 pass, 2 unsupported on /) })
  expect(await test(others, "unsupported", "blocks")).toMatchObject({ code: 1, text: expect.stringContaining(`unsupported: ${first!.split(" > ")[1]}`) })
  expect(await test([first!], "correct", "blocks")).toMatchObject({ code: 1, text: expect.stringContaining(`remove "${first}" from gaps.txt: the test is supported now (pass)`) })
  expect(await test(["blocks.test.ts > gone"], "correct", "blocks")).toMatchObject({ code: 0 })
  expect((await test(["blocks.test.ts > gone"], "correct")).text).toContain(`remove "blocks.test.ts > gone" from gaps.txt: there is no such test`)
})

test.concurrent("a known failure keeps a run green and still counts as a fail, until the list is wrong", async () => {
  const project = new Project()
  project.takeResults(recorded)
  const lever = "a lever turns a lamp on and off"
  const test = (list: string[], behaviour: "wrong" | "correct" | "unsupported", ...args: string[]) => {
    writeFileSync(join(project.folder, "gaps.txt"), list.join("\n"))
    project.engine("listed", behaviour, { unsupported: "gaps.txt" })
    return project.mpt("test", "redstone", "-t", lever, ...args, "-e", "listed", "-e", "correct")
  }
  const known = [`fails: redstone.test.ts > ${lever}`]
  const red = await test(known, "wrong")
  expect(red).toMatchObject({ code: 0, text: expect.stringContaining(`fail: ${lever}`) })
  expect(red.text).toMatch(/covers 0 unsupported tests and 1 failing test\. They do not count as passes\.\n\n1 pass, 1 fail on listed/)
  expect((await test([`redstone.test.ts > ${lever}`], "wrong")).code).toBe(1)
  const remove = `remove "fails: redstone.test.ts > ${lever}" from gaps.txt: the test`
  expect(await test(known, "correct")).toMatchObject({ code: 1, text: expect.stringContaining(`${remove} passes now (pass)`) })
  expect(await test(known, "unsupported")).toMatchObject({ code: 1, text: expect.stringContaining(`${remove} does not fail now (unsupported)`) })
})

test.concurrent("a test after one that broke the server gets a new server", async () => {
  const project = new Project("empty")
  project.takeResults(pressed)
  project.write("a.test.ts", `test("stuck", { timeout: 200 }, () => new Promise(() => {}))\n${press("one")}`)
  const { code, text } = await project.mpt("test", "-e", "correct")
  expect(code).toBe(1)
  expect(text).toContain("timeout: 0.2 s passed, outside of any operation")
  expect(text).toMatch(/\n1 pass, 1 error on correct/)
})

test.concurrent("explores a scene file on several engines and shows where they differ", async () => {
  const project = new Project()
  cpSync(join(project.folder, "tests/redstone.test.ts"), join(project.folder, "lamp.ts"))
  const { code, text } = await project.mpt("explore", "lamp.ts", "-t", "a lever turns", "-e", "reference", "-e", "correct", "-e", "wrong")
  expect(code).toBe(0)
  expect(text).toContain("correct changed the same blocks as reference")
  expect(text).toContain("wrong differs from reference at tick 9, 1 0 0\n    reference: no change, still redstone_lamp[lit=true]")
  expect(project.runs().map(({ outcome }) => outcome)).toEqual(["explored", "explored", "explored"])
})

test.concurrent("a repeated test with changing outcomes is flaky", async () => {
  const { code, text } = await recorded.mpt("test", "redstone", "-t", "goes out", "-e", "correct", "--repeat", "20")
  expect({ code, text }).toMatchObject({ code: 0, text: expect.stringContaining("1 pass") })
  const project = new Project("empty")
  project.takeResults(pressed)
  project.write("a.test.ts", `let run = 0\ntest("changes", async ({ scene, player, step }) => {
    await scene.place({ "0 0 0": "stone", "0 1 0": "lever[face=floor]" }); await player.use("0 1 0"); await step(2)
    if (++run > 7) await player.break("0 1 0"); await step(1) })`)
  const flaky = await project.mpt("test", "-e", "correct", "--repeat", "10")
  expect(flaky.code).toBe(1)
  expect(flaky.text).toContain("7 pass, 3 fail in 10 runs")
  project.write("a.test.ts", `let run = 0\ntest("changes", async ({ scene, player, step }) => {
    await scene.place({ "0 0 0": "stone", "0 1 0": "lever[face=floor]" }); await player.use("0 1 0"); await step(2)
    run++; if (run > 1) await step(run === 4 ? 2 : 1); if (run > 1) await player.break("0 1 0"); await step(1) })`)
  const twoWays = await project.mpt("test", "-e", "correct", "--repeat", "4")
  expect(twoWays.text).toMatch(/flaky: changes.*\n {2}1 pass, 3 fail in 4 runs\n {2}2 times fail: tick 5, .*\n {2}once fail: tick 6, /)
})

test.concurrent("another program can list tests, run one and stop a run", async () => {
  const { text } = await recorded.script(`
    const runner = new Runner(process.cwd() + "/tests")
    const { engines, tests } = await runner.list()
    const lever = tests.find(({ name }) => name === "a lever turns a lamp on and off")
    const source = (await runner.source(lever.file)).split("\\n")[lever.line - 1]
    const progress = []
    for await (const step of runner.run({ engine: "wrong", ...lever }, new AbortController().signal)) progress.push(step)
    const stop = new AbortController()
    const afterStop = []
    for await (const step of runner.run({ engine: "hang" }, stop.signal)) {
      if (stop.signal.aborted) afterStop.push(step.kind)
      if (step.kind === "started") stop.abort()
    }
    console.log(JSON.stringify({ engines, count: tests.length, lever, source, progress, afterStop }))`)
  const test = { file: "tests/redstone.test.ts", name: "a lever turns a lamp on and off" }
  const { afterStop, ...result } = JSON.parse(text)
  expect(afterStop).not.toContain("finished")
  expect(result).toMatchObject({
    engines: expect.arrayContaining(["correct", "wrong"]),
    count: 6,
    lever: test,
    source: expect.stringContaining('test("a lever turns a lamp on and off"'),
    progress: [
      { kind: "phase", name: "Starting wrong" },
      { kind: "queued", tests: [test] },
      { kind: "started", test },
      { kind: "phase", name: "Running the tests" },
      { kind: "finished", test, outcome: "fail", reason: expect.stringContaining("tick 9") },
    ],
  })
})

test.concurrent.each(["onTestRunStart", "onTestModuleQueued", "onTestCaseReady"])("a stop at %s ends the run, also in a worker that does not listen yet", async (moment) => {
  const project = new Project()
  project.workers = 2
  const hook = join(project.folder, "hook.mjs")
  writeFileSync(hook, `import { existsSync, mkdirSync } from "node:fs"
const isFirst = () => { try { mkdirSync("first"); return true } catch { return false } }
if (process.argv[1]?.endsWith("/workers/forks.js") && !isFirst()) while (!existsSync("stopped")) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10)`)
  project.nodeOptions = `--import ${pathToFileURL(hook)}`
  const { text } = await project.script(`
    const { writeFileSync } = await import("node:fs")
    const { runTests } = await import(${JSON.stringify(new URL("./start.ts", import.meta.url).href)})
    const stop = new AbortController()
    const finished = []
    const reporter = {
      onTestCaseResult: (test) => { if (test.meta().mpt) finished.push(test.name) },
      ${moment}: () => { stop.abort(); writeFileSync("stopped", "") },
    }
    await runTests({ mode: "test", engines: ["hang"], from: process.cwd() + "/tests" }, reporter, stop.signal)
    console.log(JSON.stringify({ stopped: stop.signal.aborted, finished }))`)
  expect(JSON.parse(text)).toEqual({ stopped: true, finished: [] })
})

test.concurrent("a broken test file is an error, not an empty success", async () => {
  const project = new Project("empty")
  project.write("a.test.ts", "throw new Error('cannot load')")
  expect(await project.mpt("test", "-e", "correct")).toMatchObject({ code: 1, text: expect.stringContaining("tests/a.test.ts: cannot load") })
  project.write("a.test.ts", `${press("same")}\n${press("same")}`)
  expect(await project.mpt("test", "-e", "correct")).toMatchObject({ code: 1, text: expect.stringContaining("would share one run file") })
  project.write("a.test.ts", "")
  expect((await project.mpt("test", "-e", "correct")).code).toBe(1)
  project.write("a.test.ts", press("one"))
  project.takeResults(pressed)
  project.write("b.test.ts", "throw new Error('cannot load')")
  expect(await project.mpt("test", "-e", "correct")).toMatchObject({ code: 1, text: expect.stringContaining("1 pass on correct") })
})

test.concurrent("a reason names a file as the project does, because others may read it", async () => {
  const project = new Project("empty")
  project.write("a.test.ts", `test("one", async ({ player, step }) => {
  await player.attack("cow")
  await step()
})`)
  const { text } = await project.mpt("explore", "tests/a.test.ts", "-e", "correct")
  expect(project.runs().map(({ reason }) => reason)).toEqual(["internal: there is no cow (tests/a.test.ts:3)"])
  expect(text).toContain("  internal: there is no cow (tests/a.test.ts:3)")
})

test.concurrent("runs in different folders do not disturb each other", async () => {
  const projects = ["correct", "wrong", "correct", "static"].map((engine) => {
    const project = new Project()
    project.workers = 2
    project.takeResults(recorded)
    return { project, engine }
  })
  const results = await Promise.all(projects.map(({ project, engine }) => project.mpt("test", "-e", engine)))
  expect(results.map(({ text }) => text.trim().split("\n").at(-1)!.replace(/ in .*/, ""))).toEqual([
    "6 pass on correct",
    "3 pass, 3 fail on wrong",
    "6 pass on correct",
    "6 fail on static",
  ])
  for (const { project } of projects) {
    expect(project.runs()).toHaveLength(6)
    expect(await until(() => project.processes().length === 0)).toBe(true)
  }
})

test.concurrent.each(["SIGKILL", "SIGTERM", "SIGINT"] as const)("killing the runner with %s leaves no process behind", async (signal) => {
  const project = new Project()
  project.workers = 2
  project.engine("stuck", "hang", { stubborn: true })
  const runner = project.spawn("test", "-e", "stuck")
  const exited = once(runner, "exit")
  const started = () => project.processes().length >= 4
  expect(await until(started)).toBe(true)
  runner.kill(signal)
  await exited
  expect(await until(() => project.processes().length === 0)).toBe(true)
})

test.concurrent("an engine is built again before every run", async () => {
  const project = new Project("empty")
  project.write("a.test.ts", press("one"))
  project.takeResults(pressed)
  const { server, ...correct } = fakeEngine("correct", { marker: project.folder })
  const build = ["bash", "-c", `echo built >> builds; ln -sf ${process.execPath} server`]
  const built = { ...correct, cwd: ".", server: ["./server", ...server.slice(1)], before: [build] }
  writeFileSync(join(project.folder, "engines.json"), JSON.stringify({ built }))
  expect((await project.mpt("engines")).text).toContain("built: ready to start")
  for (const _ of [1, 2]) expect((await project.mpt("test", "-e", "built")).text).toMatch(/^1 pass on built/)
  expect(readFileSync(join(project.folder, "builds"), "utf8")).toBe("built\nbuilt\n")
})

test.concurrent("a run uses the test player that started early, and starts one itself when that has ended", async () => {
  const project = new Project("empty")
  project.write("a.test.ts", press("one"))
  project.takeResults(pressed)
  const starts = join(project.folder, "starts")
  const { player, ...correct } = fakeEngine("correct", { marker: project.folder })
  const counted = { ...correct, cwd: ".", player: ["bash", "-c", `echo started >> starts; exec "$@"`, "player", ...player] }
  const failing = { ...counted, player: ["bash", "-c", `echo started >> starts; [ "$(wc -l < starts)" -gt 1 ] || exit 1; exec "$@"`, "player", ...player] }
  writeFileSync(join(project.folder, "engines.json"), JSON.stringify({ counted, failing }))
  expect((await project.mpt("test", "-e", "counted")).text).toMatch(/^1 pass on counted/)
  expect(readFileSync(starts, "utf8")).toBe("started\n")
  writeFileSync(starts, "")
  expect((await project.mpt("test", "-e", "failing")).text).toMatch(/^1 pass on failing/)
  expect(readFileSync(starts, "utf8")).toBe("started\nstarted\n")
})

test.concurrent("only commands that play tests wait for Vitest to load", async () => {
  const project = new Project()
  const loaded = join(project.folder, "loaded")
  const hook = join(project.folder, "hook.mjs")
  writeFileSync(hook, `import { appendFileSync } from "node:fs"
import { registerHooks } from "node:module"
registerHooks({ load(url, context, next) { if (url.includes("/vitest/")) appendFileSync(${JSON.stringify(loaded)}, url + "\\n"); return next(url, context) } })`)
  project.nodeOptions = `--import ${pathToFileURL(hook)}`
  for (const args of [["--help"], ["engines"], ["live", "list"], ["schematic", "--help"], ["why", "--help"], ["fuzz", "--help"], ["codegen", "--help"]]) {
    expect((await project.mpt(...args)).code, args.join(" ")).toBe(0)
    expect(existsSync(loaded), args.join(" ")).toBe(false)
  }
  await project.mpt("explore", "tests/blocks.test.ts", "-e", "correct")
  expect(existsSync(loaded)).toBe(true)
})

test.concurrent("only the files that are asked for decide how many workers start", () => {
  const { folder } = new Project()
  const names = (...parts: string[]) => testFiles(join(folder, "tests"), parts).map((path) => basename(path)).sort()
  expect(names()).toEqual(["blocks.test.ts", "redstone.test.ts"])
  expect(names("redst")).toEqual(["redstone.test.ts"])
  expect(names("nothing")).toEqual([])
})

test.concurrent("an engine that cannot start is one short message", async () => {
  const project = new Project()
  writeFileSync(join(project.folder, "engines.json"), JSON.stringify({ gone: { server: ["./gone"], player: ["node"], hint: "build it" } }))
  const missing = await project.mpt("test", "-e", "gone")
  expect(missing).toEqual({ code: 1, text: `error: cannot start gone: ${project.folder}/gone does not exist, build it\n\nno test ran\n` })
  const refused = { server: ["node"], player: ["node"], before: [["bash", "-c", "echo not allowed >&2; exit 1"]] }
  writeFileSync(join(project.folder, "engines.json"), JSON.stringify({ refused }))
  expect((await project.mpt("test", "-e", "refused")).text).toBe("error: cannot start refused: not allowed\n\nno test ran\n")
})

test.concurrent("whoever runs tests hears how a server is prepared, and why no test ran", async () => {
  const project = new Project("empty")
  project.write("a.test.ts", press("one"))
  const { server, ...correct } = fakeEngine("correct", { marker: project.folder })
  const say = (text: string, code = 0) => ["bash", "-c", `echo ${text} >&2; exit ${code}`]
  const step = (doing: string, command: string[]) => ({ doing, command })
  const engines = {
    offline: { ...correct, server, before: [step("Building the server", say("compiling")), step("Building its driver", say("'failed to resolve address for github.com'", 101))] },
    dying: { ...correct, server: [process.execPath, "-e", "console.error('no memory'); process.exit(3)"] },
    slow: { ...correct, server, before: [step("Building the server", ["sleep", "600"])] },
  }
  writeFileSync(join(project.folder, "engines.json"), JSON.stringify(engines))
  const { text } = await project.script(`
    const runner = new Runner(process.cwd() + "/tests")
    for (const engine of ["offline", "dying", "slow"]) {
      const seen = []
      const stop = new AbortController()
      try {
        for await (const progress of runner.run({ engine, steps: true }, stop.signal)) {
          seen.push(progress)
          if (engine === "slow") stop.abort()
        }
      } catch ({ message }) {
        seen.push({ message })
      }
      console.log(JSON.stringify(seen))
    }`)
  const [offline, dying, slow] = text.trim().split("\n").map((line) => JSON.parse(line) as ({ kind: string; text?: string } & { message?: string })[])
  expect(offline).toEqual([
    { kind: "phase", name: "Building the server" },
    { kind: "log", text: "compiling\n" },
    { kind: "phase", name: "Building its driver" },
    { kind: "log", text: "failed to resolve address for github.com\n" },
    { message: "Building its driver failed, so no test ran. It needs the internet and could not reach it. Check the connection, then run it again." },
  ])
  expect(dying!.at(-1)!.message).toMatch(/^dying did not start, so no test ran: /)
  expect(dying!.map(({ text }) => text ?? "").join("")).toContain("no memory")
  expect(slow).toEqual([{ kind: "phase", name: "Building the server" }])
})
