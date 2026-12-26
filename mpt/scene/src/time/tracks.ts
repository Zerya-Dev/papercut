import type { BlockState, EntityChange, EntityState, Place, Probe } from "../../../src/protocol.ts"
import { blockName } from "../block.ts"
import type { Entity, HeldItem } from "./entity.ts"
import { between, type Fix, forward, type Motion, motionOf } from "./motion.ts"
import { AIR, keyOf, stateAt, type Timeline } from "./timeline.ts"

type EntityProbe = Extract<Probe, { kind: "entity" }>
type Of<Change extends EntityChange["change"]> = Extract<EntityProbe, { change: Change }>

/** Every entity that one player saw, at any moment. */
export interface Tracks {
  at(tick: number): Entity[]
  /** All places that were recorded, of all of them. */
  places: readonly Place[]
  types: ReadonlySet<string>
}

export const NO_TRACKS: Tracks = { at: () => [], places: [], types: new Set() }

const HEAD_TURN = 75
const HEAD_REST = 10
/** How far down a floor is looked for. */
const DEEP = 64
const NEARLY = 1e-3
const FLUID = /^(water|lava)$/

const known = new WeakMap<readonly Probe[], { timeline: Timeline; tracks: Tracks }>()

export function tracksOf(probes: readonly Probe[], timeline: Timeline, lastTick: number): Tracks {
  const before = known.get(probes)
  if (before?.timeline === timeline) return before.tracks
  const found = livesOf(probes)
  const lives = found.map((life) => new Track(life, timeline, lastTick))
  const tracks: Tracks = {
    at: (tick) => lives.filter((life) => life.from <= tick && tick < life.to).map((life) => life.at(tick)),
    places: lives.flatMap(({ fixes }) => fixes.map(({ pos }) => pos)),
    types: new Set(found.map(({ appear }) => appear.type)),
  }
  known.set(probes, { timeline, tracks })
  return tracks
}

/** One entity from the moment it appears until it is gone. Later ones may have the same name. */
interface Life {
  appear: Of<"appear">
  probes: EntityProbe[]
  gone: number | undefined
}

function livesOf(probes: readonly Probe[]): Life[] {
  const lives: Life[] = []
  const open = new Map<string, Life>()
  for (const probe of probes) {
    if (probe.kind !== "entity") continue
    if (probe.change === "appear") {
      const life: Life = { appear: probe, probes: [], gone: undefined }
      open.set(probe.entity, life)
      lives.push(life)
    }
    const life = open.get(probe.entity)
    if (!life) continue
    life.probes.push(probe)
    if (probe.change === "disappear") {
      life.gone = probe.tick
      open.delete(probe.entity)
    }
  }
  return lives
}

/** Everything that changes a little in every tick. */
interface Frame {
  pos: Place
  yaw: number
  pitch: number
  head: number
  body: number
  walked: number
  speed: number
  isRecorded: boolean
}

type Turn = Pick<Frame, "yaw" | "pitch" | "head">

class Track {
  readonly from: number
  readonly to: number
  private readonly life: Life
  private readonly block: BlockState | undefined
  private readonly motion: Motion
  readonly fixes: readonly Fix[]
  private readonly timeline: Timeline
  private made: Frame[] | undefined

  constructor(life: Life, timeline: Timeline, lastTick: number) {
    this.life = life
    this.timeline = timeline
    this.from = life.appear.tick
    this.to = life.gone ?? lastTick + 1
    this.fixes = fixesOf(life)
    this.motion = this.floats() ? { ...motionOf(life.appear.type), gravity: 0 } : motionOf(life.appear.type)
    this.block = life.appear.type === "falling_block" ? life.appear.block ?? this.fallingBlock() : undefined
  }

  at(tick: number): Entity {
    const { appear, probes } = this.life
    const frames = (this.made ??= this.frames())
    const index = Math.min(Math.floor(tick - this.from), frames.length - 1)
    const [now, next] = [frames[index]!, frames[index + 1] ?? frames[index]!]
    const share = Math.min(1, tick - this.from - index)
    const mix = (a: number, b: number) => a + (b - a) * share
    const past = probes.filter((probe) => probe.tick <= tick)
    const last = <Change extends EntityChange["change"]>(change: Change, wanted: (probe: Of<Change>) => boolean = () => true) =>
      past.findLast((probe): probe is Of<Change> => probe.change === change && wanted(probe as Of<Change>))
    const since = (probe: EntityProbe | undefined) => probe && tick - probe.tick
    return {
      name: appear.entity,
      type: appear.type,
      pos: now.pos.map((value, axis) => mix(value, next.pos[axis]!)) as Place,
      velocity: now.pos.map((value, axis) => next.pos[axis]! - value) as Place,
      yaw: turned(now.yaw, next.yaw, share),
      pitch: mix(now.pitch, next.pitch),
      head: turned(now.head, next.head, share),
      body: turned(now.body, next.body, share),
      ground: last("move", ({ ground }) => ground !== undefined)?.ground ?? false,
      walk: { position: mix(now.walked, next.walked), speed: mix(now.speed, next.speed) },
      pose: last("pose")?.pose ?? "standing",
      flags: last("flags")?.flags ?? [],
      baby: false,
      ...toldOf(past),
      items: itemsOf(past),
      block: this.block,
      age: tick - this.from,
      sinceHurt: since(last("hurt")),
      sinceSwing: since(last("swing")),
      sinceDeath: since(last("event", ({ event }) => event === "death")),
      isRecorded: now.isRecorded && share === 0,
    }
  }

  private frames(): Frame[] {
    const places = this.places()
    const turns = turnsOf(this.life, places.length)
    const frames: Frame[] = []
    let still = 0
    places.forEach(({ pos, isRecorded }, index) => {
      const [before, turn] = [frames.at(-1), turns[index]!]
      const way = before ? Math.hypot(pos[0] - before.pos[0], pos[2] - before.pos[2]) : 0
      const isMoving = way ** 2 > 2.5e-7
      still = isMoving || (before && before.head !== turn.head) ? 0 : still + 1
      const speed = before ? before.speed + (Math.min(way * 4, 1) - before.speed) * 0.4 : 0
      frames.push({ pos, isRecorded, ...turn, body: bodyOf(before?.body ?? turn.yaw, turn, isMoving, still), walked: (before?.walked ?? 0) + speed, speed })
    })
    return frames
  }

  private places(): { pos: Place; isRecorded: boolean }[] {
    const places = this.fixes.flatMap((fix, index) => {
      const next = this.fixes[index + 1]
      const way = next ? between(this.motion, fix, next, this.floorBelow(fix, Math.min(fix.pos[1], next.pos[1]))) : this.ending(fix)
      return [{ pos: fix.pos, isRecorded: true }, ...way.map((pos) => ({ pos, isRecorded: pos.every((value, axis) => value === fix.pos[axis]) }))]
    })
    return places
  }

  /** After the last recorded place. */
  private ending(fix: Fix): Place[] {
    const { gone } = this.life
    const ticks = this.to - 1 - fix.tick
    if (fix.ground || ticks < 1) return Array.from({ length: Math.max(0, ticks) }, () => fix.pos)
    const landed = this.block !== undefined && gone !== undefined ? this.landing(fix, gone) : undefined
    return forward(this.motion, fix, ticks, landed ?? this.floorBelow(fix, fix.pos[1]))
  }

  /** Recordings do not say that a thing has no gravity, but then nothing pulls it down in its first tick. */
  private floats(): boolean {
    const { appear, probes } = this.life
    const { gravity, movesFirst } = motionOf(appear.type)
    const first = probes.find((probe): probe is Of<"move"> => probe.change === "move")
    if (movesFirst || first?.ground !== false || first.tick > appear.tick + 1) return false
    const cell = keyOf(appear.pos.map(Math.floor) as Place)
    if (FLUID.test(blockName(stateAt(this.timeline, cell, appear.tick)))) return false
    const pull = (appear.velocity?.[1] ?? 0) - ((first.pos ?? appear.pos)[1] - appear.pos[1])
    return Math.abs(pull) < gravity / 4
  }

  /** A falling block that ends becomes a block in the same tick. */
  private landing({ pos: [x, y, z] }: Fix, gone: number): number | undefined {
    const name = blockName(this.block!)
    const own = (this.timeline.changes.get(gone) ?? []).map(({ key, after }) => ({ at: key.split(" ").map(Number), after }))
      .filter(({ at, after }) => at[0] === Math.floor(x) && at[2] === Math.floor(z) && at[1]! <= y + 1 && blockName(after) === name)
    return own.length > 0 ? Math.max(...own.map(({ at }) => at[1]!)) : undefined
  }

  /** The top of the highest block that is not above `most`. Shapes are not known here, so every block counts as a full one. */
  private floorBelow({ tick, pos: [x, , z] }: Fix, most: number): number {
    const top = Math.floor(most + NEARLY)
    for (let y = top; y > top - DEEP; y--) {
      const name = blockName(stateAt(this.timeline, keyOf([Math.floor(x), y - 1, Math.floor(z)]), tick))
      if (name !== AIR && !FLUID.test(name)) return y
    }
    return -Infinity
  }

  /** Old recordings do not tell it, but a block goes away where one begins to fall, and comes back where it lands. */
  private fallingBlock(): BlockState | undefined {
    const { appear, gone } = this.life
    const cell = appear.pos.map(Math.floor) as [number, number, number]
    const start = [appear.tick, appear.tick - 1].flatMap((tick) => this.timeline.changes.get(tick) ?? [])
      .find(({ key, before }) => key === keyOf(cell) && before !== AIR && !FLUID.test(blockName(before)))
    if (start) return start.before
    const end = gone === undefined ? undefined : (this.timeline.changes.get(gone) ?? [])
      .find(({ key, after }) => key.startsWith(`${cell[0]} `) && key.endsWith(` ${cell[2]}`) && after !== AIR && !FLUID.test(blockName(after)))
    return end?.after
  }
}

/** All places that the recording has, at most one for each tick. */
function fixesOf({ appear, probes }: Life): Fix[] {
  const fixes = new Map<number, Fix>()
  let now: Fix = { tick: appear.tick, pos: appear.pos, velocity: appear.velocity ?? [0, 0, 0], ground: false }
  fixes.set(now.tick, now)
  for (const probe of probes) {
    if (probe.change === "velocity") now = { ...now, tick: probe.tick, velocity: probe.velocity }
    else if (probe.change === "move" && (probe.pos || probe.ground !== undefined)) {
      let tick = probe.tick - (probe.steps ?? []).reduce((sum, { ticks }) => sum + ticks, 0)
      for (const step of probe.steps ?? []) {
        tick += step.ticks
        if (tick < probe.tick && tick > now.tick) fixes.set(tick, { ...now, tick, pos: step.pos })
      }
      now = { ...now, tick: probe.tick, pos: probe.pos ?? now.pos, ground: probe.ground ?? now.ground }
    } else continue
    // A speed without a place says nothing about where it is.
    if (probe.change === "move" || fixes.has(now.tick)) fixes.set(now.tick, now)
  }
  return [...fixes.values()].sort((a, b) => a.tick - b.tick)
}

/** Turns are told as rarely as places, so they too happen in the last ticks before. */
function turnsOf({ appear, probes }: Life, length: number): Turn[] {
  const { interval } = motionOf(appear.type)
  const first: Turn = { yaw: appear.yaw, pitch: appear.pitch, head: appear.head ?? appear.yaw }
  const turns = Array.from({ length }, () => ({ ...first }))
  for (const part of ["yaw", "pitch", "head"] as const) {
    let [before, value] = [appear.tick, first[part]]
    for (const probe of probes) {
      if (probe.change !== "move" || probe[part] === undefined) continue
      const start = Math.max(before, probe.tick - interval)
      for (let tick = start + 1; tick <= probe.tick; tick++) {
        const turn = turns[tick - appear.tick]
        if (turn) turn[part] = turned(value, probe[part]!, (tick - start) / (probe.tick - start))
      }
      for (let index = probe.tick - appear.tick; index < length; index++) turns[index]![part] = probe[part]!
      ;[before, value] = [probe.tick, probe[part]!]
    }
  }
  return turns
}

/** The body goes where the feet go. Without a step it follows the head, but slowly. */
function bodyOf(before: number, { yaw, head }: Turn, isMoving: boolean, still: number): number {
  if (isMoving) return yaw
  const most = still > HEAD_REST ? HEAD_TURN * Math.max(0, 1 - (still - HEAD_REST) / HEAD_REST) : HEAD_TURN
  const away = shortest(before, head)
  return Math.abs(away) <= most ? before : head - Math.sign(away) * most
}

const shortest = (from: number, to: number): number => ((((to - from) % 360) + 540) % 360) - 180
const turned = (from: number, to: number, share: number): number => from + shortest(from, to) * share

function toldOf(past: readonly EntityProbe[]): EntityState {
  const told: EntityState = {}
  for (const probe of past) {
    if (probe.change !== "state") continue
    const { tick: _, kind: __, entity: ___, change: ____, ...state } = probe
    Object.assign(told, state)
  }
  return told
}

function itemsOf(probes: readonly EntityProbe[]): Record<string, HeldItem> {
  const items: Record<string, HeldItem> = {}
  for (const probe of probes) {
    if (probe.change !== "equip") continue
    if (probe.item === undefined) delete items[probe.slot]
    else items[probe.slot] = { item: probe.item, count: probe.count ?? 1 }
  }
  return items
}
