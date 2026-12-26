import { type ClassFile, type Code, type Constant, Reader } from "./class-file.ts"

/** One instruction. The short forms are written out: `iload_1` is an `iload` with the number 1. */
export interface Instruction {
  name: string
  /** A local variable, a number to push, a primitive type or how many dimensions. */
  number: number
  /** What `iinc` adds. */
  step: number
  /** Where a jump goes, as the index of an instruction. */
  target: number
  constant?: Constant
  cases?: Map<number, number>
}

export interface Block {
  from: number
  to: number
  at: number
  type: string | undefined
}

export interface Instructions {
  list: Instruction[]
  handlers: Block[]
}

const NAMES = `nop aconst_null iconst_m1 iconst_0 iconst_1 iconst_2 iconst_3 iconst_4 iconst_5 lconst_0 lconst_1 fconst_0
fconst_1 fconst_2 dconst_0 dconst_1 bipush sipush ldc ldc_w ldc2_w iload lload fload dload aload iload_0 iload_1 iload_2
iload_3 lload_0 lload_1 lload_2 lload_3 fload_0 fload_1 fload_2 fload_3 dload_0 dload_1 dload_2 dload_3 aload_0 aload_1
aload_2 aload_3 iaload laload faload daload aaload baload caload saload istore lstore fstore dstore astore istore_0
istore_1 istore_2 istore_3 lstore_0 lstore_1 lstore_2 lstore_3 fstore_0 fstore_1 fstore_2 fstore_3 dstore_0 dstore_1
dstore_2 dstore_3 astore_0 astore_1 astore_2 astore_3 iastore lastore fastore dastore aastore bastore castore sastore pop
pop2 dup dup_x1 dup_x2 dup2 dup2_x1 dup2_x2 swap iadd ladd fadd dadd isub lsub fsub dsub imul lmul fmul dmul idiv ldiv
fdiv ddiv irem lrem frem drem ineg lneg fneg dneg ishl lshl ishr lshr iushr lushr iand land ior lor ixor lxor iinc i2l
i2f i2d l2i l2f l2d f2i f2l f2d d2i d2l d2f i2b i2c i2s lcmp fcmpl fcmpg dcmpl dcmpg ifeq ifne iflt ifge ifgt ifle
if_icmpeq if_icmpne if_icmplt if_icmpge if_icmpgt if_icmple if_acmpeq if_acmpne goto jsr ret tableswitch lookupswitch
ireturn lreturn freturn dreturn areturn return getstatic putstatic getfield putfield invokevirtual invokespecial
invokestatic invokeinterface invokedynamic new newarray anewarray arraylength athrow checkcast instanceof monitorenter
monitorexit wide multianewarray ifnull ifnonnull goto_w`.split(/\s+/)

const WIDE = NAMES.indexOf("wide")

export function instructionsOf(file: ClassFile, code: Code): Instructions {
  const reader = new Reader(code.bytes)
  const list: Instruction[] = []
  const indices = new Map<number, number>()
  while (reader.at < code.bytes.length) {
    indices.set(reader.at, list.length)
    list.push(read(file, reader))
  }
  const index = (at: number) => {
    const found = at === code.bytes.length ? list.length : indices.get(at)
    if (found === undefined) throw new Error(`a jump into the middle of an instruction in ${file.name}`)
    return found
  }
  for (const instruction of list) {
    if (instruction.target >= 0) instruction.target = index(instruction.target)
    if (instruction.cases) instruction.cases = new Map([...instruction.cases].map(([value, at]) => [value, index(at)]))
  }
  const handlers = code.handlers.map(({ from, to, at, type }) => ({ from: index(from), to: index(to), at: index(at), type }))
  return { list, handlers }
}

function read(file: ClassFile, reader: Reader): Instruction {
  const at = reader.at
  let opcode = reader.u1()
  const isWide = opcode === WIDE
  if (isWide) opcode = reader.u1()
  const full = NAMES[opcode]
  if (!full) throw new Error(`${file.name} has the unknown instruction ${opcode}`)
  const [, short, digit] = /^([ailfd](?:load|store))_(\d)$/.exec(full) ?? []
  const made: Instruction = { name: short ?? full, number: Number(digit ?? 0), step: 0, target: -1 }
  if (short) return made
  switch (full) {
    case "bipush": made.number = signed(reader.u1(), 8); break
    case "sipush": made.number = signed(reader.u2(), 16); break
    case "ldc": made.constant = file.constant(reader.u1()); break
    case "newarray": made.number = reader.u1(); break
    case "iinc":
      made.number = isWide ? reader.u2() : reader.u1()
      made.step = isWide ? signed(reader.u2(), 16) : signed(reader.u1(), 8)
      break
    case "goto_w":
      made.name = "goto"
      made.target = at + signed(reader.u4(), 32)
      break
    case "invokeinterface": case "invokedynamic":
      made.constant = file.constant(reader.u2())
      reader.skip(2)
      break
    case "multianewarray":
      made.constant = file.constant(reader.u2())
      made.number = reader.u1()
      break
    case "tableswitch": case "lookupswitch":
      made.name = "switch"
      reader.skip((4 - (reader.at % 4)) % 4)
      made.target = at + signed(reader.u4(), 32)
      made.cases = full === "tableswitch" ? table(reader, at) : lookup(reader, at)
      break
    default:
      if (/^([ailfd](load|store)|ret)$/.test(full)) made.number = isWide ? reader.u2() : reader.u1()
      else if (/^(if|goto|jsr)/.test(full)) made.target = at + signed(reader.u2(), 16)
      else if (/^(ldc|get|put|invoke|new$|anewarray|checkcast|instanceof)/.test(full)) made.constant = file.constant(reader.u2())
  }
  return made
}

function table(reader: Reader, at: number): Map<number, number> {
  const [low, high] = [signed(reader.u4(), 32), signed(reader.u4(), 32)]
  if (high < low || high - low > reader.bytes.length) throw new Error("a broken table of jumps")
  return new Map(Array.from({ length: high - low + 1 }, (_, index) => [low + index, at + signed(reader.u4(), 32)]))
}

function lookup(reader: Reader, at: number): Map<number, number> {
  const amount = reader.u4()
  if (amount > reader.bytes.length) throw new Error("a broken table of jumps")
  return new Map(Array.from({ length: amount }, () => [signed(reader.u4(), 32), at + signed(reader.u4(), 32)]))
}

const signed = (value: number, bits: number) => (value << (32 - bits)) >> (32 - bits)
