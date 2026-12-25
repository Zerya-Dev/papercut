import { existsSync, readFileSync, renameSync, rmSync } from "node:fs"
import { join } from "node:path"
import { setTimeout as sleep } from "node:timers/promises"
import { afterAll, expect, test } from "vitest"
import type { RunFile } from "../protocol.ts"
import { Project, removeProjects, until } from "../fake/project.ts"

const LAMP = ["0,0,0=stone", "0,1,0=lever[face=floor]", "1,0,0=redstone_lamp"]

const live = async (project: Project, ...args: string[]): Promise<string> => (await project.mpt("live", ...args)).text

afterAll(removeProjects)

test.concurrent("each command answers with what is new, and the run file follows", async () => {
  const project = new Project("empty")
  expect(await project.mpt("live", "start", "-e", "correct")).toMatchObject({ code: 0, text: expect.stringContaining('session "default" is running') })
  await live(project, "place", ...LAMP)
  await live(project, "use", "0,1,0")
  expect(await live(project, "step", "2")).toBe(`tick 1 to 3
  tick 2  0 1 0  lever[face=floor,facing=north,powered=true]
  tick 2  1 0 0  redstone_lamp[lit=true]
`)
  expect(await live(project, "look")).toBe(`tick 3, Tester sees
y 1
  x    0 1
  z 0  l .
y 0
  x    0 1
  z 0  s r
  l  lever[face=floor,facing=north,powered=true]
  s  stone
  r  redstone_lamp[lit=true]
`)
  expect(project.runs()).toMatchObject([{ engineName: "correct", lastTick: 3, outcome: "explored" }])
  expect(await live(project, "step")).toBe("tick 3 to 4, nothing changed\n")
  expect(await live(project, "undo", "3")).toBe("undid 3, 0 left\ntick 1, nothing changed\n")
  expect(await live(project, "look", "1,0,0")).toContain("redstone_lamp[lit=false]")
  expect(await live(project, "place", "-1,0,0=stone")).toContain("scene of 4 blocks")
  expect(await live(project, "look", "-1,0,0")).toContain("\nstone")
  expect(await live(project, "place", "0,5,0=cheese")).toContain("nothing placed, scene refused: unknown block cheese")
  expect(await live(project, "status")).toContain("4 blocks in the scene")
  expect(await live(project, "reset")).toContain("empty world")
  expect(await live(project, "look")).toContain("only air")
  expect(await live(project, "stop")).toBe("stopped\n")
  expect(project.processes()).toEqual([])
  expect(await project.mpt("live", "step")).toMatchObject({ code: 2, text: expect.stringContaining("is not running") })
})

test.concurrent("two engines at once show where they first differ", async () => {
  const project = new Project("empty")
  await live(project, "start", "-e", "correct", "-e", "wrong")
  await live(project, "place", ...LAMP)
  await live(project, "use", "0,1,0")
  expect(await live(project, "step", "6")).toContain("correct and wrong changed the same blocks so far")
  await live(project, "command", "time set day")
  expect(await live(project, "step")).toContain(`correct and wrong changed the same blocks so far
correct and wrong sent different messages, first at tick 8, message to Tester
  correct: did time set day
  wrong: unknown command time set day`)
  await live(project, "use", "0,1,0")
  const answer = await live(project, "step", "10")
  expect(answer).toContain("correct and wrong first differ at tick 11, 1 0 0\n  correct: no change")
  expect(answer).toContain("  wrong: redstone_lamp[lit=false]")
  await live(project, "stop")
})

test.concurrent("a saved session is a test that passes, also with two players and a wait in vain", async () => {
  const project = new Project("empty")
  await live(project, "start", "-e", "reference")
  await live(project, "place", ...LAMP)
  await live(project, "use", "0,1,0")
  await live(project, "until", "1,0,0=redstone_lamp[lit=true]")
  await live(project, "until", "1,0,0=stone", "--max", "3")
  await live(project, "step")
  await live(project, "use", "0,1,0", "--as", "Alex")
  await live(project, "step", "6")
  expect(await live(project, "save", "my-lamp", "--dir", "tests")).toContain('saved "my lamp" in tests/my-lamp.test.ts')
  expect(await live(project, "save", "my-lamp", "--dir", "tests")).toContain("already has a test")
  expect(await live(project, "save", "my-lamp", "--dir", "tests", "--title", "again")).toContain('saved "again"')
  await live(project, "stop")

  expect(project.read("my-lamp.test.ts")).toContain(`test("my lamp", { players: ["Tester", "Alex"] }, async ({ scene, players, step, until }) => {
  await scene.place({
    "0 0 0": "stone",
    "0 1 0": "lever[face=floor]",
    "1 0 0": "redstone_lamp",
  })
  await players.Tester.use("0 1 0")
  await until({ "1 0 0": "redstone_lamp[lit=true]" }, { max: 100 })
  await step(4)
  await players.Alex.use("0 1 0")
  await step(6)
})`)
  expect(await project.mpt("record", "-e", "reference")).toMatchObject({ code: 0, text: expect.stringMatching(/^2 recorded/m) })
  expect(await project.mpt("test", "-e", "correct")).toMatchObject({ code: 0, text: expect.stringMatching(/^2 pass/) })
  expect(await project.mpt("test", "-e", "wrong")).toMatchObject({ code: 1 })
})

test.concurrent("a run file plays again on another engine", async () => {
  const project = new Project()
  await project.mpt("explore", "tests/redstone.test.ts", "-e", "correct", "-t", "a lever turns")
  const run = join(project.folder, ".mpt/runs/tests/redstone/a-lever-turns-a-lamp-on-and-off.correct.json")
  expect(await project.mpt("replay", run, "-e", "reference")).toMatchObject({
    code: 0,
    text: expect.stringContaining("reference changed the same blocks as the run on correct"),
  })
  expect((await project.mpt("replay", run, "-e", "wrong")).text).toContain("wrong differs from the run on correct at tick 9, 1 0 0")
  await live(project, "start", "-e", "correct")
  expect(await live(project, "load", run)).toContain("redstone_lamp[lit=true]")
  await live(project, "stop")
})

test.concurrent("sessions with other names and in other worktrees do not disturb each other", async () => {
  const [one, two] = [new Project("empty"), new Project("empty")]
  await Promise.all([live(one, "start", "-e", "correct"), live(one, "start", "-e", "correct", "-s", "b"), live(two, "start", "-e", "correct")])
  expect(await one.mpt("live", "start", "-e", "correct")).toMatchObject({ code: 2, text: expect.stringContaining("already running") })
  await Promise.all([live(one, "place", "0,0,0=stone"), live(one, "place", "-s", "b", "0,0,0=redstone_lamp"), live(two, "step", "4")])
  expect(await live(one, "look", "0,0,0")).toContain("\nstone\n")
  expect(await live(one, "look", "0,0,0", "-s", "b")).toContain("redstone_lamp")
  expect(await live(two, "look")).toBe("tick 5, Tester sees\nonly air\n")
  expect(await live(one, "stop")).toBe("stopped\n")
  expect(await live(one, "list")).toMatch(/^b\n/)
  await Promise.all([live(one, "stop", "-s", "b"), live(two, "stop")])
  expect([...one.processes(), ...two.processes()]).toEqual([])
})

test.concurrent("a dead server is reported, and undo brings a new one", async () => {
  const project = new Project("empty")
  await live(project, "start", "-e", "correct", "-e", "crash")
  await live(project, "place", ...LAMP)
  await live(project, "use", "0,1,0")
  const answer = await live(project, "step")
  expect(answer).toContain("correct: tick 1 to 2")
  expect(answer).toContain("crash stopped, go on with: mpt live undo, reset or restart")
  expect(await live(project, "undo", "2")).toContain("correct and crash changed the same blocks so far")
  await live(project, "stop")
})

test.concurrent("asking for the status never ends a session, not even while it starts", async () => {
  const project = new Project("empty")
  const start = project.mpt("live", "start", "-e", "correct")
  let hasStarted = false
  void start.then(() => (hasStarted = true))
  while (!hasStarted) await live(project, "status")
  expect(await start).toMatchObject({ code: 0, text: expect.stringContaining("runs") })

  const socket = join(project.folder, ".mpt/live/default.sock")
  renameSync(socket, `${socket}.away`)
  expect(await project.mpt("live", "status")).toMatchObject({ code: 2 })
  expect(await project.mpt("live", "list")).toMatchObject({ code: 0 })
  // Longer than the session takes to notice that its file is gone.
  await sleep(1_500)
  renameSync(`${socket}.away`, socket)
  expect(await live(project, "status")).toContain("0 operations")
  await live(project, "stop")
})

test.concurrent("nothing stays when a session is forgotten, killed or loses its worktree", async () => {
  const [idle, killed, removed] = [new Project("empty"), new Project("empty"), new Project("empty")]
  await Promise.all([
    live(idle, "start", "-e", "correct", "--idle", "0.02"),
    live(killed, "start", "-e", "correct"),
    live(removed, "start", "-e", "correct"),
  ])
  const { pid } = JSON.parse(readFileSync(join(killed.folder, ".mpt/live/default.json"), "utf8")) as { pid: number }
  process.kill(pid, "SIGKILL")
  rmSync(join(removed.folder, ".mpt"), { recursive: true })
  for (const project of [idle, killed, removed]) expect(await until(() => project.processes().length === 0)).toBe(true)
  expect(existsSync(join(idle.folder, ".mpt/live/default.sock"))).toBe(false)
  expect(await live(killed, "step")).toContain("was killed")
  expect(await live(killed, "start", "-e", "wrong")).toContain("runs")
  expect(killed.runs()).toMatchObject([{ engineName: "wrong" }])
  await live(killed, "stop")
})

test.concurrent("wrong input is refused before it reaches the world", async () => {
  const project = new Project("empty")
  await live(project, "start", "-e", "correct")
  for (const [args, message] of [
    [["place", "0,0,0"], "not a block with a position"],
    [["use", "0,0"], "position"],
    [["use", "0,0,0", "--face", "top"], "not a face"],
    [["step", "0"], "not a whole number"],
    [["fly"], 'unknown command "live fly"'],
    [["look", "--as", "Nobody"], "Nobody is not in the world"],
    [["step", "-s", "../x"], "not a session name"],
  ] as const) {
    expect(await project.mpt("live", ...args)).toMatchObject({ code: 2, text: expect.stringContaining(message) })
  }
  expect(await live(project, "status")).toContain("0 operations")
  await live(project, "stop")
  const files: RunFile[] = project.runs()
  expect(files).toHaveLength(1)
})
