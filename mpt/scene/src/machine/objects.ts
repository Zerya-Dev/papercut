import type { ClassFile, Dynamic, MemberRef } from "../jar/class-file.ts"
import { placesOf, shapeOf } from "../jar/descriptor.ts"
import { link } from "./dynamic.ts"
import type { Machine } from "./machine.ts"
import { ARRAYS, ELEMENTS } from "./numbers.ts"
import type { Entry, Stack } from "./stack.ts"
import { type Expression, type JavaClass, JavaObject, type Locals, type Method, Missing, type Value } from "./values.ts"

export function present(machine: Machine, value: Value): Value {
  if (value === null || value === undefined) throw machine.thrown("java/lang/NullPointerException", "something is null")
  return value
}

export function access(machine: Machine, stack: Stack, name: string, { owner, name: field, descriptor }: MemberRef) {
  const isWide = placesOf(descriptor) === 2
  if (name === "getstatic") return stack.push(staticOf(machine, owner, field, descriptor), isWide, [], true)
  if (name === "putstatic") {
    const { run } = stack.pop()
    let found: { value: Value } | undefined
    return stack.act((locals) => {
      found ??= machine.staticField(owner, field, descriptor, false)
      found.value = run(locals)
    })
  }
  let place = -1
  if (name === "getfield") {
    const object = stack.pop()
    const { run } = object
    return stack.push((locals) => {
      if (place < 0) place = machine.placeOf(owner, field)
      const from = present(machine, run(locals))
      if (from.read !== undefined) from.read[place] = 1
      return from.fields[place]
    }, isWide, [object], true)
  }
  const [object, value] = stack.popAll(2) as [Entry, Entry]
  const [into, run] = [object.run, value.run]
  stack.act((locals) => {
    if (place < 0) place = machine.placeOf(owner, field)
    const target = present(machine, into(locals))
    target.fields[place] = run(locals)
  })
}

function staticOf(machine: Machine, owner: string, field: string, descriptor: string): Expression {
  let found: { value: Value } | undefined
  return () => {
    found ??= machine.staticField(owner, field, descriptor)
    if (found.value === undefined) throw new Missing(`${owner}.${field} was not made: ${machine.unfinished.get(owner) ?? "no reason is known"}`)
    return found.value
  }
}

export function invoke(machine: Machine, stack: Stack, name: string, { owner, name: called, descriptor }: MemberRef) {
  const { parameters, result } = shapeOf(descriptor)
  const isStatic = name === "invokestatic"
  const given = stack.popAll(parameters.length + (isStatic ? 0 : 1)).map(({ run }) => run)
  const call = isStatic || name === "invokespecial"
    ? straight(given, () => isStatic ? machine.static(owner, called, descriptor) : machine.special(owner, called, descriptor))
    : byClass(machine, given, called, descriptor)
  if (result === "V") stack.act(call)
  else stack.actFor(call, placesOf(result) === 2)
}

function straight(given: Expression[], find: () => Method): Expression {
  let method: Method | undefined
  return (locals) => {
    method ??= find()
    return method.call(valuesOf(given, locals))
  }
}

/** Most calls meet objects of the same class every time, so the last method is remembered. */
function byClass(machine: Machine, given: Expression[], name: string, descriptor: string): Expression {
  let last: JavaClass | undefined
  let method: Method | undefined
  return (locals) => {
    const values = valuesOf(given, locals)
    const cls = machine.classOf(values[0])
    if (cls !== last) {
      method = machine.virtual(cls, name, descriptor)
      last = cls
    }
    return method!.call(values)
  }
}

/** Every call gets a new array, because the called method keeps its local variables in it. */
function valuesOf(given: Expression[], locals: Locals): Value[] {
  switch (given.length) {
    case 0: return []
    case 1: return [given[0]!(locals)]
    case 2: return [given[0]!(locals), given[1]!(locals)]
    case 3: return [given[0]!(locals), given[1]!(locals), given[2]!(locals)]
    default: return given.map((run) => run(locals))
  }
}

export function dynamic(machine: Machine, file: ClassFile, stack: Stack, { bootstrap, name, descriptor }: Dynamic) {
  const { parameters, result } = shapeOf(descriptor)
  const given = stack.popAll(parameters.length).map(({ run }) => run)
  let run: ((values: Value[]) => Value) | undefined
  stack.actFor((locals) => {
    run ??= link(machine, file, file.bootstraps[bootstrap]!, name, descriptor)
    return run(valuesOf(given, locals))
  }, placesOf(result) === 2)
}

export function create(machine: Machine, stack: Stack, name: string) {
  let cls: JavaClass | undefined
  stack.actFor(() => {
    cls ??= machine.ready(name)
    machine.take(1)
    return new JavaObject(cls)
  }, false)
}

export function array(machine: Machine, stack: Stack, name: string, number: number, type: string) {
  if (name === "multianewarray") {
    const lengths = stack.popAll(number).map(({ run }) => run)
    return stack.actFor((locals) => nested(machine, type, lengths.map((run) => run(locals))), false)
  }
  const Typed = name === "newarray" ? ARRAYS[number] : undefined
  const { run } = stack.pop()
  stack.actFor((locals) => made(machine, run(locals), Typed), false)
}

export function element(machine: Machine, items: Expression, index: Expression): Expression {
  return (locals) => {
    const from = present(machine, items(locals))
    const at = index(locals)
    if (at < 0 || at >= from.length) throw outside(machine, at, from.length)
    return from[at]
  }
}

export function setElement(machine: Machine, items: Expression, index: Expression, value: Expression): (locals: Locals) => void {
  return (locals) => {
    const into = present(machine, items(locals))
    const at = index(locals)
    const given = value(locals)
    if (at < 0 || at >= into.length) throw outside(machine, at, into.length)
    into[at] = given
  }
}

const outside = (machine: Machine, at: number, length: number) => machine.thrown("java/lang/ArrayIndexOutOfBoundsException", `${at} of ${length}`)

function made(machine: Machine, length: number, Typed: (typeof ARRAYS)[number] | undefined): Value {
  if (length < 0) throw machine.thrown("java/lang/NegativeArraySizeException", String(length))
  machine.take(length)
  return Typed ? new Typed(length) : new Array(length).fill(null)
}

function nested(machine: Machine, type: string, [length, ...rest]: number[]): Value {
  const inner = type.slice(1)
  if (!rest.length) return made(machine, length!, ARRAYS[ELEMENTS[inner] ?? 0])
  return Array.from(made(machine, length!, undefined), () => nested(machine, inner, rest))
}
