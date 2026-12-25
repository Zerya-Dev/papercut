import type { ChildProcess } from "node:child_process"
import { connect, type Socket } from "node:net"
import { createInterface } from "node:readline"
import { setTimeout as sleep } from "node:timers/promises"
import { afterAll, expect, test } from "vitest"
import type { FromPerson } from "../fake/gateway.ts"
import { Project, removeProjects, until } from "../fake/project.ts"
import type { Action, Pos } from "../protocol.ts"

afterAll(removeProjects)

/** A person at the fake game, who reads the address from the terminal. */
class Person {
  readonly read: string[] = []
  text = ""
  readonly #process: ChildProcess
  readonly #ended: Promise<number | null>
  readonly #name: string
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
      const packet = JSON.parse(line) as { type: string; text?: string; reason?: string }
      if (packet.type === "message" || packet.type === "kick") this.read.push(packet.text ?? packet.reason!)
    })
    const joined = () => this.text.split(`${this.#name} joined`).length
    const before = joined()
    this.#send({ type: "login", name: this.#name })
    await until(() => joined() > before)
  }

  async act(action: Action): Promise<void> {
    this.#send({ type: "act", action })
    await sleep(120)
  }

  async place(item: string, on: Pos): Promise<void> {
    await this.act({ kind: "hold", item, count: 1 })
    await this.click(on)
  }

  click = (pos: Pos) => this.act({ kind: "use", pos, face: "up" })

  /** The gateway hears this click, and the server never gets it. */
  async clickUnheard(pos: Pos): Promise<void> {
    this.#send({ type: "heard", event: { kind: "use", hand: "main_hand", pos, face: "up", at: [0.5, 1, 0.5] } })
    await sleep(120)
  }

  async say(text: string): Promise<void> {
    this.#send({ type: "chat", text })
    await sleep(120)
  }

  leave(): void {
    this.#socket!.end()
  }

  interrupt = () => this.#process.kill("SIGINT")

  ended = () => this.#ended

  #send(packet: FromPerson): void {
    this.#socket!.write(`${JSON.stringify(packet)}\n`)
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

test.concurrent("leaving is the end, and without a !start the first switch is the first action", async () => {
  const project = new Project("empty")
  const person = new Person(project, ["my-lamp", "-e", "reference", "--draft"])
  await person.join()
  await buildLamp(person)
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
  const project = new Project("empty")
  const person = new Person(project, ["my-lamp", "-e", "correct", "--draft"])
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
