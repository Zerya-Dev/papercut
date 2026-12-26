import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { afterAll, expect, test } from "vitest"
import type { Engine } from "./engines.ts"
import { fakeEngine } from "./fake/engine.ts"
import { Project, removeProjects } from "./fake/project.ts"
import type { Behaviour } from "./fake/world.ts"
import { type Body, run } from "./run.ts"
import { Session } from "./session.ts"

const open: Session[] = []

afterAll(async () => {
  await Promise.all(open.map((session) => session.close()))
  removeProjects()
})

async function play(behaviours: Behaviour[], body: Body) {
  const chain = behaviours.map((behaviour) => fakeEngine(behaviour))
  const engine: Engine = chain.length === 1 ? chain[0]! : { ...chain[0]!, name: behaviours.join("+"), chain }
  const session = await Session.start(engine)
  open.push(session)
  const { file, stopped } = await run(session, { file: "a.test.ts", name: "a" }, {}, body)
  return { session, stopped, checks: Object.fromEntries(file.checks.map(({ name, value }) => [name, value])), operations: file.operations.map(({ kind }) => kind) }
}

const LAMP = { "0 0 0": "stone", "0 1 0": "lever[face=floor]", "1 0 0": "redstone_lamp" }
const saved = (world: string) => join(world, "blocks.json")

test.concurrent("each restart goes on to the next server with the same world, and the last one stays", async () => {
  const { stopped, checks, session } = await play(["correct", "static", "wrong"], async ({ scene, player, server, step, check }) => {
    await scene.place(LAMP)
    await player.use("0 1 0")
    await step(2)
    await server.restart()
    await player.join()
    check("lamp after the first server", player.block("1 0 0"))
    await player.use("0 1 0")
    await step(6)
    check("lamp on the server that ignores clicks", player.block("1 0 0"))
    await server.restart()
    await server.restart()
    await player.join()
    await player.use("0 1 0")
    await step(3)
    check("lamp on the server that is too early", player.block("1 0 0"))
  })
  expect(stopped).toBeUndefined()
  expect(checks).toEqual({
    "lamp after the first server": "redstone_lamp[lit=true]",
    "lamp on the server that ignores clicks": "redstone_lamp[lit=true]",
    "lamp on the server that is too early": "redstone_lamp[lit=false]",
  })
  expect(session.hello.engine).toBe("fake-wrong")
})

test.concurrent("a server that does not say where its world is cannot give it away or take one", async () => {
  const body: Body = async ({ server }) => server.restart()
  expect((await play(["own-format"], body)).stopped).toBeUndefined()
  expect((await play(["own-format", "correct"], body)).stopped).toMatchObject({
    outcome: "unsupported",
    message: expect.stringContaining("fake-own-format cannot give its world to correct"),
  })
  expect((await play(["correct", "own-format"], body)).stopped).toMatchObject({
    outcome: "unsupported",
    message: expect.stringContaining("fake-own-format cannot go on with the world of another server"),
  })
  expect((await play(["own-format"], ({ server, check }) => check("world", server.world))).stopped).toMatchObject({ outcome: "unsupported" })
})

test.concurrent("the test may change the world while no server runs", async () => {
  const { checks, operations } = await play(["correct"], async ({ scene, player, server, check }) => {
    await scene.place(LAMP)
    await server.stop()
    writeFileSync(saved(server.world), readFileSync(saved(server.world), "utf8").replace("lit=false", "lit=true"))
    await server.start()
    await player.join()
    check("lamp", player.block("1 0 0"))
  })
  expect(checks).toEqual({ lamp: "redstone_lamp[lit=true]" })
  expect(operations.filter((kind) => kind !== "step")).toEqual(["join", "stop", "start", "join"])
})

test.concurrent("a killed server saves nothing", async () => {
  const { stopped, checks } = await play(["correct"], async ({ scene, player, server, step, check }) => {
    await scene.place(LAMP)
    await server.restart()
    await player.join()
    await player.use("0 1 0")
    await step(1)
    check("before", player.block("1 0 0"))
    await server.stop({ kill: true })
    await server.start()
    await player.join()
    check("after", player.block("1 0 0"))
  })
  expect(stopped).toBeUndefined()
  expect(checks).toEqual({ before: "redstone_lamp[lit=true]", after: "redstone_lamp[lit=false]" })
})

test.concurrent("a server may refuse a world, and the test goes on", async () => {
  const { stopped, checks } = await play(["correct"], async ({ scene, player, server, check }) => {
    await scene.place(LAMP)
    await server.stop()
    check("refuses the world as it is", await server.refuses())
    const whole = readFileSync(saved(server.world), "utf8")
    writeFileSync(saved(server.world), whole.slice(0, 20))
    check("refuses half a world", await server.refuses())
    writeFileSync(saved(server.world), whole)
    await server.start()
    check("refuses beside a running server", await server.refuses())
    await player.join()
    check("lamp", player.block("1 0 0"))
  })
  expect(stopped).toBeUndefined()
  expect(checks).toEqual({
    "refuses the world as it is": false,
    "refuses half a world": true,
    "refuses beside a running server": false,
    lamp: "redstone_lamp[lit=false]",
  })
})

test.concurrent.each<[string, string, Body]>([
  ["stop twice", "does not run", async ({ server }) => (await server.stop(), await server.stop())],
  ["start twice", "runs already", async ({ server }) => server.start()],
  ["step while no server runs", "the server is stopped", async ({ server, step }) => (await server.stop(), await step(1))],
])("a test cannot %s", async (_, message, body) => {
  expect((await play(["correct"], body)).stopped?.message).toContain(message)
})

test.concurrent("the engines of a chain are named with a plus", async () => {
  const project = new Project("empty")
  project.write("chain.test.ts", `
test("lamp: goes on after a restart", async ({ scene, player, server, step }) => {
  await scene.place({ "0 0 0": "stone", "0 1 0": "lever[face=floor]", "1 0 0": "redstone_lamp" })
  await server.restart()
  await player.join()
  await player.use("0 1 0")
  await step(3)
  await player.use("0 1 0")
  await step(8)
})`)
  const recorded = await project.mpt("record", "-e", "reference")
  expect(recorded, recorded.text).toMatchObject({ code: 0 })
  const passed = await project.mpt("test", "-e", "correct+reference", "-e", "wrong+correct")
  expect(passed, passed.text).toMatchObject({ code: 0 })
  const failed = await project.mpt("test", "-e", "correct+wrong")
  expect(failed).toMatchObject({ code: 1, text: expect.stringContaining("correct+wrong") })
  const unknown = await project.mpt("test", "-e", "correct+nobody")
  expect(unknown.text).toContain('unknown engine "nobody"')
})
