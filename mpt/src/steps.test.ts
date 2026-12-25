import { afterAll, expect, test } from "vitest"
import type { Operation } from "./protocol.ts"
import { Project, removeProjects } from "./fake/project.ts"
import type { RunProgress } from "./runner.ts"

afterAll(removeProjects)

const BODY = `import { twice } from "./helper.ts"
interface Unused {
  // Lines that are gone after the types are removed.
  a: string
}

const click = async (player: { use(pos: string): Promise<void> }): Promise<void> => {
  await player.use("0 1 0")
}

test("a", async ({ scene, player, step, until, check }) => {
  await scene.place({ "0 0 0": "stone", "0 1 0": "lever[face=floor]", "1 0 0": "redstone_lamp" })
  await click(player)
  await until({ "1 0 0": "redstone_lamp[lit=true]" }, { max: 5 })
  check("lamp", player.block("1 0 0"))
  await twice(player)
  await step(2)
  check("ticks", 2)
})
`

function example(): Project {
  const project = new Project("empty")
  project.write("a.test.ts", BODY)
  project.write("helper.ts", "export async function twice(player) {\n  await player.use(\"0 1 0\")\n  await player.use(\"0 1 0\")\n}")
  return project
}

const lineOf = (project: Project, text: string): number =>
  project.read("a.test.ts").split("\n").findIndex((line) => line.includes(text)) + 1

test.concurrent("a run file says which line asked for each operation and check", async () => {
  const project = example()
  await project.mpt("explore", "tests/a.test.ts", "-e", "correct")
  const [run] = project.runs()
  const lines = [`player.use("0 1 0")`, "await until", "await twice", "await twice", "await step"].map((text) => lineOf(project, text))
  expect(run!.operations.map(({ source }) => source?.line)).toEqual([undefined, ...lines])
  expect(run!.checks.map(({ source }) => source!.line)).toEqual([lineOf(project, `check("lamp"`), lineOf(project, `check("ticks"`)])
  expect(run!.operations[1]!.source).toMatchObject({ file: "tests/a.test.ts", column: expect.any(Number) })

  await project.mpt("record", "-e", "reference")
  expect(project.read("a.expected")).not.toMatch(/source|a\.test\.ts/)
})

test.concurrent("whoever runs a test hears each step, and together they are the run file", async () => {
  const project = example()
  await project.mpt("record", "-e", "reference")
  const { text } = await project.script(`
    const runner = new Runner(process.cwd() + "/tests")
    for await (const progress of runner.run({ engine: "wrong", steps: true }, new AbortController().signal)) console.log(JSON.stringify(progress))
  `)
  const all = text.trim().split("\n").map((line) => JSON.parse(line) as RunProgress)
  expect(all.map(({ kind }) => kind).filter((kind) => kind !== "step")).toEqual(["phase", "queued", "started", "phase", "finished"])
  expect(all.flatMap((progress) => (progress.kind === "phase" ? [progress.name] : []))).toEqual(["Starting wrong", "Running the tests"])
  expect(all.at(-1)!.kind).toBe("finished")
  const steps = all.flatMap((progress) => (progress.kind === "step" ? [progress.step] : []))
  const [run] = project.runs().filter(({ engineName }) => engineName === "wrong")

  expect(steps[0]).toMatchObject({ kind: "begin", players: ["Tester"], engine: run!.engine, ...pick(run!.comparison!) })
  const operations = steps.flatMap((step) => (step.kind === "operation" ? [step.operation] : []))
  const atStart = (operation: Operation) => ("until" in operation ? { ...operation, ticks: 0 } : operation)
  expect(operations).toEqual(run!.operations.map(atStart))
  expect(steps.flatMap((step) => (step.kind === "scene" ? [step.scene] : []))).toEqual([run!.scene])
  const ticks = steps.flatMap((step) => (step.kind === "tick" ? [step] : []))
  expect(ticks.map(({ tick }) => tick)).toEqual(Array.from({ length: run!.lastTick }, (_, index) => index + 1))
  expect(ticks.flatMap(({ observed }) => observed.Tester)).toEqual(run!.observed.Tester)
  const checks = steps.flatMap((step) => (step.kind === "check" ? [step] : []))
  expect(checks.map(({ check }) => check)).toEqual(run!.checks)
  expect(checks.map(({ equal }) => equal)).toEqual([true, true])
})

const pick = ({ expected, expectedChecks }: { expected: unknown; expectedChecks?: unknown }) => ({ expected, expectedChecks })
