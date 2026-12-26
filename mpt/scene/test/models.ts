import type { Machine } from "../src/machine/machine.ts"
import { isA, type JavaClass, JavaObject, type Value } from "../src/machine/values.ts"
import { poseOf } from "../src/shapes.ts"
import { constantsOf } from "../src/stand-ins/language.ts"
import type { Keyed } from "../src/stand-ins/keyed.ts"
import type { Moment } from "./moments.ts"

const MODEL = "net/minecraft/client/model/Model"
const HOLDS_MODELS = /^net\/minecraft\/client\/(renderer\/entity|model)\//

/** All models that an object holds, by the way to them. */
export function modelsIn(machine: Machine, object: Value, path = "", found = new Map<string, JavaObject>(), seen = new Set<Value>()): Map<string, JavaObject> {
  if (!(object instanceof JavaObject) || seen.has(object)) return found
  seen.add(object)
  const go = (value: Value, step: string) => modelsIn(machine, value, `${path}/${step}`, found, seen)
  if (isA(object.cls, MODEL)) found.set(path, object)
  else if (isA(object.cls, "java/util/Map")) for (const { key, value } of (object.keyed as Keyed).all()) go(value, machine.text(key))
  else if (isA(object.cls, "java/util/List")) for (const [index, item] of object.items.entries()) go(item, String(index))
  else if (HOLDS_MODELS.test(object.cls.name)) for (const [place, { name }] of object.cls.fields.entries()) go(object.fields[place], name)
  return found
}

/** The class of the state that a model takes, which is the one of its renderer if that fits. */
export function stateFor(machine: Machine, model: JavaObject, given: JavaClass): string {
  for (let cls: JavaClass | undefined = model.cls; cls; cls = cls.parent) {
    for (const { name, isBridge, shape } of cls.methods.values()) {
      if (name !== "setupAnim" || isBridge) continue
      const wanted = shape.parameters[0]!.slice(1, -1)
      return wanted === "java/lang/Object" || isA(given, wanted) ? given.name : machine.class(wanted).name
    }
  }
  throw new Error(`${model.cls.name} does not move`)
}

export function stateAt(machine: Machine, type: string, moment: Moment): JavaObject {
  const cls = machine.ready(type)
  const state = cls.parent?.name === "java/lang/Enum" ? constantsOf(machine, type)[0]! : machine.create(type)
  for (const [name, value] of Object.entries(moment)) {
    const { type } = cls.fields[machine.placeOf(cls.name, name)]!
    if (typeof value === "boolean") machine.setField(state, name, value ? 1 : 0)
    else if (typeof value === "string") machine.setField(state, name, constantsOf(machine, type.slice(1, -1)).find(({ enumName }) => enumName === value))
    else if (type.startsWith("L")) machine.call(machine.field(state, name), "start", value)
    else machine.setField(state, name, type === "F" ? Math.fround(value) : value)
  }
  return state
}

/** The pose of every part, and whether it and its cubes are seen. */
export function partsOf(machine: Machine, part: JavaObject, path = "", all: Record<string, unknown> = {}): Record<string, unknown> {
  all[`${path}/`] = [poseOf(machine, part), machine.field(part, "visible") === 1, machine.field(part, "skipDraw") === 1]
  for (const { key, value } of (machine.field(part, "children").keyed as Keyed).all()) partsOf(machine, value, `${path}/${key}`, all)
  return all
}
