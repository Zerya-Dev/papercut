import type { Pos } from "../src/protocol.ts"
import { add, formatPos, matches } from "../src/blocks.ts"
import { Failure, Stopped } from "../src/failure.ts"
import { type Context, ORIGIN } from "../src/run.ts"
import { entityProblem, type EntityState, heldIn, slotOf, stackText, stateOf } from "./match.ts"
import { type Block, blockText, type Check, type Entry, type EntityCheck, type Item, itemText, type Mode, QUIET, snbt, type Spec } from "./spec.ts"

/** Which commands beyond `/setblock`, `/tp`, `/time` and `/gamemode` an engine understands. */
export interface Abilities {
  /** `/tick freeze` and `/tick step`, which Flint itself uses. Without them see "Without /tick" in README.md. */
  freeze: boolean
  fill: boolean
  gamerule: boolean
  /** The rule that lets a player go far in one tick. */
  jumps: boolean
}

const ALLOW_JUMPS = "gamerule minecraft:player_movement_check false"
const DROP_BLOCKS = "gamerule minecraft:block_drops true"

/** Tries the commands on an empty world. */
export async function probe({ player, step }: Context): Promise<Omit<Abilities, "jumps">> {
  for (const command of ["fill 0 200 0 0 200 0 minecraft:stone", DROP_BLOCKS, "tick freeze"]) await player.command(command, { mayBeUnknown: true })
  await step(1)
  const answers = player.messages()
  const answered = (pattern: RegExp) => answers.some((answer) => pattern.test(answer))
  return { fill: answered(/^Successfully filled/), gamerule: answered(/^Game rule .*block_drops/), freeze: answered(/^The game is frozen/) }
}

/** Needs a run of its own, because an engine that lacks only this rule may refuse the whole step. */
export async function probeJumps({ player, step }: Context): Promise<boolean> {
  await player.command(ALLOW_JUMPS, { mayBeUnknown: true })
  await step(1)
  return player.messages().some((answer) => /^Game rule .*player_movement_check/.test(answer))
}

export interface Verdict {
  name: string
  expected: string
  actual: string
}

/** Flint starts every test when the game time is a multiple of 20. */
const START = 20
const ALIAS = "flint."

interface Question {
  command: string
  answer: RegExp
  /** `before` holds the messages since the last answer. */
  then?: (answer: RegExpExecArray, before: string[]) => void
}

/** Plays one of Flint's tests as the body of an MPT test. Its checks go into `verdicts`, up to the first wrong tick. */
export async function play(context: Context, spec: Spec, abilities: Abilities, verdicts: Verdict[]): Promise<void> {
  const game = new Game(context, spec, abilities, verdicts)
  await game.setUp()
  await game.run()
}

class Game {
  readonly #verdicts: Verdict[]
  readonly #context: Context
  readonly #spec: Spec
  readonly #abilities: Abilities
  readonly #entities = new Map<string, string>()
  readonly #name: string
  #open: Question[] = []
  /** How many messages have been read. */
  #read = 0
  #mode: Mode = "creative"
  /** What was sent since the last step of the server. */
  #sent = { commands: false, blocks: false, move: false, click: false }
  /** The driver's tick and Flint's, which is "setup" before the first one. */
  #now = 1
  #tick: number | "setup" = "setup"
  #failed: Stopped | undefined

  constructor(context: Context, spec: Spec, abilities: Abilities, verdicts: Verdict[]) {
    this.#verdicts = verdicts
    this.#context = context
    this.#spec = spec
    this.#abilities = abilities
    this.#name = context.player.name
    const actions = [...spec.timeline.values()].flat().map((entry) => entry.do)
    if (actions.includes("summon") && actions.includes("interact")) {
      throw new Failure("unsupported", "MPT's test player cannot click an entity yet")
    }
  }

  async setUp(): Promise<void> {
    const { world, player } = this.#spec
    // Out of the way, but without the rule that allows jumps no further than one move leads.
    const height = this.#abilities.freeze || this.#abilities.jumps ? 64 : 8
    await this.#ask(`tp ${this.#name} ${place([-0.5, height, -0.5])} 0 0`, /^Teleported /)
    if (!this.#abilities.freeze && this.#abilities.jumps) await this.#ask(ALLOW_JUMPS, /^Game rule /)
    // MPT turns drops off for its own scenes, and Flint counts them.
    if (this.#abilities.gamerule) await this.#ask(DROP_BLOCKS, /^Game rule /)
    await this.#setMode(player.mode)
    for (const [slot, item] of player.items) await this.#give(slot, item)
    await this.#step(1)
    await this.#context.player.select(player.hotbar - 1)
    await this.#step(START - this.#now)

    if (this.#abilities.freeze) await this.#ask("tick freeze", /^The game is frozen/)
    for (const [rule, value] of Object.entries(world.rules)) {
      if ((QUIET as Record<string, string>)[rule] !== value) await this.#ask(`gamerule ${rule} ${value}`, /^Game rule .* is (?:now|already) set to/)
    }
    await this.#ask(`time set ${world.time}`, /^(?:Set .* to |Clock .* is already )/)
    if (world.weather !== "clear") await this.#ask(`weather ${world.weather}`, /^Set the weather to/)
  }

  async run(): Promise<void> {
    const ticks = [...this.#spec.timeline.keys()].sort((a, b) => a - b)
    let before = 0
    for (const tick of ticks) {
      if (tick > before) await this.#advance(tick - before)
      before = this.#tick = tick
      for (const entry of this.#spec.timeline.get(tick)!) await this.#do(entry)
    }
    if (this.#open.length) await this.#step(1)
  }

  // ---- time

  /** Lets the world run. Whatever was sent before counts as done in the tick that is now. */
  async #advance(ticks: number): Promise<void> {
    if (!this.#abilities.freeze) return this.#step(ticks)
    if (this.#sent.click) await this.#step(1)
    await this.#ask(`tick step ${ticks}`, /^Stepping /)
    await this.#step(ticks)
    // Vanilla tells about some changes one tick late, and while the game is frozen that tick changes nothing else.
    await this.#step(1)
  }

  async #step(ticks: number): Promise<void> {
    await this.#context.step(ticks)
    this.#now += ticks
    this.#sent = { commands: false, blocks: false, move: false, click: false }
    this.#hear()
    if (this.#failed) throw this.#failed
  }

  // ---- commands and their answers

  async #command(text: string): Promise<void> {
    if (this.#sent.click) {
      if (!this.#abilities.freeze) throw new Failure("unsupported", "a command after a click in the same tick needs /tick freeze")
      await this.#step(1)
    }
    await this.#context.player.command(text)
    this.#sent.commands = true
  }

  async #ask(command: string, answer: RegExp, then?: Question["then"]): Promise<void> {
    await this.#command(command)
    this.#open.push({ command, answer, ...(then && { then }) })
  }

  /** The server answers commands in their order. */
  #hear(): void {
    const messages = this.#context.player.messages()
    for (const { command, answer, then } of this.#open.splice(0)) {
      const at = messages.findIndex((message, index) => index >= this.#read && answer.test(message))
      if (at < 0) {
        const reply = this.#context.player.messageKeys()[this.#read] ?? "no answer"
const short = command.length > 90 ? `${command.slice(0, 90)}...` : command
        throw new Failure("unsupported", `/${short} answered "${reply}"`)
      }
      const before = messages.slice(this.#read, at)
      this.#read = at + 1
      then?.(answer.exec(messages[at]!)!, before)
    }
  }

  // ---- actions

  async #do(entry: Entry): Promise<void> {
    switch (entry.do) {
      case "place":
        for (const { pos, block } of entry.blocks) await this.#place(pos, block)
        return
      case "fill":
        return this.#fill(entry.from, entry.to, entry.block)
      case "summon": {
        const { Tags = "[]", ...nbt } = entry.nbt
        const tags = `[${[JSON.stringify(ALIAS + entry.alias), snbt(Tags).trim().slice(1, -1)].filter(Boolean).join(",")}]`
        this.#entities.set(entry.alias, `@e[tag=${ALIAS}${entry.alias},type=${entry.type},limit=1]`)
        return this.#ask(`summon ${entry.type} ${place(entry.pos)} ${snbt({ ...nbt, Tags: tags })}`, /^Summoned new /)
      }
      case "move":
        return entry.alias === "player" ? this.#move(entry) : this.#moveEntity(entry)
      case "item":
        return this.#give(entry.slot, entry.item)
      case "select":
        return this.#context.player.select(entry.hotbar - 1)
      case "interact":
        return this.#interact(entry.item)
      case "assert":
        for (const check of entry.checks) await this.#check(check)
        if (this.#failed && !this.#open.length) throw this.#failed
    }
  }

  async #place(pos: Pos, block: Block): Promise<void> {
    await this.#letLightSettle()
    const at = add(pos, ORIGIN)
    await this.#ask(`setblock ${formatPos(at)} ${blockText(block)}`, new RegExp(`^(?:Changed the block at ${at.join(", ")}|Could not set the block)`))
    this.#sent.blocks = true
  }

  async #fill(from: Pos, to: Pos, block: Block): Promise<void> {
    if (this.#abilities.fill) {
      await this.#letLightSettle()
      await this.#ask(`fill ${formatPos(add(from, ORIGIN))} ${formatPos(add(to, ORIGIN))} ${blockText(block)}`, /^(?:Successfully filled|No blocks were filled)/)
      this.#sent.blocks = true
      return
    }
    const [low, high] = [Math.min, Math.max].map((pick) => from.map((value, axis) => pick(value, to[axis]!)) as Pos) as [Pos, Pos]
    for (let z = low[2]; z <= high[2]; z++) {
      for (let y = low[1]; y <= high[1]; y++) for (let x = low[0]; x <= high[0]; x++) await this.#place([x, y, z], block)
    }
  }

  /** Flint waits for the answer to every command, so a crop sees the light that the command before it let in. */
  async #letLightSettle(): Promise<void> {
    if (this.#abilities.freeze && this.#sent.blocks) await this.#step(1)
  }

  async #move({ pos, look }: Extract<Entry, { do: "move" }>): Promise<void> {
    if (this.#abilities.freeze) {
      const turn = look ? ` ${look.yaw} ${look.pitch}` : ""
      return this.#ask(`tp ${this.#name} ${place(pos)}${turn}`, /^Teleported /)
    }
    // A player may not click before accepting a teleport, and that takes a tick. Walking there does not.
    // `vanilla.json` was recorded with walks that vanilla refused, so a refusal does not end the test.
    if (this.#sent.move) throw new Failure("unsupported", "two teleports in the same tick need /tick freeze")
    await this.#context.player.tryMoveTo(pos.join(" "), look)
    this.#sent.move = true
  }

  #moveEntity({ alias, pos, look }: Extract<Entry, { do: "move" }>): Promise<void> {
    const turn = look ? ` ${look.yaw} ${look.pitch}` : ""
    return this.#ask(`tp ${this.#entity(alias)} ${place(pos)}${turn}`, /^Teleported /)
  }

  async #give(slot: string, item: Item | undefined): Promise<void> {
    // In creative the player can take an item without a command, which more servers understand.
    if (!this.#abilities.freeze && this.#mode === "creative" && slot === "hotbar1" && item?.count) {
      return this.#context.player.hold(itemText(item), item.count)
    }
    const stack = item?.count ? `${itemText(item)} ${item.count}` : "air"
    await this.#ask(`item replace entity ${this.#name} ${slotOf(slot).command} with ${stack}`, /^(?:Replaced|No targets accepted item)/)
  }

  async #setMode(mode: Mode): Promise<void> {
    if (mode !== this.#mode) await this.#ask(`gamemode ${mode}`, /^Set own game mode to/)
    this.#mode = mode
  }

  async #interact(item: Item | undefined): Promise<void> {
    if (item) {
      await this.#give("hotbar1", item)
      await this.#context.player.select(0)
    }
    const { commands, blocks, click } = this.#sent
    if (this.#abilities.freeze && (commands || click)) await this.#step(1)
    else if (!this.#abilities.freeze && blocks) throw new Failure("unsupported", "a click in the tick that places blocks needs /tick freeze")
    await this.#context.player.useAhead(this.#mode === "creative" ? 5 : 4.5)
    this.#sent.click = true
  }

  // ---- checks

  async #check(check: Check): Promise<void> {
    const { player } = this.#context
    switch (check.kind) {
      case "block": {
        const where = formatPos(check.pos)
        const actual = player.block(where)
        const right = check.is.filter((block) => matches(stateOf(block), actual))
        const expected = check.is.map(stateOf).join(" or ")
        if (!right.length || right.some((block) => !block.nbt)) return this.#judge(where, expected, right.length ? expected : actual)
        return this.#checkBlockData(where, add(check.pos, ORIGIN), right[0]!)
      }
      case "slot": {
        const held = heldIn(await player.items(), check.slot)
        if (Object.keys(check.is?.components ?? {}).length) throw new Failure("unsupported", "checks the components of an item")
        return this.#judge(check.slot, stackText(check.is), held)
      }
      case "time":
        return this.#ask("time query minecraft:day", /^Timeline \S+ is at (\d+) tick/, ([, ticks]) =>
          this.#judge("time", `${check.time}`, `${Number(ticks) % 24_000}`))
      case "entity":
        return this.#checkEntities(check)
    }
  }

  async #checkBlockData(where: string, at: Pos, { nbt }: Block): Promise<void> {
    for (const [path, value] of Object.entries(nbt!)) {
      await this.#ask(
        `data get block ${formatPos(at)} ${path}`,
        /^(?:.* has the following block data: (.*)|Found no elements matching .*|The target block is not a block entity)$/s,
        ([, data]) => {
          const check: EntityCheck = { kind: "entity", exists: true, distance: 0, angle: 0, nbt: { [path]: value } }
          const problem = entityProblem(check, [{ nbt: { [path]: data } }])
          this.#judge(where, problem?.expected ?? path, problem?.actual ?? path)
        },
      )
    }
  }

  async #checkEntities(check: EntityCheck): Promise<void> {
    const where = check.alias ?? check.type!
    if (check.alias !== undefined && !this.#entities.has(check.alias)) return this.#judge(where, "a summoned entity", "none")
    const low = add(this.#spec.region[0], ORIGIN)
    const size = this.#spec.region[1].map((value, axis) => value - this.#spec.region[0][axis]!)
    const all = `@e[type=${check.type},x=${low[0]},y=${low[1]},z=${low[2]},dx=${size[0]},dy=${size[1]},dz=${size[2]}]`
    const selector = check.alias === undefined ? all : this.#entity(check.alias)
    const found: EntityState[] = []
    await this.#ask(`execute if entity ${selector}`, /^Test (?:failed|passed(?:\. Count: (\d+))?)$/, ([text, count]) => {
      const number = text === "Test failed" ? 0 : Number(count ?? 1)
      for (let index = 0; index < number; index++) found.push({ nbt: {} })
    })
    const read = async (path: string, take: (entity: EntityState, data: string) => void) => {
      await this.#command(`execute as ${selector} run data get entity @s ${path}`)
      await this.#ask("time query gametime", /^The game time is /, (_, messages) => {
        const data = messages.flatMap((message) => /has the following entity data: (.*)$/s.exec(message)?.[1] ?? [])
        // With fewer answers than entities they cannot be matched to entities, so the value counts as missing.
        if (data.length === found.length) data.forEach((text, index) => take(found[index]!, text))
      })
    }
    if (check.pos) await read("Pos", (entity, data) => (entity.pos = numbers(data).map((value, axis) => value - ORIGIN[axis]!)))
    if (check.look) await read("Rotation", (entity, data) => (entity.look = numbers(data)))
    for (const path of Object.keys(check.nbt)) await read(path, (entity, data) => (entity.nbt[path] = data))
    // The last answer closes the check, so that everything above has been filled in.
    await this.#ask("time query gametime", /^The game time is /, () => {
      const problem = entityProblem(check, found)
      this.#judge(where, problem?.expected ?? "as described", problem?.actual ?? "as described")
    })
  }

  #entity(alias: string): string {
    const selector = this.#entities.get(alias)
    if (!selector) throw new Failure("error", `the test never summoned "${alias}"`)
    return selector
  }

  #judge(where: string, expected: string, actual: string): void {
    const name = `at ${this.#tick}: ${where}`
    this.#verdicts.push({ name, expected, actual })
    this.#context.check(name, actual)
    if (expected !== actual) this.#failed ??= new Stopped({ tick: this.#now, where, expected, actual })
  }
}

const numbers = (text: string): number[] => (text.match(/-?\d+(?:\.\d+)?(?:E-?\d+)?/gi) ?? []).map(Number)

/** Commands move a whole number to the middle of its block, so every number gets a fraction. */
const place = (pos: readonly number[]): string =>
  pos.map((value, axis) => value + ORIGIN[axis]!).map((value) => (Number.isInteger(value) ? value.toFixed(1) : `${value}`)).join(" ")
