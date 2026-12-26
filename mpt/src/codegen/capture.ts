import type { Action, Pos } from "../protocol.ts"
import { AIR, formatPos } from "../blocks.ts"
import type { Heard } from "./gateway.ts"
import { sensitiveCells } from "./space.ts"

export interface Stance {
  to: Pos
  yaw: number
  pitch: number
}

export interface Held {
  item: string
  count: number
  plain: boolean
}

/** One thing a person did, with what may matter for it. Positions are world coordinates. */
export interface Deed {
  /** The tick in which the server handles it. */
  tick: number
  player: string
  /** `move` is here only when the feet touched or left a block that notices it, such as a pressure plate. */
  action: Extract<Action, { kind: "move" | "use" | "break" | "command" }>
  stance: Stance
  held: Held | undefined
}

export interface Block {
  state: string
  /** Without the properties that have their default value. */
  short: string
}

export interface Change extends Block {
  tick: number
  pos: Pos
}

/** Everything that was played, enough to write a test from it. */
export interface Play {
  floor: ReadonlyMap<string, Block>
  changes: Change[]
  deeds: Deed[]
  /** The tick after which the person said that the building is finished. */
  start?: number | undefined
  end: number
  /** Things a test cannot do yet, such as putting an item into a chest. */
  missing: { tick: number; text: string }[]
}

interface Person {
  stance: Stance
  slot: number
  items: Map<number, Held>
  sneaking: boolean
  touched: string
}

/** Whether this can change blocks. Moving can too, but it goes on all the time. */
export function isDeed(event: Heard): boolean {
  return event.kind === "command" || (event.kind === "use" && event.hand === "main_hand") || (event.kind === "dig" && event.action === "start_destroy_block")
}

/** Turns what the gateway hears into a play. Ticks here are the server's, minus those that were undone. */
export class Capture {
  readonly #floor: ReadonlyMap<string, Block>
  readonly #people = new Map<string, Person>()
  readonly #view: Map<string, Block>
  #changes: Change[] = []
  #deeds: Deed[] = []
  #missing: Play["missing"] = []
  #start: number | undefined
  #now = 0
  #skipped = 0

  constructor(floor: ReadonlyMap<string, Block>) {
    this.#floor = floor
    this.#view = new Map(floor)
  }

  get isEmpty(): boolean {
    return this.#deeds.length === 0
  }

  get started(): boolean {
    return this.#start !== undefined
  }

  /** How many blocks are not part of the floor. */
  get built(): number {
    return [...this.#view].filter(([pos, { state }]) => state !== AIR && this.#floor.get(pos)?.state !== state).length
  }

  get play(): Play {
    return { floor: this.#floor, changes: this.#changes, deeds: this.#deeds, start: this.#start, end: this.#now, missing: this.#missing }
  }

  /** The server has finished this tick. */
  ticked(serverTick: number): void {
    this.#now = serverTick - this.#skipped
  }

  hear(player: string, event: Heard): void {
    const person = this.#person(player)
    switch (event.kind) {
      case "block": {
        const key = formatPos(event.pos)
        if ((this.#view.get(key)?.state ?? AIR) === event.state) return
        const { pos, state, short } = event
        this.#view.set(key, { state, short })
        this.#changes.push({ tick: event.tick - this.#skipped, pos, state, short })
        return
      }
      case "move": {
        const { stance } = person
        person.stance = { to: event.to ?? stance.to, yaw: event.yaw ?? stance.yaw, pitch: event.pitch ?? stance.pitch }
        const touched = sensitiveCells(person.stance.to, (pos) => this.#view.get(pos)?.state).join(", ")
        if (touched !== person.touched) this.#do(player, { kind: "move", to: person.stance.to })
        person.touched = touched
        return
      }
      case "sneak":
        person.sneaking = event.on
        return
      case "slot":
        person.slot = event.slot
        return
      case "item":
        if (event.item) person.items.set(event.slot, { item: event.item, count: event.count, plain: event.plain })
        else person.items.delete(event.slot)
        return
      case "use":
        // A client also tries the empty other hand when the first one did nothing.
        if (event.hand !== "main_hand") return
        if (person.sneaking && person.items.has(person.slot)) this.#miss("a click while sneaking")
        this.#do(player, { kind: "use", pos: event.pos, face: event.face, at: event.at })
        return
      case "use-item":
        if (event.hand === "main_hand") this.#miss(`using ${person.items.get(person.slot)?.item ?? "an empty hand"} without a block`)
        return
      case "dig":
        if (event.action === "start_destroy_block") this.#do(player, { kind: "break", pos: event.pos })
        if (event.action === "swap_item_with_offhand") this.#miss("the other hand")
        return
      case "command":
        this.#do(player, { kind: "command", text: event.text })
        return
      case "chat":
        this.#miss("chat")
        return
      case "other":
        this.#miss(event.text.replaceAll("_", " "))
        return
      default:
        return
    }
  }

  /** The connection broke during the last tick. Without a change nobody knows whether that one was still seen. */
  lost(): void {
    if (!this.#changes.some(({ tick }) => tick === this.#now)) this.#now--
    this.#deeds = this.#deeds.filter(({ tick }) => tick <= this.#now)
  }

  /** From now on everything is an action. */
  start(): void {
    this.#start = this.#now
  }

  /** Takes back the last deed, or the start. Returns what it was and which blocks the server has to put back. */
  undo(): { what: string; blocks: { pos: Pos; state: string }[] } | undefined {
    const last = this.#deeds.findLast(({ action }) => action.kind !== "move") ?? this.#deeds.at(-1)
    if (this.#start !== undefined && (!last || last.tick <= this.#start)) {
      this.#start = undefined
      return { what: "the start, so you are building again", blocks: [] }
    }
    if (!last) return undefined
    const kept = <T extends { tick: number }>(list: T[]) => list.filter(({ tick }) => tick < last.tick)
    const undone = this.#changes.filter(({ tick }) => tick >= last.tick)
    this.#deeds = kept(this.#deeds)
    this.#changes = kept(this.#changes)
    this.#missing = kept(this.#missing)
    this.#skipped += this.#now - (last.tick - 1)
    this.#now = last.tick - 1
    const before = viewAfter(this.play, this.#now)
    const blocks = new Map(undone.map(({ pos }) => [formatPos(pos), { pos, state: before.get(formatPos(pos))?.state ?? AIR }]))
    for (const [key, { state }] of blocks) this.#view.set(key, before.get(key) ?? { state, short: state })
    return { what: describeDeed(last), blocks: [...blocks.values()] }
  }

  #do(player: string, action: Deed["action"]): void {
    const { stance, slot, items } = this.#person(player)
    const held = items.get(slot)
    if (held?.plain === false) this.#miss(`${held.item} with more than its name`)
    this.#deeds.push({ tick: this.#now + 1, player, action, stance, held })
  }

  #miss(text: string): void {
    this.#missing.push({ tick: this.#now + 1, text })
  }

  #person(player: string): Person {
    let person = this.#people.get(player)
    if (!person) {
      person = { stance: { to: [0, 0, 0], yaw: 0, pitch: 0 }, slot: 0, items: new Map(), sneaking: false, touched: "" }
      this.#people.set(player, person)
    }
    return person
  }
}

/** The blocks as they were when this tick had ended. */
export function viewAfter({ floor, changes }: Pick<Play, "floor" | "changes">, tick: number): Map<string, Block> {
  const view = new Map(floor)
  for (const change of changes) if (change.tick <= tick) view.set(formatPos(change.pos), change)
  return view
}

export function describeDeed({ action, held }: Deed): string {
  switch (action.kind) {
    case "use":
      return `a click on ${formatPos(action.pos)}${held ? ` with ${held.item}` : ""}`
    case "break":
      return `breaking ${formatPos(action.pos)}`
    case "command":
      return `/${action.text}`
    case "move":
      return "a step"
  }
}
