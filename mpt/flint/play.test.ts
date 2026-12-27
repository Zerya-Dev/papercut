import { expect, test } from "vitest"
import { Failure, Stopped } from "../src/failure.ts"
import type { Context, Player } from "../src/run.ts"
import { type Abilities, play, probe, probeJumps, type Verdict } from "./play.ts"
import { parseSpec } from "./spec.ts"

const FROZEN: Abilities = { freeze: true, fill: true, gamerule: true, jumps: true }
const PLAIN: Abilities = { freeze: false, fill: false, gamerule: false, jumps: false }

/** A world with one rule: a redstone block turns into stone after three ticks. */
class Game {
  readonly log: string[] = []
  readonly #refuses: RegExp
  readonly #blocks = new Map<string, { state: string; age: number }>()
  readonly #messages: string[] = []
  #waiting: (() => void)[] = []
  #frozen = false
  #steps = 0

  constructor(refuses = /^$/) {
    this.#refuses = refuses
  }

  get context(): Context {
    const later = async (what: string, effect: () => void = () => {}) => {
      this.#waiting.push(() => {
        this.log.push(what)
        effect()
      })
    }
    const player = {
      name: "Tester",
      command: (text: string) => later(text, () => this.#command(text)),
      select: async () => {},
      hold: (item: string) => later(`hold ${item}`),
      tryMoveTo: (place: string) => later(`move ${place}`),
      useAhead: () => later("interact"),
      // The scene begins at 1 64 1.
      block: (pos: string) => this.#blocks.get(pos.split(" ").map((value, axis) => Number(value) + [1, 64, 1][axis]!).join(" "))?.state ?? "air",
      messages: () => [...this.#messages],
      messageKeys: () => this.#messages.map((message) => `key of "${message}"`),
      items: async () => ({ selected: 0, items: [{ slot: 0, item: "stick", count: 2 }] }),
    } as unknown as Player
    return { player, check: () => {}, step: async (ticks: number) => this.#step(ticks) } as unknown as Context
  }

  #step(ticks: number): void {
    for (const packet of this.#waiting.splice(0)) packet()
    for (let tick = 0; tick < ticks; tick++) {
      if (this.#frozen && this.#steps-- <= 0) continue
      this.log.push("tick")
      for (const block of this.#blocks.values()) if (block.state === "redstone_block" && ++block.age === 3) block.state = "stone"
    }
    this.#steps = 0
  }

  #command(text: string): void {
    if (this.#refuses.test(text)) return void this.#messages.push("Unknown or incomplete command. See below for error")
    const words = text.split(" ")
    if (words[0] === "setblock") {
      const pos = words.slice(1, 4)
      this.#blocks.set(pos.join(" "), { state: words[4]!, age: 0 })
      this.#messages.push(`Changed the block at ${pos.join(", ")}`)
    } else if (words[0] === "tick") {
      if (words[1] === "step") this.#steps = Number(words[2])
      this.#frozen = true
      this.#messages.push(words[1] === "step" ? `Stepping ${words[2]} tick(s)` : "The game is frozen")
    } else {
      const answers: Record<string, string> = { tp: "Teleported Tester", time: "Set a to b", fill: "Successfully filled 1", gamemode: "Set own game mode to x" }
      this.#messages.push(answers[words[0]!] ?? `Game rule ${words[1]} is now set to ${words[2]}`)
    }
  }
}

const REDSTONE = { at: 0, do: "place", pos: [0, 0, 0], block: { id: "redstone_block" } }
const see = (at: number, id: string) => ({ at, do: "assert", checks: [{ pos: [0, 0, 0], is: { id } }] })

async function run(timeline: unknown[], abilities: Abilities, game = new Game()): Promise<{ verdicts: Verdict[]; error: unknown; log: string[] }> {
  const verdicts: Verdict[] = []
  const spec = parseSpec(JSON.stringify({ setup: { cleanup: { region: [[0, 0, 0], [1, 1, 1]] } }, timeline }))
  const error = await play(game.context, spec, abilities, verdicts).then(() => undefined, (error: unknown) => error)
  return { verdicts, error, log: game.log.slice(game.log.findIndex((line) => line.startsWith("setblock"))) }
}

for (const [way, abilities] of Object.entries({ frozen: FROZEN, plain: PLAIN })) {
  test(`${way}: tick N is the world after N ticks`, async () => {
    const { verdicts, error } = await run([REDSTONE, see(1, "redstone_block"), see(2, "redstone_block"), see(3, "stone")], abilities)
    expect(error).toBeUndefined()
    expect(verdicts.map(({ actual }) => actual)).toEqual(["redstone_block", "redstone_block", "stone"])
  })

  test(`${way}: a wrong block ends the test as a difference`, async () => {
    const { verdicts, error } = await run([REDSTONE, see(2, "stone"), see(3, "stone")], abilities)
    expect(error).toBeInstanceOf(Stopped)
    expect((error as Stopped).difference).toMatchObject({ where: "0 0 0", expected: "stone", actual: "redstone_block" })
    expect(verdicts).toHaveLength(1)
  })

  test(`${way}: a refused command is unsupported and never a pass`, async () => {
    const { error } = await run([REDSTONE, see(1, "air")], abilities, new Game(/^setblock/))
    expect(error).toBeInstanceOf(Failure)
    expect(error).toMatchObject({ outcome: "unsupported", message: expect.stringContaining("setblock 1 64 1") })
  })
}

test("a click waits until the player sees the blocks of the same tick, and no time passes", async () => {
  const { log, error } = await run([REDSTONE, { at: 0, do: "interact" }, { at: 0, do: "remove", pos: [0, 0, 0] }, see(1, "minecraft:air")], FROZEN)
  expect(error).toBeUndefined()
  expect(log).toEqual(["setblock 1 64 1 redstone_block", "interact", "setblock 1 64 1 minecraft:air", "tick step 1", "tick"])
})

test("without /tick freeze such a click is unsupported", async () => {
  const { error } = await run([REDSTONE, { at: 0, do: "interact" }, see(1, "stone")], PLAIN)
  expect(error).toMatchObject({ outcome: "unsupported" })
})

test("an inventory is compared by item and number", async () => {
  const slot = (is: unknown) => ({ at: 1, do: "assert", checks: [{ slot: "hotbar1", is }] })
  expect((await run([REDSTONE, slot({ id: "minecraft:stick", count: 2 })], FROZEN)).error).toBeUndefined()
  expect((await run([REDSTONE, slot("empty")], FROZEN)).error).toMatchObject({ difference: { expected: "empty", actual: "2 stick" } })
})

test("the first commands tell what an engine can do", async () => {
  for (const [game, abilities] of [[new Game(), FROZEN], [new Game(/^(?:tick|fill|gamerule)/), PLAIN], [new Game(/player_movement_check/), { ...FROZEN, jumps: false }]] as const) {
    expect({ ...await probe(game.context), jumps: await probeJumps(game.context) }).toEqual(abilities)
  }
})
