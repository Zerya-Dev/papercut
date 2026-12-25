import { once } from "node:events"
import { cpSync, existsSync, readFileSync, writeFileSync } from "node:fs"
import { basename, join } from "node:path"
import { afterAll, beforeAll, expect, test } from "vitest"
import { fakeEngine } from "./fake/engine.ts"
import { Project, removeProjects, until } from "./fake/project.ts"
import { testFiles } from "./files.ts"

let recorded: Project
let recording: { code: number | null; text: string }

beforeAll(async () => {
  recorded = new Project()
  recording = await recorded.mpt("record", "-e", "reference")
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
  await project.mpt("record", "blocks", "-e", "reference")
  const names = project.runs().map(({ test }) => `blocks.test.ts > ${test.name}`)
  const test = (list: string[], behaviour: "unsupported" | "correct", ...args: string[]) => {
    writeFileSync(join(project.folder, "gaps.txt"), list.join("\n"))
    project.engine("listed", behaviour, { unsupported: "gaps.txt" })
    return project.mpt("test", ...args, "-e", "listed", "-e", "correct")
  }
  const [first, ...others] = [...new Set(names)]
  const known = await test([first!, ...others], "unsupported", "blocks")
  expect(known).toMatchObject({ code: 0, text: expect.stringMatching(/^2 unsupported tests are on the engine's list of known gaps. They do not count as passes.\n\n2 pass, 2 unsupported on /) })
  expect(await test(others, "unsupported", "blocks")).toMatchObject({ code: 1, text: expect.stringContaining(`unsupported: ${first!.split(" > ")[1]}`) })
  expect(await test([first!], "correct", "blocks")).toMatchObject({ code: 1, text: expect.stringContaining(`remove "${first}" from gaps.txt: the test is supported now (pass)`) })
  expect(await test(["blocks.test.ts > gone"], "correct", "blocks")).toMatchObject({ code: 0 })
  expect((await test(["blocks.test.ts > gone"], "correct")).text).toContain(`remove "blocks.test.ts > gone" from gaps.txt: there is no such test`)
})

test.concurrent("a test after one that broke the server gets a new server", async () => {
  const project = new Project("empty")
  project.write("a.test.ts", press("after"))
  await project.mpt("record", "-e", "reference")
  project.write("a.test.ts", `test("stuck", { timeout: 200 }, () => new Promise(() => {}))\n${press("after")}`)
  const { code, text } = await project.mpt("test", "-e", "correct")
  expect(code).toBe(1)
  expect(text).toContain("timeout: 0.2 s passed, outside of any operation")
  expect(text).toMatch(/\n1 pass, 1 error on correct/)
})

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
  expect((await project.mpt("record", "-e", "reference")).text).toContain("a server that does nothing would pass")
  const hashed = `test("nothing is hashed", async ({ scene, player, step, check }) => {
    await scene.place({ "0 0 0": "stone" }); await step(5); check("after 5 ticks", player.digest())
  })`
  project.write("b.test.ts", hashed)
  expect((await project.mpt("record", "-e", "reference", "-t", "hashed")).text).toContain("a server that does nothing would pass")
  expect((await project.mpt("record", "-e", "correct")).text).toContain("correct is not a reference")
  expect((await project.mpt("record", "-e", "reference", "--runs", "4")).code).toBe(2)
  expect(existsSync(join(project.folder, "tests/a.expected"))).toBe(false)
  expect(existsSync(join(project.folder, "tests/b.expected"))).toBe(false)
})

const press = (name: string) => `test("${name}", async ({ scene, player, step }) => {
  await scene.place({ "0 0 0": "stone", "0 1 0": "lever[face=floor]" }); await player.use("0 1 0"); await step(2) })`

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
  project.write("a.test.ts", `let run = 0\ntest("changes", async ({ scene, player, step }) => {
    await scene.place({ "0 0 0": "stone", "0 1 0": "lever[face=floor]" }); await player.use("0 1 0"); await step(2)
    if (++run > 7) await player.break("0 1 0"); await step(1) })`)
  await project.mpt("record", "-e", "reference")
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

test.concurrent("a broken test file is an error, not an empty success", async () => {
  const project = new Project("empty")
  project.write("a.test.ts", "throw new Error('cannot load')")
  expect(await project.mpt("test", "-e", "correct")).toMatchObject({ code: 1, text: expect.stringContaining("tests/a.test.ts: cannot load") })
  project.write("a.test.ts", `${press("same")}\n${press("same")}`)
  expect(await project.mpt("test", "-e", "correct")).toMatchObject({ code: 1, text: expect.stringContaining("would share one run file") })
  project.write("a.test.ts", "")
  expect((await project.mpt("test", "-e", "correct")).code).toBe(1)
  project.write("a.test.ts", press("fine"))
  await project.mpt("record", "-e", "reference")
  project.write("b.test.ts", "throw new Error('cannot load')")
  expect(await project.mpt("test", "-e", "correct")).toMatchObject({ code: 1, text: expect.stringContaining("1 pass on correct") })
})

test.concurrent("an endless loop is an error of its test and the others still run", async () => {
  const project = new Project("empty")
  // Also loading Vitest blocks for a while on a busy machine, and that must not count as a loop.
  project.blockLimit = "3000"
  project.write("a.test.ts", `test("sync", async () => {
  for (;;) {}
})
test("micro", async () => { while (true) await null })
test("caught", async () => { while (true) try { for (;;); } catch {} })
${press("fine")}`)
  project.write("b.test.ts", "while (true) {}")
  const { code, text } = await project.mpt("explore", "tests/a.test.ts", "-e", "correct")
  expect(code).toBe(1)
  const places = [...text.matchAll(/ {2}blocked for 3 s without waiting for anything, stopped at .*\/(a\.test\.ts:\d+)$/gm)]
  expect(places.map(([, place]) => place), text).toEqual(["a.test.ts:3", "a.test.ts:5", "a.test.ts:6"])
  expect(text).toMatch(/1 explored, 3 error on correct/)
  const loading = await project.mpt("explore", "tests/b.test.ts", "-e", "correct")
  expect(loading.code).toBe(1)
  expect(loading.text).toContain("tests/b.test.ts:2")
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
    for (const name of ["redstone", "blocks"]) writeFileSync(join(project.folder, `tests/${name}.expected`), recorded.read(`${name}.expected`))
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

test.concurrent("killing the runner leaves no process behind", async () => {
  for (const signal of ["SIGKILL", "SIGTERM", "SIGINT"] as const) {
    const project = new Project()
    project.engine("stuck", "hang", { stubborn: true })
    const runner = project.spawn("test", "-e", "stuck")
    const exited = once(runner, "exit")
    const started = () => project.processes().length >= 4
    expect(await until(started)).toBe(true)
    runner.kill(signal)
    await exited
    expect(await until(() => project.processes().length === 0), signal).toBe(true)
  }
})

test.concurrent("an engine is built again before every run", async () => {
  const project = new Project("empty")
  project.write("a.test.ts", press("one"))
  await project.mpt("record", "-e", "reference")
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
  await project.mpt("record", "-e", "reference")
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

test("the check of a driver finds one that sends changes a tick late", async () => {
  const { code, text } = await new Project().mpt("driver", "-e", "correct", "-e", "late")
  const [correct, late] = text.split("\nlate\n")
  expect(correct).toContain("ok       a step handles the packets it names and no others")
  expect(late).toContain("FAILED   a step handles the packets it names and no others")
  expect(code).toBe(1)
})
