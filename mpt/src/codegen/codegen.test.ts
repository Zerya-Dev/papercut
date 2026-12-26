import type { ChildProcess } from "node:child_process"
import { writeFileSync } from "node:fs"
import { connect, type Socket } from "node:net"
import { join } from "node:path"
import { createInterface } from "node:readline"
import { afterAll, expect, test } from "vitest"
import type { FromPerson } from "../fake/gateway.ts"
import { Project, removeProjects, until } from "../fake/project.ts"
import type { Action, Pos } from "../protocol.ts"

afterAll(removeProjects)

/** A person at the fake game, who reads the address from the terminal. */
class Person {
  readonly read: string[] = []
  readonly seen: string[] = []
  text = ""
  readonly #process: ChildProcess
  readonly #ended: Promise<number | null>
  readonly #name: string
  readonly #answered: (() => void)[] = []
  #socket: Socket | undefined

  constructor(project: Project, args: string[], name = "Visitor") {
    this.#name = name
    const process = (this.#process = project.spawn("codegen", "--dir", "tests", "--port", "0", ...args))
    for (const stream of [process.stdout!, process.stderr!]) stream.setEncoding("utf8").on("data", (chunk: string) => (this.text += chunk))
    this.#ended = new Promise((resolve) => process.once("close", resolve))
  }

  async join(): Promise<void> {
    if (!(await until(() => /join with .*:\d+\n/.test(this.text)))) throw new Error(`there is no game to join: ${this.text}`)
    this.#socket = connect(Number(/join with .*:(\d+)\n/.exec(this.text)![1]), "127.0.0.1").on("error", () => {})
    createInterface({ input: this.#socket }).on("error", () => {}).on("line", (line) => {
      const packet = JSON.parse(line) as { type: string; text?: string; reason?: string; state?: string }
      if (packet.type === "block") this.seen.push(packet.state!)
      if (packet.type === "pong") this.#answered.shift()!()
      if (packet.type === "message" || packet.type === "kick") this.read.push(packet.text ?? packet.reason!)
    })
    const joined = () => this.text.split(`${this.#name} joined`).length
    const before = joined()
    await this.#send({ type: "login", name: this.#name })
    await until(() => joined() > before)
  }

  async act(action: Action): Promise<void> {
    await this.#send({ type: "act", action })
  }

  async place(item: string, on: Pos): Promise<void> {
    await this.act({ kind: "hold", item, count: 1 })
    await this.click(on)
  }

  click = (pos: Pos) => this.act({ kind: "use", pos, face: "up" })

  /** The gateway hears this click, and the server never gets it. */
  async clickUnheard(pos: Pos): Promise<void> {
    await this.#send({ type: "heard", event: { kind: "use", hand: "main_hand", pos, face: "up", at: [0.5, 1, 0.5] } })
  }

  async say(text: string): Promise<void> {
    await this.#send({ type: "chat", text })
  }

  /** The gateway loses the server. */
  cut(): void {
    void this.#send({ type: "cut" })
  }

  leave(): void {
    this.#socket!.end()
  }

  interrupt = () => this.#process.kill("SIGINT")

  ended = () => this.#ended

  /** Until the gateway has it. The server may be much slower. */
  #send(packet: FromPerson): Promise<void> {
    return new Promise((resolve) => {
      this.#answered.push(resolve)
      this.#socket!.write(`${JSON.stringify(packet)}\n${JSON.stringify({ type: "ping" } satisfies FromPerson)}\n`)
    })
  }
}

async function buildLamp(person: Person): Promise<void> {
  await person.place("redstone_lamp", [3, 64, 3])
  await person.place("lever", [4, 64, 3])
}

const LAMP = `import { test } from "mpt"

test("my lamp", async ({ scene, player, step }) => {
  await scene.place({
    "0 0 0": "stone",
    "1 0 0": "stone",
    "0 1 0": "redstone_lamp",
    "1 1 0": "lever",
  })
  await player.use("1 1 0")
  await step(`

test.concurrent("what a person plays becomes a test that was recorded and passes", async () => {
  const project = new Project("empty")
  const person = new Person(project, ["my-lamp", "-e", "reference"])
  await person.join()
  await buildLamp(person)
  await person.place("stone", [6, 64, 3])
  await person.say("!undo")
  await person.say("!start")
  await person.click([4, 65, 3])
  await person.click([4, 65, 3])
  await person.say("!done")
  expect([await person.ended(), person.text]).toEqual([0, expect.stringContaining("1 recorded")])
  expect(person.text).toContain("the actions start at your !start")
  expect(person.read).toContain("Undone: a click on 6 64 3 with stone")
  expect(person.read).toContain("Scene saved: 2 blocks. Everything you do from now on is recorded as an action. Finish with !done")
  expect(project.read("my-lamp.test.ts")).toContain(LAMP)
  expect(await project.mpt("test", "-e", "correct")).toMatchObject({ code: 0, text: expect.stringContaining("1 pass on correct") })
  expect(await project.mpt("test", "-e", "nothing")).toMatchObject({ code: 1 })
  expect(await until(() => project.processes().length === 0)).toBe(true)
})

/** Everything that a person here does arrives within a few of its ticks. */
function slowProject(): Project {
  const project = new Project("empty")
  project.engine("slow", "correct", { tickTime: 300 })
  return project
}

test.concurrent("leaving is the end, and without a !start the first switch is the first action", async () => {
  const project = slowProject()
  const person = new Person(project, ["my-lamp", "-e", "slow", "--draft"])
  await person.join()
  await buildLamp(person)
  await person.place("stone", [6, 64, 3])
  await person.say("!undo")
  await person.click([4, 65, 3])
  person.leave()
  expect([await person.ended(), person.text]).toEqual([0, expect.stringContaining("without a !start, before a click on 4 65 3")])
  expect(project.read("my-lamp.test.ts")).toContain(LAMP)
})

test.concurrent("a test that does not do the same is not written, and the first difference is named", async () => {
  const project = new Project("empty")
  const person = new Person(project, ["-e", "correct"])
  await person.join()
  await buildLamp(person)
  await person.say("!start")
  await person.click([4, 65, 3])
  await person.clickUnheard([4, 65, 3])
  await person.say("!done")
  expect([await person.ended(), person.text]).toEqual([1, expect.stringMatching(/no test written, the test does not do what you saw: tick \d+, \S+ \S+ \S+: expected/)])
  expect(() => project.read("recorded-1.test.ts")).toThrow("ENOENT")
})

test.concurrent("Ctrl+C keeps what was played, and ends at once when nothing was", async () => {
  const project = slowProject()
  const person = new Person(project, ["my-lamp", "-e", "slow", "--draft"])
  await person.join()
  await buildLamp(person)
  await person.click([4, 65, 3])
  person.interrupt()
  expect(await person.ended()).toBe(0)
  expect(project.read("my-lamp.test.ts")).toContain(LAMP)

  const nobody = new Person(project, ["another", "-e", "correct"])
  await until(() => nobody.text.includes("join with"))
  nobody.interrupt()
  expect(await nobody.ended()).toBe(130)
  expect(await until(() => project.processes().length === 0)).toBe(true)
})

test.concurrent("Ctrl+C after leaving does not lose the test", async () => {
  const project = new Project("empty")
  project.engine("gated", "correct", { tickTime: 300, gate: join(project.folder, "gate") })
  const person = new Person(project, ["my-lamp", "-e", "gated", "--draft"])
  await person.join()
  await buildLamp(person)
  await person.click([4, 65, 3])
  person.leave()
  // Playing it again waits for the gate, so that it cannot end before the Ctrl+C.
  await until(() => person.text.includes("Visitor left"))
  person.interrupt()
  expect(await until(() => person.text.includes("another Ctrl+C"))).toBe(true)
  writeFileSync(join(project.folder, "gate"), "")
  expect(await person.ended()).toBe(0)
  expect(project.read("my-lamp.test.ts")).toContain(LAMP)
})

test.concurrent("the second Ctrl+C ends at once, also when the server never answers", async () => {
  const project = new Project("empty")
  const person = new Person(project, ["-e", "hang"])
  await person.join()
  await buildLamp(person)
  person.interrupt()
  await until(() => person.text.includes("another Ctrl+C"))
  person.interrupt()
  expect(await person.ended()).toBe(null)
  expect(await until(() => project.processes().length === 0)).toBe(true)
})

test.concurrent("when the connection to the server breaks, there is a test of what it still did", async () => {
  const project = slowProject()
  const person = new Person(project, ["my-lamp", "-e", "slow", "--draft"])
  await person.join()
  await buildLamp(person)
  await until(() => person.seen.some((state) => state.startsWith("lever")))
  for (let count = 0; count < 3; count++) await person.click([4, 65, 3])
  person.cut()
  expect([await person.ended(), person.text]).toEqual([0, expect.stringContaining("Visitor left, which counts as !done")])
  expect(project.read("my-lamp.test.ts")).toContain('"redstone_lamp"')
})

test.concurrent("words that make no sense are answered in the game", async () => {
  const project = new Project("empty")
  const person = new Person(project, ["-e", "reference", "--draft"])
  await person.join()
  await person.say("!undo")
  await person.say("!done")
  await person.say("!help")
  await until(() => person.read.length >= 6)
  expect(person.read.slice(3)).toEqual([
    "Nothing to undo",
    "not yet: no block was placed, broken or used, so there is nothing to test",
    "Unknown command !help. Use !start, !undo or !done",
  ])
  person.leave()
  await until(() => person.text.includes("left without doing anything"))
  await person.join()
  await buildLamp(person)
  await person.say("!done")
  expect([await person.ended(), person.text]).toEqual([0, expect.stringContaining("nothing activated a block, so the last change")])
  expect(project.read("recorded-1.test.ts")).toContain(`  await player.hold("lever")\n  await player.use("1 0 0")`)
})

test.concurrent("a name that is taken is refused before anybody plays", async () => {
  const project = new Project("empty")
  project.write("my-lamp.test.ts", 'test("my lamp", async () => {})')
  expect(await project.mpt("codegen", "my-lamp", "--dir", "tests", "-e", "reference")).toMatchObject({
    code: 2,
    text: expect.stringContaining('already has a test "my lamp"'),
  })
})
