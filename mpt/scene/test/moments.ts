import type { Machine } from "../src/machine/machine.ts"
import { constantsOf } from "../src/stand-ins/language.ts"

/** Values for fields of a state. Both sides take those that the state has. */
export type Moment = Record<string, number | boolean | string>

const LOOKING = { yRot: 60, xRot: -35, bodyRot: 110 }
const NAMED: Record<string, Moment> = {
  standing: { ageInTicks: 13.25 },
  walking1: { ageInTicks: 7.5, walkAnimationPos: 0.75, walkAnimationSpeed: 0.4 },
  walking2: { ageInTicks: 40, walkAnimationPos: 3.3, walkAnimationSpeed: 1 },
  walking3: { ageInTicks: 1234.5, walkAnimationPos: 87.6, walkAnimationSpeed: 0.9 },
  looking: { ageInTicks: 3, ...LOOKING },
  baby: { ageInTicks: 21, isBaby: true, ageScale: 0.5, walkAnimationPos: 2.1, walkAnimationSpeed: 0.7, ...LOOKING },
  hurt: { ageInTicks: 21, hasRedOverlay: true, hurtTime: 6.5, damageTime: 6.5, damage: 3, walkAnimationSpeed: 1.5, walkAnimationPos: 9 },
  dying: { ageInTicks: 77, deathTime: 9.5, hasRedOverlay: true },
}
const MIXED = 12

/** The named moments, one with each animation and each constant, and some in which everything has a value. */
export function momentsFor(machine: Machine, state: string): Record<string, Moment> {
  // A state may have a field of the same name as its parent. The other one then keeps its first value.
  const fields = machine.ready(state).fields.filter(({ name }, index, all) => index === all.findLastIndex((other) => other.name === name))
  const names = new Set(fields.map(({ name }) => name))
  const moments: Record<string, Moment> = {}
  for (const [name, moment] of Object.entries(NAMED)) moments[name] = Object.fromEntries(Object.entries(moment).filter(([field]) => names.has(field)))
  const random = randomFrom(state)
  const constants = new Map(fields.filter(({ type }) => isEnum(machine, type)).map(({ name, type }) => [name, constantsOf(machine, type.slice(1, -1)).map(({ enumName }) => enumName as string)]))
  for (const { name, type } of fields) {
    if (type === ANIMATION) for (const age of [0.25, 4, 11.5, 33.3]) moments[`${name} after ${age}`] = { ageInTicks: 100 + age, [name]: 100 }
    if (type === "Z") moments[name] = { ageInTicks: 15, [name]: true, ...(names.has("walkAnimationPos") && { walkAnimationPos: 4, walkAnimationSpeed: 0.6 }) }
    for (const constant of constants.get(name) ?? []) moments[`${name} ${constant}`] = { ageInTicks: 31.5, [name]: constant }
  }
  for (let index = 0; index < MIXED; index++) {
    const moment: Moment = {}
    for (const { name, type } of fields) {
      const values = constants.get(name)
      if (type === "F" || type === "D") moment[name] = Math.fround(random() * rangeOf(name) * (/rot|angle|tilt/i.test(name) && random() < 0.5 ? -1 : 1))
      else if (type === "Z") moment[name] = random() < 0.5
      else if (type === "I") moment[name] = Math.floor(random() * 20)
      else if (type === ANIMATION && random() < 0.4) moment[name] = Math.floor(random() * 200)
      else if (values) moment[name] = values[Math.floor(random() * values.length)]!
    }
    // In the game it is at least one tick, and anything less has no square root there.
    if (typeof moment.deathTime === "number") moment.deathTime += 1
    moments[`mixed ${index}`] = moment
  }
  return moments
}

const ANIMATION = "Lnet/minecraft/world/entity/AnimationState;"

function isEnum(machine: Machine, type: string): boolean {
  return type.startsWith("Lnet/") && machine.class(type.slice(1, -1)).parent?.name === "java/lang/Enum"
}

function rangeOf(name: string): number {
  if (/rot$/i.test(name)) return 90
  return /age|time|pos$|ticks/i.test(name) ? 200 : 1
}

/** The same numbers on every run, without a dependency on the clock or on the engine. */
function randomFrom(seed: string): () => number {
  let state = [...seed].reduce((hash, letter) => Math.imul(hash ^ letter.charCodeAt(0), 16777619), 2166136261)
  return () => {
    state = Math.imul(state ^ (state >>> 15), 2246822507) + 0x9e3779b9 | 0
    return ((state ^ (state >>> 13)) >>> 0) / 2 ** 32
  }
}
