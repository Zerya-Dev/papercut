import type { Pos } from "../protocol.ts"
import { add, formatPos } from "../blocks.ts"
import type { Script, Step } from "../live/script.ts"
import type { RoomName } from "../room.ts"
import type { Placed } from "./machine.ts"

export type Kind = "lever" | "button" | "plate"

export interface Control {
  kind: Kind
  pos: Pos
  name: string
}

const KINDS: [Kind, RegExp][] = [
  ["lever", /^lever$/],
  ["button", /_button$/],
  ["plate", /_pressure_plate$/],
]

/** What a player can work with, levers before buttons and plates. */
export function controlsOf(blocks: Placed[]): Control[] {
  const named = blocks.map(({ pos, state }) => ({ pos, name: state.replace(/\[.*/, "") }))
  return KINDS.flatMap(([kind, pattern]) => named.filter(({ name }) => pattern.test(name)).map((block) => ({ kind, ...block })))
}

type Place = [x: number, y: number, z: number]

const START: Place = [-0.5, 2, -0.5]
const EYES = 1.62
/** Less than vanilla allows, so that a rounded position cannot matter. */
const REACH = 4
/** Vanilla sends a player back who moves more than 10 blocks in one tick. */
const LONGEST_MOVE = 8
/** Long enough for a chain of slow repeaters. */
const WAIT = 40

const distance = (a: Place, b: Place): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
const canReach = ([x, y, z]: Place, { pos }: Control): boolean => distance([x, y + EYES, z], [pos[0] + 0.5, pos[1] + 0.5, pos[2] + 0.5]) <= REACH

export const isInReach = (control: Control): boolean => canReach(START, control)

/** What works one control of this machine and waits. Nothing if no free place lets the player reach it. */
export function trialsOn(blocks: Placed[]): (control: Control | undefined) => Step[] | undefined {
  const taken = new Set(blocks.map(({ pos }) => formatPos(pos)))
  const isFree = ([x, y, z]: Place) => [0, 1].every((up) => !taken.has(formatPos([Math.floor(x), Math.floor(y) + up, Math.floor(z)])))
  return (control) => trial(control, isFree)
}

function trial(control: Control | undefined, isFree: (place: Place) => boolean): Step[] | undefined {
  if (!control) return [{ kind: "step", ticks: WAIT }]
  const target = control.kind === "plate" ? middle(control.pos) : isInReach(control) ? START : placeNear(control, isFree)
  const way = target && wayTo(target, isFree)
  if (!way) return undefined
  const moves = way.flatMap((to): Step[] => [act({ kind: "move", to }), { kind: "step", ticks: 1 }])
  // A step belongs to each move, but nothing needs to wait before a click.
  if (control.kind === "plate") return [...moves.slice(0, -1), { kind: "step", ticks: WAIT }]
  return [...moves, act({ kind: "use", pos: control.pos, face: "up" }), { kind: "step", ticks: WAIT }]
}

const act = (action: Extract<Step, { kind: "act" }>["action"]): Step => ({ kind: "act", player: "Tester", action })
const middle = ([x, y, z]: Pos): Place => [x + 0.5, y, z + 0.5]

function placeNear(control: Control, isFree: (place: Place) => boolean): Place | undefined {
  const around = [-3, -2, -1, 0, 1, 2, 3]
  return around
    .flatMap((x) => around.flatMap((y) => around.map((z) => middle(add(control.pos, [x, y, z])))))
    .filter((place) => isFree(place) && canReach(place, control))
    .sort((a, b) => distance(a, START) - distance(b, START))[0]
}

/** The places on the way, none of them in a block. Only they count, because a flying player may pass through blocks. */
function wayTo(target: Place, isFree: (place: Place) => boolean): Place[] | undefined {
  if (target === START) return []
  for (const height of [0, 8, 16, 32, 64, 128]) {
    const top = Math.max(START[1], target[1]) + height
    const corners: Place[] = height === 0 ? [target] : [[START[0], top, START[2]], [target[0], top, target[2]], target]
    const way = corners.flatMap((corner, index) => between(index === 0 ? START : corners[index - 1]!, corner))
    if (way.slice(0, -1).every(isFree)) return way
  }
  return undefined
}

function between(from: Place, to: Place): Place[] {
  const parts = Math.ceil(distance(from, to) / LONGEST_MOVE)
  return Array.from({ length: parts }, (_, index) => {
    const part = (index + 1) / parts
    return from.map((value, axis) => (part === 1 ? to[axis]! : Math.floor(value + (to[axis]! - value) * part) + (axis === 1 ? 0 : 0.5))) as Place
  })
}

/** A script that loads a file and works one control. */
export function scriptWith(steps: Step[], load: NonNullable<Script["load"]>, room?: RoomName): Script {
  return { players: ["Tester"], ...(room && { room }), scene: {}, load, steps }
}
