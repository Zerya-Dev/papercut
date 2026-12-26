import type { ChildProcess } from "node:child_process"
import { once } from "node:events"
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { afterAll, beforeAll, expect, test } from "vitest"
import { fakeEngine } from "../fake/engine.ts"
import { Project, removeProjects, until } from "../fake/project.ts"
import type { RunStep } from "../protocol.ts"
import type { ServerEvent } from "../../viewer/shared/api.ts"
import { advance, type Job } from "../../viewer/shared/job.ts"

afterAll(removeProjects)

const press = (name: string, steps = 2) => `test("${name}", async ({ scene, player, step }) => {
  await scene.place({ "0 0 0": "stone", "0 1 0": "lever[face=floor]" }); await player.use("0 1 0"); await step(${steps}) })`

/** An engine whose program is a word: how its server behaves. Building it means to copy that word. */
class Built extends Project {
  constructor(behaviour: string) {
    super("empty")
    mkdirSync(join(this.folder, "src/deep"), { recursive: true })
    this.save(behaviour)
    const { server, player } = fakeEngine("correct", { marker: this.folder })
    const engines = {
      reference: { ...fakeEngine("correct", { marker: this.folder }), reference: true },
      built: {
        server: ["bash", "-c", `echo start >> starts; exec "$0" "$1" "$(cat program)" "\${@:3}"`, ...server],
        player,
        build: ["bash", "-c", `slow=$(grep -c slow src/deep/main.txt); echo build >> builds; [ "$slow" = 0 ] || sleep 1000; if grep -q broken src/deep/main.txt; then echo "main.txt:1: cannot compile" >&2; exit 1; fi; cp src/deep/main.txt program`],
        watch: ["src/**/*.txt"],
      },
    }
    writeFileSync(join(this.folder, "engines.json"), JSON.stringify(engines))
  }

  save(behaviour: string): void {
    // As editors do it, so the watched file is another one afterwards.
    writeFileSync(join(this.folder, "src/deep/main.tmp"), behaviour)
    renameSync(join(this.folder, "src/deep/main.tmp"), join(this.folder, "src/deep/main.txt"))
  }

  count = (name: string): number => this.read(`../${name}`).split("\n").length - 1
}

class Watching {
  readonly process: ChildProcess
  text = ""

  constructor(project: Project, ...args: string[]) {
    this.process = project.spawn("watch", "-e", "built", ...args)
    for (const stream of [this.process.stdout!, this.process.stderr!]) stream.setEncoding("utf8").on("data", (chunk: string) => (this.text += chunk))
  }

  /** What was printed since `from`, once it holds the wanted text. */
  async says(wanted: string | RegExp, from = 0): Promise<string> {
    const found = await until(() => (typeof wanted === "string" ? this.text.includes(wanted, from) : wanted.test(this.text.slice(from))))
    if (!found) throw new Error(`never said ${wanted}:\n${this.text}`)
    return this.text.slice(from)
  }

  async does(change: () => void, wanted: string | RegExp): Promise<string> {
    const from = this.text.length
    change()
    return this.says(wanted, from)
  }

  async end(): Promise<void> {
    if (this.process.exitCode !== null) return
    const exited = once(this.process, "exit")
    this.process.kill("SIGINT")
    await exited
  }
}

function built(behaviour = "correct"): Built {
  const project = new Built(behaviour)
  project.write("a.test.ts", `${press("one")}\n${press("two")}`)
  project.write("b.test.ts", press("three"))
  return project
}

function recorded(behaviour?: string): Built {
  const project = built(behaviour)
  project.takeResults(reference)
  return project
}

let reference: Built

beforeAll(async () => {
  reference = built()
  expect((await reference.mpt("record", "-e", "reference")).code).toBe(0)
})

const ENDED = /\d played\n/

test.concurrent("a saved test runs only its file, on the server that is already there", async () => {
  const project = recorded()
  const watching = new Watching(project)
  expect(await watching.says("waiting for a change")).toMatch(/built built in .*\n3 pass after .*, 3 played/)
  const text = await watching.does(() => project.write("a.test.ts", `${press("one", 1)}\n${press("two")}`), ENDED)
  expect(text).toMatch(/^changed: tests\/a\.test\.ts\n3 pass after .*, 2 played/)
  expect(await watching.does(() => project.write("a.test.ts", `${press("one")}\n${press("new")}`), ENDED)).toMatch(/\nerror: new .*\n.*no expected result/)
  expect(await watching.does(() => void project.write("a.test.ts", press("one")), ENDED)).toMatch(/2 pass after .*, 1 played/)
  expect(project.count("starts")).toBe(1)
  expect(project.count("builds")).toBe(1)
  await watching.end()
  expect(await until(() => project.processes().length === 0)).toBe(true)
})

test.concurrent("empty lines above a test move the places in it", async () => {
  const project = recorded()
  const source = (...above: string[]) => [...above, `test("one", async ({ player, step }) => {`, `  await player.attack("cow")`, "  await step()", "})"].join("\n")
  project.write("a.test.ts", source())
  const watching = new Watching(project)
  await watching.says("(tests/a.test.ts:3)")
  await watching.says("waiting for a change")
  await watching.does(() => void project.write("a.test.ts", source("", "")), "(tests/a.test.ts:5)")
  await watching.end()
})

test.concurrent("a file that tests import runs all of them, as it is now", async () => {
  const project = recorded()
  writeFileSync(join(project.folder, "tests/steps.ts"), "export const steps = 2")
  project.write("a.test.ts", `import { steps } from "./steps.ts"\n${press("one").replace("step(2)", "step(steps)")}`)
  project.write("b.test.ts", press("three"))
  const watching = new Watching(project)
  await watching.says("waiting for a change")
  const text = await watching.does(() => writeFileSync(join(project.folder, "tests/steps.ts"), "export const steps = 0"), ENDED)
  expect(text).toMatch(/pass -> error: one .*\n.*step\(0\)/)
  expect(text).toContain("2 played")
  await watching.end()
})

test.concurrent("saved code is built, and tests that failed before run first", async () => {
  const project = recorded("static")
  const watching = new Watching(project)
  expect(await watching.says("waiting for a change")).toMatch(/3 fail after/)
  const fixed = await watching.does(() => project.save("correct"), ENDED)
  expect(fixed.match(/(?<=^fail -> pass: )\w+/gm)?.toSorted()).toEqual(["one", "three", "two"])
  expect(fixed).toMatch(/^3 pass after/m)
  expect(project.count("starts")).toBe(2)

  const broken = await watching.does(() => project.save("broken"), "cannot compile")
  expect(broken).not.toContain("played")
  expect(await watching.does(() => project.save("correct"), ENDED)).toMatch(/built built in .*\n3 pass/)
  await watching.end()

  writeFileSync(join(project.folder, "tests/a.expected"), project.read("a.expected").replace(/(?<=^test two$.*)tick 2/ms, "tick 9"))
  await project.mpt("test", "-e", "built")
  // The first round knows from the run files what failed, and the second one from the first.
  const { text } = await project.script(`
    const { writeFileSync } = await import("node:fs")
    const { Watch } = await import(${JSON.stringify(new URL("watch.ts", import.meta.url).href)})
    const watch = new Watch({ engines: ["built"], from: "tests", files: [] })
    const { promise, resolve } = Promise.withResolvers()
    let rounds = 0
    watch.listen((event) => {
      if (event.kind === "finished") console.log(event.entry.title, event.entry.report.outcome)
      if (event.kind !== "end") return
      if (++rounds === 2) resolve()
      else writeFileSync("src/deep/main.txt", "correct ")
    })
    await watch.start()
    await promise
    await watch.close()`)
  const played = text.trim().split("\n")
  expect([played[0], played[3]]).toEqual(["two fail", "two fail"])
  for (const rest of [played.slice(1, 3), played.slice(4)]) expect(rest.toSorted()).toEqual(["one pass", "three pass"])
})

test.concurrent("many saves are one round, and a save stops the build or the test that is going on", async () => {
  const project = recorded()
  const watching = new Watching(project)
  await watching.says("waiting for a change")
  const text = await watching.does(() => {
    // It must see them all at once, also when this process has to wait between two saves.
    watching.process.kill("SIGSTOP")
    for (let index = 0; index < 20; index++) project.save("correct")
    project.write("a.test.ts", press("one"))
    watching.process.kill("SIGCONT")
  }, ENDED)
  expect(text.match(/^changed/gm)).toHaveLength(1)
  expect(project.count("builds")).toBe(2)

  await watching.does(() => project.save("slow"), "changed")
  expect(await until(() => project.count("builds") === 3)).toBe(true)
  expect(await watching.does(() => project.save("correct"), ENDED)).toMatch(/^stopped, .*\nchanged: .*\nbuilt built.*\n2 pass/)

  const steps = join(project.folder, "steps")
  const isPlaying = () => {
    rmSync(steps, { force: true })
    return until(() => existsSync(steps))
  }
  project.write("a.test.ts", `import { writeFileSync } from "node:fs"
test("one", async ({ step }) => { for (;;) { await step(); writeFileSync(${JSON.stringify(steps)}, "") } })`)
  expect(await isPlaying()).toBe(true)
  await watching.does(() => project.save("correct"), "built built")
  expect(await isPlaying()).toBe(true)
  const builds = project.count("builds")
  expect(await watching.does(() => project.write("a.test.ts", press("one")), ENDED)).toMatch(/^stopped, .*\nchanged: .*\n2 pass/)
  expect(project.count("builds")).toBe(builds)
  expect(project.count("starts")).toBe(4)
  await watching.end()
})

test.concurrent("--once-changed ends with the result of the next change", async () => {
  const project = recorded()
  for (const [behaviour, code] of [["static", 1], ["broken", 1], ["correct", 0]] as const) {
    const watching = new Watching(project, "--once-changed")
    await watching.says("waiting for a change")
    const exited = once(watching.process, "exit")
    project.save(behaviour)
    expect((await exited)[0], watching.text).toBe(code)
  }
  expect(await until(() => project.processes().length === 0)).toBe(true)
})

test.concurrent("a listed unsupported test is no failure, until the list is wrong", async () => {
  const project = recorded()
  const engines = JSON.parse(project.read("../engines.json"))
  engines.built.unsupported = "gaps.txt"
  writeFileSync(join(project.folder, "engines.json"), JSON.stringify(engines))
  const listed = (...tests: string[]) => writeFileSync(join(project.folder, "gaps.txt"), tests.join("\n"))
  const next = async (behaviour: string) => {
    const watching = new Watching(project, "--once-changed")
    await watching.says("waiting for a change")
    const from = watching.text.length
    const exited = once(watching.process, "exit")
    project.save(behaviour)
    return { code: (await exited)[0], text: watching.text.slice(from) }
  }
  // The fake server lacks a capability for all tests or for none, so this test says it by itself.
  project.write("b.test.ts", `import { Failure } from ${JSON.stringify(new URL("../failure.ts", import.meta.url).href)}\n${press("three").replace("await step(2)", 'throw new Failure("unsupported", "no such thing")')}`)
  listed("b.test.ts > three")
  expect(await next("correct")).toMatchObject({ code: 0, text: expect.stringMatching(/2 pass, 1 unsupported after .*, 3 played, 1 unsupported as expected/) })
  listed()
  expect(await next("correct")).toMatchObject({ code: 1 })
  listed("b.test.ts > three", "a.test.ts > one")
  expect(await next("correct")).toMatchObject({ code: 1, text: expect.stringContaining('remove "a.test.ts > one" from gaps.txt: the test is supported now (pass)') })
  listed("b.test.ts > three", "a.test.ts > gone")
  expect(await next("correct")).toMatchObject({ code: 1, text: expect.stringContaining('remove "a.test.ts > gone" from gaps.txt: there is no such test') })
})

test.concurrent("the watch goes on when its worker dies while a round is stopped", async () => {
  const project = recorded()
  const watching = new Watching(project)
  await watching.says("waiting for a change")
  const steps = join(project.folder, "steps")
  project.write("a.test.ts", `import { writeFileSync } from "node:fs"
test("one", async ({ step }) => { for (;;) { await step(); writeFileSync(${JSON.stringify(steps)}, "") } })`)
  expect(await until(() => existsSync(steps))).toBe(true)
  const worker = Number(readFileSync(`/proc/${watching.process.pid}/task/${watching.process.pid}/children`, "utf8").split(" ").find((pid) => pid && readFileSync(`/proc/${pid}/cmdline`, "utf8").includes("watch/entry.ts")))
  // It cannot answer any more, so the stop is still under way when it dies.
  process.kill(worker, "SIGSTOP")
  const text = await watching.does(() => {
    project.write("a.test.ts", press("one"))
    setTimeout(() => process.kill(worker, "SIGKILL"), 500)
  }, /\d pass after/)
  expect(text).toMatch(/^changed: tests\/a\.test\.ts/m)
  await watching.end()
})

test.concurrent.each(["SIGKILL", "SIGHUP", "SIGINT"] as const)("after %s no process stays", async (signal) => {
  const project = recorded()
  const watching = new Watching(project)
  await watching.says("waiting for a change")
  expect(project.processes().length).toBeGreaterThan(2)
  const exited = once(watching.process, "exit")
  watching.process.kill(signal)
  await exited
  expect(await until(() => project.processes().length === 0)).toBe(true)
})

test.concurrent("a removed test file loses its results", async () => {
  const project = recorded()
  const watching = new Watching(project)
  await watching.says("waiting for a change")
  expect(await watching.does(() => rmSync(join(project.folder, "tests/a.test.ts")), /waiting|played|no test ran/)).toContain("no test ran")
  expect(await watching.does(() => project.save("correct "), ENDED)).toMatch(/1 pass after/)
  await watching.end()
})

test.concurrent("the viewer shows what the watch plays and can ask it for more", async () => {
  const project = recorded()
  const watching = new Watching(project, "--view")
  await watching.says("waiting for a change")
  const url = /viewer: (\S+)/.exec(watching.text)![1]!
  const events: ServerEvent[] = []
  const stop = new AbortController()
  const { body } = await fetch(`${url}api/events`, { signal: stop.signal })
  const reading = (async () => {
    let text = ""
    for await (const chunk of body!.pipeThrough(new TextDecoderStream())) {
      text += chunk
      const lines = text.split("\n\n")
      text = lines.pop()!
      events.push(...lines.map((line) => JSON.parse(line.replace("data: ", "")) as ServerEvent))
    }
  })().catch(() => {})
  let job: Job | null = null
  const steps: { name: string; engine: string; step: RunStep }[] = []
  const now = () => {
    for (const event of events.splice(0)) {
      if (event.kind === "job-update" && event.update.kind === "progress" && event.update.progress.kind === "step") {
        const { test, engine, step } = event.update.progress
        steps.push({ name: test.name, engine, step })
      }
      if (event.kind === "job") job = event.job
      if (event.kind === "job-update" && job) job = advance(job, event.update)
    }
    return job as Job | null
  }
  expect(await until(() => now()?.status === "done")).toBe(true)
  expect(job).toMatchObject({ id: 1, request: { engine: "built" } })
  // Vitest plays the file that took longer last time first, so the order of two files is chance.
  expect(job!.tests.map(({ file, name, state }) => `${file} ${name} ${state}`).toSorted()).toEqual(["tests/a.test.ts one pass", "tests/a.test.ts two pass", "tests/b.test.ts three pass"])

  steps.length = 0
  project.save("static")
  expect(await until(() => now()?.id === 2 && job?.status === "done")).toBe(true)
  expect(job!.tests.map(({ state }) => state)).toEqual(["fail", "fail", "fail"])
  for (const name of ["one", "two", "three"]) {
    const kinds = steps.filter((each) => each.name === name && each.engine === "built").map(({ step }) => step.kind)
    expect(kinds).toEqual(["begin", "operation", "scene", "tick", "operation", "operation", "tick", "tick"])
  }
  project.save("broken")
  expect(await until(() => now()?.id === 3 && job?.status === "broken")).toBe(true)
  expect(job).toMatchObject({ message: "main.txt:1: cannot compile" })
  project.save("correct")
  expect(await until(() => now()?.id === 4 && job?.status === "done")).toBe(true)

  const request = { engine: "built", file: "tests/a.test.ts", name: "two" }
  const headers = { "Content-Type": "application/json", Origin: new URL(url).origin }
  expect((await fetch(`${url}api/job`, { method: "POST", headers, body: JSON.stringify(request) })).status).toBe(200)
  expect(await until(() => now()?.id === 5 && job?.status === "done")).toBe(true)
  expect(job).toMatchObject({ request, tests: [{ name: "two", state: "pass" }] })

  const packets = await fetch(`${url}api/network?${new URLSearchParams({ file: "tests/b.test.ts", name: "three", engine: "papercut" })}`)
  expect(await packets.json()).toEqual({ state: "none", record: ["papercut", "vanilla"] })

  project.write("a.test.ts", `test("one", async ({ step }) => { for (;;) await step() })`)
  expect(await until(() => now()?.id === 6 && steps.some(({ step }) => step.kind === "tick" && step.tick > 20))).toBe(true)
  const late = new AbortController()
  const reader = (await fetch(`${url}api/events`, { signal: late.signal })).body!.pipeThrough(new TextDecoderStream()).getReader()
  let seen = ""
  while (!seen.includes('"kind":"tick","tick":20')) seen += (await reader.read()).value
  expect(seen).toMatch(/^data: \{"kind":"job","job".*\n\ndata: .*"kind":"begin"/)
  late.abort()
  expect((await fetch(`${url}api/job/stop`, { method: "POST", headers, body: "{}" })).status).toBe(200)
  expect(await until(() => now()?.status === "stopped")).toBe(true)
  project.write("a.test.ts", press("one"))
  expect(await until(() => now()?.id === 7 && job?.status === "done"), JSON.stringify(job) + watching.text).toBe(true)
  expect(project.count("starts")).toBe(3)
  stop.abort()
  await reading
  await watching.end()
})
