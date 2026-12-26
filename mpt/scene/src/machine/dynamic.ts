import type { Bootstrap, ClassFile, Constant, MemberRef } from "../jar/class-file.ts"
import { classIn, shapeOf } from "../jar/descriptor.ts"
import type { Machine } from "./machine.ts"
import { JavaObject, type Value } from "./values.ts"

type Run = (values: Value[]) => Value

const NEW = 8
const STATIC = 6
const SPECIAL = 7

/** What an `invokedynamic` does: Java makes lambdas, joined texts, the methods of records and some switches with it. */
export function link(machine: Machine, file: ClassFile, bootstrap: Bootstrap, name: string, descriptor: string): Run {
  const { method, arguments: given } = bootstrap
  switch (method.owner) {
    case "java/lang/invoke/LambdaMetafactory": return lambda(machine, file, given, name, descriptor)
    case "java/lang/invoke/StringConcatFactory": return joined(machine, given, descriptor)
    case "java/lang/runtime/ObjectMethods": return ofRecord(machine, given, name)
    case "java/lang/runtime/SwitchBootstraps": return choice(machine, given)
    default: throw new Error(`${file.name} links with ${method.owner}, which is not known here`)
  }
}

function lambda(machine: Machine, file: ClassFile, given: Constant[], name: string, descriptor: string): Run {
  const [erased, handle, precise] = given as unknown as [{ value: string }, { type: number; method: MemberRef }, { value: string }]
  const { parameters: captured, result: type } = shapeOf(descriptor)
  const { type: kind, method } = handle
  const target = shapeOf(method.descriptor)
  const wanted = kind === STATIC || kind === NEW ? target.parameters : [`L${method.owner};`, ...target.parameters]
  const from = shapeOf(erased.value)
  const seen = shapeOf(precise.value)
  const changes = from.parameters.map((each, index) => conversion(machine, each, seen.parameters[index]!, wanted[captured.length + index]!))
  const back = conversion(machine, kind === NEW ? `L${method.owner};` : target.result, target.result, from.result)
  const run = runner(machine, kind, method)
  const cls = machine.define(`${file.name}$$${name}`, {
    interfaces: [classIn(type)],
    methods: { [name]: (self, ...values: Value[]) => back(run([...self.captured, ...values.map((value, index) => changes[index]!(value))])) },
  })
  return (values) => {
    const object = new JavaObject(cls)
    object.captured = values
    return object
  }
}

function runner(machine: Machine, kind: number, { owner, name, descriptor }: MemberRef): Run {
  if (kind === STATIC) return (values) => machine.static(owner, name, descriptor).call(values)
  if (kind === NEW) return (values) => machine.create(owner, descriptor, ...values)
  if (kind === SPECIAL) return (values) => machine.special(owner, name, descriptor).call(values)
  return (values) => machine.virtual(machine.classOf(values[0]), name, descriptor).call(values)
}

/** Lambdas take and give objects where the method behind them has primitive numbers, and the other way round. */
function conversion(machine: Machine, from: string, seen: string, to: string): (value: Value) => Value {
  const [isObject, wantsObject] = [from, to].map((type) => type.startsWith("L") || type.startsWith("["))
  if (to === "V" || from === "V" || isObject === wantsObject) return (value) => value
  return wantsObject ? (value) => machine.box(value, from) : (value) => widened(value.value, seen, to)
}

function widened(value: Value, from: string, to: string): Value {
  return to === "J" && from !== "Ljava/lang/Long;" ? BigInt(value) : value
}

function joined(machine: Machine, [recipe, ...constants]: Constant[], descriptor: string): Run {
  const { parameters } = shapeOf(descriptor)
  const parts = [...(recipe as { value: string }).value]
  return (values) => {
    let [value, constant] = [0, 0]
    return parts.map((part) => {
      if (part === "\u0001") return machine.text(values[value], parameters[value++])
      return part === "\u0002" ? String((constants[constant++] as { value: Value }).value) : part
    }).join("")
  }
}

function ofRecord(machine: Machine, [owner, , ...handles]: Constant[], name: string): Run {
  const fields = handles.map((handle) => (handle as { method: MemberRef }).method)
  const read = (object: Value) => fields.map((field) => ({ value: object.fields[machine.placeOf(field.owner, field.name)], type: field.descriptor }))
  if (name === "hashCode") {
    return ([object]) => read(object).reduce((hash, { value, type }) => (Math.imul(hash, 31) + machine.hash(value, type)) | 0, 0)
  }
  if (name === "equals") {
    return ([object, other]) => {
      if (!(other instanceof JavaObject) || other.cls !== object.cls) return 0
      const others = read(other)
      return read(object).every(({ value }, index) => machine.equal(value, others[index]!.value)) ? 1 : 0
    }
  }
  const title = (owner as { value: string }).value.split(/[/$]/).at(-1)
  return ([object]) => `${title}[${read(object).map(({ value, type }, index) => `${fields[index]!.name}=${machine.text(value, type)}`).join(", ")}]`
}

function choice(machine: Machine, labels: Constant[]): Run {
  const fits = (value: Value, label: Constant) => {
    if (label.kind === "class") return machine.isInstance(value, label.value)
    if (label.kind === "string") return value === label.value || value.enumName === label.value
    return label.kind === "int" && value.value === label.value
  }
  return ([value, start]) => {
    if (value === null) return -1
    const found = labels.findIndex((label, index) => index >= start && fits(value, label))
    return found < 0 ? labels.length : found
  }
}
