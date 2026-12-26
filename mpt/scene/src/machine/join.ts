import type { ClassFile, Code, Constant, Dynamic, MemberRef } from "../jar/class-file.ts"
import { placesOf } from "../jar/descriptor.ts"
import { type Instruction, type Instructions, instructionsOf } from "../jar/instructions.ts"
import { beginnings, type Block, type End, endsBlock, stackAt } from "./blocks.ts"
import type { Machine } from "./machine.ts"
import { BINARY, COMPARE, CONDITION, UNARY } from "./numbers.ts"
import { access, array, create, dynamic, element, invoke, present, setElement } from "./objects.ts"
import { type Entry, Stack } from "./stack.ts"
import { type Expression, isA, type Locals, type Method, Thrown, type Value } from "./values.ts"

/**
 * Turns a method into linked functions, once. It is about twice as fast as one step for each instruction, and
 * unlike JavaScript made from text it works on pages with a strict security policy.
 */
export function join(machine: Machine, file: ClassFile, method: Method, code: Code): Method["call"] {
  const places = method.shape.parameters.map(placesOf)
  if (!method.isStatic) places.unshift(1)
  const starts = places.map((_, index) => places.slice(0, index).reduce((sum, place) => sum + place, 0))
  const instructions = instructionsOf(file, code)
  const { blocks, size } = blocksOf(machine, file, instructions, code)
  const about = `${file.name}.${method.name}`

  const run = (locals: Locals, start: number, reached: { at: number }): Value => {
    for (let at = start; ;) {
      const { statements, size, end } = blocks[at]!
      reached.at = at
      machine.steps -= size
      if (machine.steps < 0) throw new Error(`the class files do not come to an end, in ${about}`)
      for (let index = 0; index < statements.length; index++) statements[index]!(locals)
      const result = end.run(locals)
      if (end.isLast) return result
      at = result
    }
  }
  const guarded = (locals: Locals, start: number): Value => {
    const { depth } = machine
    const reached = { at: start }
    for (let at = start; ;) {
      try {
        return run(locals, at, reached)
      } catch (error) {
        const handler = error instanceof Thrown && instructions.handlers.find(({ from, to, type }) =>
          reached.at >= from && reached.at < to && (type === undefined || isA(error.object.cls, type)))
        if (!handler) throw error
        machine.depth = depth
        locals[code.locals] = error.object
        at = handler.at
      }
    }
  }
  const isSpread = places.includes(2)
  const [first] = blocks
  if (first!.end.isLast && !first!.statements.length && !isSpread && !instructions.handlers.length) {
    // Most methods only give a field away. They call nothing, so they cannot go too deep either.
    const { size: steps, end } = first!
    return (values) => {
      machine.steps -= steps
      return end.run(values)
    }
  }
  const nobody = { at: 0 }
  const isFull = !isSpread && size <= places.length
  return (values) => {
    if (machine.depth >= machine.limits.depth) throw new Error(`the class files call too deep, in ${about}`)
    let locals: Locals = values
    if (!isFull) {
      locals = new Array(size)
      for (let index = 0; index < starts.length; index++) locals[starts[index]!] = values[index]
    }
    machine.depth++
    const result = instructions.handlers.length ? guarded(locals, 0) : run(locals, 0, nobody)
    machine.depth--
    return result
  }
}

/** By the index of their first instruction. What nothing leads to is left out. */
function blocksOf(machine: Machine, file: ClassFile, instructions: Instructions, { locals: first, stack: places }: Code): { blocks: Block[]; size: number } {
  const { list, handlers } = instructions
  const starts = beginnings(instructions)
  const blocks = new Array<Block>(list.length)
  let size = first + places
  const waiting: [number, boolean[]][] = [[0, []], ...handlers.map(({ at }): [number, boolean[]] => [at, [false]])]
  for (let work = waiting.pop(); work; work = waiting.pop()) {
    const [from, shape] = work
    if (blocks[from]) continue
    if (from >= list.length) throw new Error(`a method of ${file.name} has no end`)
    const to = starts.find((start) => start > from) ?? list.length
    const stack = new Stack(stackAt(shape, first), first + places)
    let end: End | undefined
    const goTo = (target: number) => {
      waiting.push([target, stack.entries.map(({ isWide }) => isWide)])
      return target
    }
    for (let index = from; index < to; index++) {
      const instruction = list[index]!
      if (!step(machine, file, stack, instruction)) end = leave(machine, stack, instruction, index + 1, goTo, first)
    }
    if (!end) {
      goTo(to)
      stack.leave(first)
      end = { isLast: false, run: () => to }
    }
    size = Math.max(size, stack.free)
    blocks[from] = { size: to - from, statements: stack.statements, end }
  }
  return { blocks, size }
}

const isWide = (letter: string | undefined) => letter === "l" || letter === "d"
const nameIn = (constant: Constant | undefined) => (constant as { value: string } | undefined)?.value ?? ""
const zero: Expression = () => 0
const nothing: Expression = () => null

/** What the condition needs is read before the stack is left. */
function leave(machine: Machine, stack: Stack, { name, target, cases }: Instruction, after: number, goTo: (target: number) => number, first: number): End {
  const ended = (run: Expression): End => {
    stack.leave(first)
    return { isLast: false, run }
  }
  if (name === "return") return { isLast: true, run: () => undefined }
  if (name.endsWith("return")) return { isLast: true, run: stack.pop().run }
  if (name === "athrow") {
    const { run } = stack.pop()
    return { isLast: true, run: (locals) => { throw new Thrown(present(machine, run(locals))) } }
  }
  if (name === "goto") {
    goTo(target)
    return ended(() => target)
  }
  const needed = stack.popAll(/^if_/.test(name) ? 2 : 1)
  const [a, b] = stack.entries.length ? needed.map((entry) => stack.fix(entry)) : needed
  goTo(target)
  if (name === "switch") {
    const { run } = a!
    for (const at of cases!.values()) goTo(at)
    return ended((locals) => cases!.get(run(locals)) ?? target)
  }
  goTo(after)
  const [, against, how] = /^if(_icmp|_acmp|)(\w\w|null|nonnull)$/.exec(name)!
  if (how === "null" || how === "nonnull") return ended(CONDITION[how === "null" ? "eq" : "ne"]!(a!.run, nothing, target, after))
  return ended(CONDITION[how!]!(a!.run, against ? b!.run : zero, target, after))
}

/** Puts one instruction on the stack or among the statements. False if it ends the block. */
function step(machine: Machine, file: ClassFile, stack: Stack, { name, number, step, constant }: Instruction): boolean {
  if (numeric(stack, name) || moving(machine, stack, name, number) || shuffling(stack, name)) return true
  switch (name) {
    case "nop": case "checkcast": return true
    case "monitorenter": case "monitorexit": stack.pop(); return true
    case "aconst_null": stack.push(nothing); return true
    case "bipush": case "sipush": stack.push(() => number); return true
    case "ldc": case "ldc_w": case "ldc2_w": load(machine, stack, constant!); return true
    case "iinc": stack.store(number, (locals) => (locals[number] + step) | 0); return true
    case "getstatic": case "putstatic": case "getfield": case "putfield": access(machine, stack, name, constant as MemberRef); return true
    case "invokevirtual": case "invokeinterface": case "invokespecial": case "invokestatic": invoke(machine, stack, name, constant as MemberRef); return true
    case "invokedynamic": dynamic(machine, file, stack, constant as Dynamic); return true
    case "new": create(machine, stack, nameIn(constant)); return true
    case "newarray": case "anewarray": case "multianewarray": array(machine, stack, name, number, nameIn(constant)); return true
    case "arraylength": {
      const entry = stack.pop()
      stack.push((locals) => present(machine, entry.run(locals)).length, false, [entry])
      return true
    }
    case "instanceof": {
      const entry = stack.pop()
      const wanted = nameIn(constant)
      stack.push((locals) => machine.isInstance(entry.run(locals), wanted) ? 1 : 0, false, [entry])
      return true
    }
  }
  if (endsBlock(name)) return false
  throw new Error(`the instruction ${name} is not known here`)
}

function load(machine: Machine, stack: Stack, constant: Constant) {
  if (constant.kind === "class") return stack.push(() => machine.classObject(constant.value))
  const { kind, value } = constant as { kind: string; value: Value }
  stack.push(() => value, kind === "long" || kind === "double")
}

function numeric(stack: Stack, name: string): boolean {
  const [, letter, digits] = /^([ilfd])const_(m1|\d)$/.exec(name) ?? []
  if (letter) {
    const plain = digits === "m1" ? -1 : Number(digits)
    const value = letter === "l" ? BigInt(plain) : plain
    stack.push(() => value, isWide(letter))
    return true
  }
  const unary = UNARY[name]
  if (unary) {
    const entry = stack.pop()
    stack.push(unary(entry.run), isWide(name.endsWith("neg") ? name[0] : name[2]), [entry])
    return true
  }
  const binary = BINARY[name] ?? COMPARE[name]
  if (!binary) return false
  const [a, b] = stack.popAll(2) as [Entry, Entry]
  stack.push(binary(a.run, b.run), name in BINARY && isWide(name[0]), [a, b])
  return true
}

function moving(machine: Machine, stack: Stack, name: string, number: number): boolean {
  const [, type, inArray, action] = /^([ailfdbcs])(a?)(load|store)$/.exec(name) ?? []
  if (!type) return false
  if (!inArray) {
    if (action === "store") stack.store(number, stack.pop().run)
    else stack.entries.push({ run: (locals) => locals[number], isWide: isWide(type), isLoose: false, reads: [number] })
  } else if (action === "load") {
    const [items, index] = stack.popAll(2) as [Entry, Entry]
    stack.push(element(machine, items.run, index.run), isWide(type), [items, index], true)
  } else {
    const [items, index, value] = stack.popAll(3) as [Entry, Entry, Entry]
    stack.act(setElement(machine, items.run, index.run, value.run))
  }
  return true
}

function shuffling(stack: Stack, name: string): boolean {
  if (name === "pop" || (name === "pop2" && stack.entries.at(-1)?.isWide)) {
    const { run } = stack.pop()
    stack.act(run)
    return true
  }
  if (name === "pop2") return shuffling(stack, "pop") && shuffling(stack, "pop")
  if (name === "swap") {
    stack.entries.push(...stack.popAll(2).reverse())
    return true
  }
  const [, amount, below] = /^dup(2?)(?:_x(\d))?$/.exec(name) ?? []
  if (amount === undefined) return false
  const copied = stack.popPlaces(amount ? 2 : 1).map((entry) => stack.fix(entry))
  const skipped = stack.popPlaces(Number(below ?? 0))
  stack.entries.push(...copied, ...skipped, ...copied)
  return true
}
