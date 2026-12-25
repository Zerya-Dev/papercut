import type { Action, Pos, RunFile } from "../protocol.ts"
import { add, AIR, comparePos, formatPos, parsePos, subtract } from "../blocks.ts"
import { Failure } from "../failure.ts"
import type { Script, Step } from "../live/script.ts"
import { DEFAULT_PLAYERS, ORIGIN } from "../run.ts"
import { type Block, type Deed, describeDeed, type Play, type Stance, viewAfter } from "./capture.ts"
import { overlaps, reaches } from "./space.ts"

/** `short` drops what should not matter: long waits, small movements, the exact point of a click. `exact` keeps it. */
export type Detail = "short" | "exact"

export interface Composed {
  script: Script
  /** What the person saw, as if the test had been played. */
  seen: Pick<RunFile, "scene" | "observed" | "lastTick">
  /** Where the building ends and the actions start, for a person to read. */
  split: string
}

/** Ticks of silence that a short test keeps. A button or a plate still waits for up to 30 without a visible change. */
const QUIET = 40

/** Vanilla allows 10 blocks in a tick. */
const FARTHEST_HOP = 8

const DECIMALS = 10_000

/** Clicks on these change the building itself, so without `!start` they do not start the actions. */
const SETTINGS = /^(repeater|comparator|note_block|daylight_detector|redstone_wire)$/

/** These react to a click with anything in the hand. */
const SWITCHES = /^(lever|.*_button|.*_door|.*_trapdoor|.*_fence_gate|repeater|comparator|note_block|daylight_detector)$/

/** Placed blocks with these properties looked at the player, or at the point that was clicked. */
const BY_LOOK = /\b(facing|rotation|orientation)=/
const BY_POINT = /\b(half|type|hinge|slot_\d_occupied)=/

type Look = Pick<Stance, "yaw" | "pitch">

const START: Stance = { to: [-0.5, 2, -0.5], yaw: 0, pitch: 0 }

const nameOf = (state: string): string => state.replace(/\[.*/, "")

export function compose(play: Play, detail: Detail): Composed {
  const { after, deeds, split } = splitOf(play)
  const changes = play.changes.filter(({ tick }) => tick > after)
  const built = viewAfter(play, after)
  const scene = sceneOf(play, built, deeds, detail)
  const origin = originOf([...scene.keys()].map(parsePos), deeds)
  const people = [...new Set(deeds.map(({ player }) => player))]
  const nameFor = (person: string) => (people.length === 1 ? DEFAULT_PLAYERS[0]! : person)

  const time = new Clock(changes.map(({ tick }) => tick), detail)
  const first = deeds[0]!.tick - 1
  const quietStart = !changes.some(({ tick }) => tick <= first)
  time.start(quietStart ? first : after)

  const testers = new Map(people.map((person) => [person, new Tester(origin, detail)]))
  const steps: Step[] = []
  /** Puts moves into the ticks before, one in each, or into new ticks at the very start. Returns whether they fit. */
  const walk = (player: string, moves: Action[]): boolean => {
    const last = steps.at(-1)
    if (last?.kind === "step" && last.ticks > moves.length) last.ticks -= moves.length
    else if (!steps.length) time.delay(moves.length)
    else return false
    for (const action of moves) steps.push({ kind: "act", player, action }, { kind: "step", ticks: 1 })
    return true
  }
  const wait = (until: number) => {
    const ticks = time.pass(until)
    if (ticks) steps.push({ kind: "step", ticks })
  }
  for (const deed of deeds) {
    wait(deed.tick - 1)
    const before = viewAfter(play, deed.tick - 1)
    const now = viewAfter(play, deed.tick)
    const tester = testers.get(deed.player)!
    const from = tester.place
    const actions = tester.perform(deed, before, now)
    const [first] = actions
    if (first?.kind === "move") {
      const way = wayBetween(from, tester.place).map((to): Action => ({ kind: "move", to }))
      // A server turns the head only at the end of a tick, and some blocks look at the head.
      const early = deed.action.kind !== "move" && first.yaw !== undefined ? [...way, first] : way
      if (walk(nameFor(deed.player), early) && early.length > way.length) actions.shift()
    }
    for (const action of actions) {
      steps.push({ kind: "act", player: nameFor(deed.player), action })
    }
  }
  wait(Math.max(play.end, deeds.at(-1)!.tick))

  const events = changes.map(({ tick, pos, state }) => ({ tick: time.of(tick), kind: "block" as const, pos: subtract(pos, origin), state }))
  const placed = [...scene].map(([pos, block]) => ({ pos: subtract(parsePos(pos), origin), block })).sort((a, b) => layers(a.pos, b.pos))
  return {
    script: {
      players: people.map(nameFor),
      scene: Object.fromEntries(placed.map(({ pos, block }) => [formatPos(pos), block.short])),
      steps,
    },
    seen: {
      scene: placed.map(({ pos, block }) => ({ pos, state: block.state })),
      observed: Object.fromEntries(people.map((person) => [nameFor(person), events])),
      lastTick: time.now,
    },
    split,
  }
}

function splitOf(play: Play): { after: number; deeds: Deed[]; split: string } {
  const from = (after: number, split: string) => ({ after, deeds: play.deeds.filter(({ tick }) => tick > after), split })
  if (play.start !== undefined) {
    const chosen = from(play.start, "at your !start")
    if (!chosen.deeds.length) throw new Failure("error", "no action after !start, so there is nothing to test")
    return chosen
  }
  const changed = ({ tick, action }: Deed) => {
    const now = play.changes.filter((change) => change.tick === tick)
    return action.kind === "command" ? now.length > 0 : now.some(({ pos }) => "pos" in action && near(pos, action.pos))
  }
  const activated = play.deeds.find((deed) => activates(play, deed))
  const chosen = activated ?? play.deeds.findLast(changed)
  if (!chosen) throw new Failure("error", "no block was placed, broken or used, so there is nothing to test")
  const why = activated ? "the first thing that activated a block" : "nothing activated a block, so the last change"
  return from(chosen.tick - 1, `without a !start, before ${describeDeed(chosen)} (${why})`)
}

const near = (a: Pos, b: Pos): boolean => a.reduce((sum, value, axis) => sum + Math.abs(value - b[axis]!), 0) <= 1

/** A click that changed the clicked block itself, or a step that changed a block which noticed it. */
function activates(play: Play, { tick, action, held }: Deed): boolean {
  const now = play.changes.filter((change) => change.tick === tick)
  if (action.kind === "move") return now.length > 0
  if (action.kind !== "use") return false
  const clicked = now.find(({ pos }) => comparePos(pos, action.pos) === 0)
  const before = viewAfter(play, tick - 1).get(formatPos(action.pos))
  if (!clicked || !before) return false
  const name = nameOf(before.state)
  // A second slab, candle or layer of snow goes into the clicked block and is still building.
  const isMore = name === held?.item && !SWITCHES.test(name)
  return !SETTINGS.test(name) && !isMore
}

/** What was built, with the parts of the floor that it or an action touches. */
function sceneOf(play: Play, built: Map<string, Block>, deeds: Deed[], detail: Detail): Map<string, Block> {
  const isFloor = (pos: string) => play.floor.has(pos) && built.get(pos)?.state === play.floor.get(pos)!.state
  const touched = new Set<string>()
  for (const [pos, { state }] of built) if (state !== AIR && !isFloor(pos)) touched.add(pos)
  for (const { action } of deeds) if ("pos" in action) touched.add(formatPos(action.pos))
  for (const { tick, pos } of play.changes) if (tick >= deeds[0]!.tick) touched.add(formatPos(pos))

  const radius = detail === "short" ? 1 : 2
  const wanted = new Set(touched)
  for (const pos of [...touched].map(parsePos)) {
    for (let x = -radius; x <= radius; x++) {
      for (let y = -radius; y <= radius; y++) {
        for (let z = -radius; z <= radius; z++) {
          const key = formatPos(add(pos, [x, y, z]))
          const isNear = Math.abs(x) + Math.abs(y) + Math.abs(z) <= radius
          // Only what is under the building, or it would get a rim of floor at its sides.
          if (isNear && isFloor(key) && (detail === "exact" || y < 0)) wanted.add(key)
        }
      }
    }
  }
  return new Map([...built].filter(([pos, { state }]) => wanted.has(pos) && state !== AIR))
}

/** The corner of everything becomes 0 0 0, unless a command names a place in the world. */
function originOf(positions: Pos[], deeds: Deed[]): Pos {
  const names = deeds.some(({ action }) => action.kind === "command" && /(^|\s)-?\d+\s+-?\d+\s+-?\d+(\s|$)/.test(action.text))
  const all = [...positions, ...deeds.flatMap(({ action }) => ("pos" in action ? [action.pos] : []))]
  if (names || !all.length) return ORIGIN
  return ([0, 1, 2] as const).map((axis) => all.reduce((least, pos) => Math.min(least, pos[axis]), Infinity)) as Pos
}

const layers = (a: Pos, b: Pos): number => a[1] - b[1] || a[2] - b[2] || a[0] - b[0]

/** Ticks of the play on one side, ticks of the test on the other. */
class Clock {
  now = 1
  readonly #changes: number[]
  readonly #detail: Detail
  readonly #parts: { from: number; test: number }[] = []
  #played = 0

  constructor(changes: number[], detail: Detail) {
    this.#changes = changes
    this.#detail = detail
  }

  /** The scene is there after tick 1 of a test. */
  start(played: number): void {
    this.#played = played
    this.#parts.push({ from: played, test: this.now })
  }

  /** Before the first action, the test takes this much longer than the play. */
  delay(ticks: number): void {
    this.now += ticks
    this.#parts[0]!.test += ticks
  }

  /** Returns how many ticks the test waits until this tick of the play has ended. */
  pass(until: number): number {
    if (until <= this.#played) return 0
    const last = this.#changes.filter((tick) => tick <= until).reduce((a, b) => Math.max(a, b), this.#played)
    const ticks = (this.#detail === "short" ? Math.min(until, last + QUIET) : until) - this.#played
    this.now += ticks
    this.#played = until
    this.#parts.push({ from: until, test: this.now })
    return ticks
  }

  of(tick: number): number {
    const part = this.#parts.findLast(({ from }) => from < tick)!
    return part.test + tick - part.from
  }
}

/** The test player of the new test: where it is and what it holds, so that only what is needed gets written. */
class Tester {
  readonly #origin: Pos
  readonly #detail: Detail
  #stance = START
  #item: string | undefined

  constructor(origin: Pos, detail: Detail) {
    this.#origin = origin
    this.#detail = detail
  }

  get place(): Pos {
    return this.#stance.to
  }

  perform(deed: Deed, before: Map<string, Block>, now: Map<string, Block>): Action[] {
    const { action, held, stance } = deed
    if (action.kind === "command") return [action]
    if (action.kind === "move") return this.#move({ ...stance, to: rounded(this.#toScene(stance.to), 100), ...(this.#detail === "short" && lookOf(this.#stance)) })
    const pos = subtract(action.pos, this.#origin)
    if (action.kind === "break") return [...this.#approach(stance, [pos], undefined), { kind: "break", pos }]

    const at = action.at!
    const beside = formatPos(add(action.pos, NORMALS[action.face]))
    const target = [beside, formatPos(action.pos)].find((key) => (now.get(key)?.state ?? AIR) !== (before.get(key)?.state ?? AIR))
    const placed = target === undefined ? "" : (now.get(target)?.state ?? AIR)
    const isSwitch = target !== beside && SWITCHES.test(nameOf(before.get(formatPos(action.pos))?.state ?? AIR))
    const exact = this.#detail === "exact"
    const look = !isSwitch && BY_LOOK.test(placed) ? plainLook(stance, placed) : undefined
    const steps = this.#approach(stance, target ? [pos, subtract(parsePos(target), this.#origin)] : [pos], look)
    if (!isSwitch || exact) steps.push(...this.#hold(held?.item, held?.count ?? 1))
    const pointMatters = exact || (!isSwitch && BY_POINT.test(placed))
    steps.push({ kind: "use", pos, face: action.face, ...(pointMatters && { at: rounded(at, exact ? DECIMALS : 100) }) })
    return steps
  }

  #hold(item: string | undefined, count: number): Action[] {
    if (item === this.#item) return []
    this.#item = item
    return [{ kind: "hold", item: item ?? AIR, count: this.#detail === "exact" ? count : 1 }]
  }

  /** Goes where the person was if the click would not work from here, and looks the same way if that matters. */
  #approach(person: Stance, blocks: Pos[], look: Look | undefined): Action[] {
    const works = (place: Pos) => reaches(place, blocks[0]!) && !blocks.some((block) => overlaps(place, block))
    if (this.#detail === "exact") return this.#move({ ...person, to: rounded(this.#toScene(person.to), DECIMALS) })
    const there = this.#toScene(person.to)
    const to = works(this.#stance.to) ? this.#stance.to : ([rounded(there, 2), rounded(there, 100)].find(works) ?? there)
    return this.#move({ ...this.#stance, to, ...look })
  }

  #move(next: Stance): Action[] {
    const last = this.#stance
    if (comparePos(next.to, last.to) === 0 && next.yaw === last.yaw && next.pitch === last.pitch) return []
    this.#stance = next
    const turns = next.yaw !== last.yaw || next.pitch !== last.pitch
    return [{ kind: "move", to: next.to, ...(turns && lookOf(next)) }]
  }

  #toScene(place: Pos): Pos {
    return subtract(place, this.#origin)
  }
}

const NORMALS: Record<string, Pos> = { down: [0, -1, 0], up: [0, 1, 0], north: [0, 0, -1], south: [0, 0, 1], west: [-1, 0, 0], east: [1, 0, 0] }

/** Places on the way, because servers send a player back who moves too far in one tick. */
function wayBetween(from: Pos, to: Pos): Pos[] {
  const hops = Math.ceil(Math.hypot(...subtract(to, from)) / FARTHEST_HOP)
  return Array.from({ length: Math.max(0, hops - 1) }, (_, index) =>
    rounded(from.map((start, axis) => start + ((to[axis]! - start) * (index + 1)) / hops) as Pos, 2),
  )
}

const rounded = (place: Pos, parts: number): Pos => place.map((value) => Math.round(value * parts) / parts + 0) as Pos

const wrapped = (yaw: number): number => ((((yaw + 180) % 360) + 360) % 360) - 180

const lookOf = ({ yaw, pitch }: Look): Look => ({ yaw, pitch })

/** The simplest look that places a block like this one. */
function plainLook({ yaw, pitch }: Look, placed: string): Look {
  const step = /\brotation=/.test(placed) ? 22.5 : 90
  const vertical = /\b(facing|orientation)=(up|down)/.test(placed)
  return { yaw: wrapped(Math.round(yaw / step) * step) + 0, pitch: vertical ? Math.sign(pitch) * 90 : 0 }
}
