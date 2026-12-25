import type { Action, Pos } from "../protocol.ts"
import { add, AIR, formatPos, normalizeState } from "../blocks.ts"

/** How a fake server misbehaves. `correct` is only correct for the fakes, it says nothing about Minecraft. */
export type Behaviour =
  | "correct"
  | "nothing" // answers every request, sends no block at all
  | "static" // stores the scene and ignores every action
  | "commandless" // knows no command
  | "wrong" // a lamp goes out two ticks early
  | "unstable" // a lamp goes out after another time than in the process before, see `starts`
  | "dirty" // reset leaves the blocks in place
  | "late" // tells about changes one tick late
  | "short" // runs one tick less when asked for several
  | "misnumbered" // marks what happened with the tick before
  | "crash" // exits at the first action
  | "crash-between" // exits when an action arrives, without waiting for a step
  | "hang" // never finishes the step after the first action
  | "kick" // disconnects a player at their first action
  | "unsupported" // has no exact steps
  | "slow-start" // never becomes ready
  | "own-format" // does not say where its world is

const DEFAULTS: Record<string, Record<string, string>> = {
  air: {},
  stone: {},
  lever: { face: "wall", facing: "north", powered: "false" },
  redstone_lamp: { lit: "false" },
  redstone_wire: { east: "none", north: "none", power: "0", south: "none", west: "none" },
  repeater: { delay: "1", facing: "north", locked: "false", powered: "false" },
}

const SIDES: Record<string, Pos> = { north: [0, 0, -1], south: [0, 0, 1], west: [-1, 0, 0], east: [1, 0, 0] }
const DOWN: Pos = [0, -1, 0]
const UP: Pos = [0, 1, 0]
const FACES: Record<string, Pos> = { ...SIDES, up: UP, down: DOWN }
const AROUND = Object.values(FACES)

interface Block {
  pos: Pos
  name: string
  properties: Record<string, string>
}

const negate = ([x, y, z]: Pos): Pos => [-x, -y, -z]

export class World {
  readonly #behaviour: Behaviour
  readonly #blocks = new Map<string, Block>()
  readonly #due = new Map<string, number>()
  readonly #changed = new Map<string, Pos>()
  readonly #held = new Map<string, string>()
  readonly #process: number

  /** `process` counts the servers that this test has started. */
  constructor(behaviour: Behaviour, process = 0) {
    this.#behaviour = behaviour
    this.#process = process
  }

  reset(): void {
    if (this.#behaviour !== "dirty") for (const { pos } of [...this.#blocks.values()]) this.#set(pos, AIR, {})
    this.#due.clear()
    this.#held.clear()
  }

  get blocks(): { pos: Pos; state: string }[] {
    return [...this.#blocks.values()].map(({ pos }) => ({ pos, state: this.#state(pos) }))
  }

  /** Throws on an unknown block or property, before anything is placed. */
  scene(blocks: { pos: Pos; state: string }[]): void {
    const parsed = blocks.map(({ pos, state }) => {
      const [, name, list] = /^([^[]+)(?:\[(.*)\])?$/.exec(state)!
      const defaults = DEFAULTS[name!]
      if (!defaults) throw new Error(`unknown block ${name}`)
      const properties = Object.fromEntries((list ?? "").split(",").filter(Boolean).map((pair) => pair.split("=")))
      const unknown = Object.keys(properties).find((key) => !(key in defaults))
      if (unknown) throw new Error(`${name} has no property ${unknown}`)
      return { pos, name: name!, properties: { ...defaults, ...properties } as Record<string, string> }
    })
    for (const { pos, name, properties } of parsed) this.#set(pos, name, properties)
  }

  act(player: string, action: Action): void {
    if (this.#behaviour === "static" || this.#behaviour === "nothing") return
    if (action.kind === "hold") this.#held.set(player, action.item)
    if (action.kind === "break") this.#set(action.pos, AIR, {})
    if (action.kind !== "use") return
    const block = this.#at(action.pos)
    if (!block) return
    // Like vanilla, the clicked block is sent again whether it changed or not.
    this.#changed.set(formatPos(action.pos), action.pos)
    if (block.name === "lever") {
      this.#set(block.pos, block.name, { ...block.properties, powered: String(block.properties.powered !== "true") })
    } else if (block.name === "repeater") {
      this.#set(block.pos, block.name, { ...block.properties, delay: String((Number(block.properties.delay) % 4) + 1) })
    } else {
      const item = this.#held.get(player)
      const pos = add(action.pos, FACES[action.face]!)
      if (item && !this.#at(pos)) this.#set(pos, item, { ...DEFAULTS[item] })
    }
  }

  tick(tick: number): void {
    for (const [key, due] of [...this.#due]) {
      if (due > tick) continue
      this.#due.delete(key)
      const block = this.#blocks.get(key)
      if (block?.name === "redstone_lamp" && !this.#powered(block.pos)) this.#set(block.pos, block.name, { lit: "false" })
      if (block?.name === "repeater") {
        this.#set(block.pos, block.name, { ...block.properties, powered: String(this.#repeaterInput(block)) })
      }
    }
    this.#wires()
    for (const block of [...this.#blocks.values()]) this.#react(block, tick)
    this.#wires()
  }

  /** The blocks to send since the last call, with their state now. */
  takeChanges(): { pos: Pos; state: string }[] {
    const changes = [...this.#changed.values()].map((pos) => ({ pos, state: this.#state(pos) }))
    this.#changed.clear()
    return changes
  }

  #react(block: Block, tick: number): void {
    const key = formatPos(block.pos)
    if (block.name === "redstone_lamp") {
      const powered = this.#powered(block.pos)
      if (powered && block.properties.lit === "false") this.#set(block.pos, block.name, { lit: "true" })
      if (!powered && block.properties.lit === "true" && !this.#due.has(key)) this.#due.set(key, tick + this.#lampDelay())
    }
    if (block.name === "repeater" && !this.#due.has(key) && String(this.#repeaterInput(block)) !== block.properties.powered) {
      this.#due.set(key, tick + Number(block.properties.delay) * 2)
    }
  }

  #lampDelay(): number {
    if (this.#behaviour === "wrong") return 2
    if (this.#behaviour === "unstable") return 1 + (this.#process % 5)
    return 4
  }

  /** Whether a block that gives off power touches this one, directly or through a powered solid block. */
  #powered(pos: Pos): boolean {
    return this.#sourceNextTo(pos) || AROUND.some((side) => this.#at(add(pos, side))?.name === "stone" && this.#strong(add(pos, side)))
  }

  #sourceNextTo(pos: Pos): boolean {
    return AROUND.some((side) => {
      const near = this.#at(add(pos, side))
      if (near?.name === "lever") return near.properties.powered === "true"
      if (near?.name === "redstone_wire") return near.properties.power !== "0" && side !== DOWN
      return near?.name === "repeater" && this.#repeaterFeeds(near, pos)
    })
  }

  #strong(pos: Pos): boolean {
    return AROUND.some((side) => {
      const near = this.#at(add(pos, side))
      if (near?.name === "lever") return near.properties.powered === "true" && formatPos(this.#leverBase(near)) === formatPos(pos)
      return near?.name === "repeater" && this.#repeaterFeeds(near, pos)
    })
  }

  #leverBase({ pos, properties }: Block): Pos {
    if (properties.face === "floor") return add(pos, DOWN)
    if (properties.face === "ceiling") return add(pos, UP)
    return add(pos, negate(SIDES[properties.facing!]!))
  }

  #repeaterFeeds({ pos, properties }: Block, target: Pos): boolean {
    return properties.powered === "true" && formatPos(add(pos, negate(SIDES[properties.facing!]!))) === formatPos(target)
  }

  #repeaterInput({ pos, properties }: Block): boolean {
    const input = this.#at(add(pos, SIDES[properties.facing!]!))
    if (input?.name === "redstone_wire") return input.properties.power !== "0"
    if (input?.name === "lever") return input.properties.powered === "true"
    return input?.name === "stone" && this.#strong(input.pos)
  }

  #wires(): void {
    const wires = [...this.#blocks.values()].filter(({ name }) => name === "redstone_wire")
    const power = new Map<string, number>()
    const spread = (pos: Pos, level: number): void => {
      if (level <= (power.get(formatPos(pos)) ?? 0) || this.#at(pos)?.name !== "redstone_wire") return
      power.set(formatPos(pos), level)
      for (const side of Object.values(SIDES)) spread(add(pos, side), level - 1)
    }
    for (const { pos } of wires) {
      const fed = AROUND.some((side) => {
        const near = this.#at(add(pos, side))
        if (near?.name === "lever") return near.properties.powered === "true"
        if (near?.name === "stone") return this.#strong(near.pos)
        return near?.name === "repeater" && this.#repeaterFeeds(near, pos)
      })
      if (fed) spread(pos, 15)
    }
    for (const { pos, name, properties } of wires) {
      const level = String(power.get(formatPos(pos)) ?? 0)
      if (level !== properties.power) this.#set(pos, name, { ...properties, power: level })
    }
  }

  #at(pos: Pos): Block | undefined {
    return this.#blocks.get(formatPos(pos))
  }

  #state(pos: Pos): string {
    const block = this.#at(pos)
    if (!block) return AIR
    return normalizeState(`${block.name}[${Object.entries(block.properties).map((pair) => pair.join("=")).join(",")}]`)
  }

  #set(pos: Pos, name: string, properties: Record<string, string>): void {
    const key = formatPos(pos)
    if (name === AIR) this.#blocks.delete(key)
    else this.#blocks.set(key, { pos, name, properties })
    this.#changed.set(key, pos)
  }
}
