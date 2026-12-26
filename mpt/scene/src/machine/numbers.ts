import type { Expression, Value } from "./values.ts"

type Two = (a: Expression, b: Expression) => Expression
type One = (a: Expression) => Expression

const f = Math.fround

/** What two numbers on the stack become. A float is rounded after each step, as Java does it. */
export const BINARY: Record<string, Two> = {
  iadd: (a, b) => (l) => (a(l) + b(l)) | 0,
  isub: (a, b) => (l) => (a(l) - b(l)) | 0,
  imul: (a, b) => (l) => Math.imul(a(l), b(l)),
  idiv: (a, b) => (l) => (a(l) / divisor(b(l))) | 0,
  irem: (a, b) => (l) => (a(l) % divisor(b(l))) | 0,
  iand: (a, b) => (l) => a(l) & b(l),
  ior: (a, b) => (l) => a(l) | b(l),
  ixor: (a, b) => (l) => a(l) ^ b(l),
  ishl: (a, b) => (l) => a(l) << b(l),
  ishr: (a, b) => (l) => a(l) >> b(l),
  iushr: (a, b) => (l) => (a(l) >>> b(l)) | 0,
  ladd: (a, b) => (l) => long(a(l) + b(l)),
  lsub: (a, b) => (l) => long(a(l) - b(l)),
  lmul: (a, b) => (l) => long(a(l) * b(l)),
  ldiv: (a, b) => (l) => long(a(l) / b(l)),
  lrem: (a, b) => (l) => long(a(l) % b(l)),
  land: (a, b) => (l) => a(l) & b(l),
  lor: (a, b) => (l) => a(l) | b(l),
  lxor: (a, b) => (l) => a(l) ^ b(l),
  lshl: (a, b) => (l) => long(a(l) << places(b(l))),
  lshr: (a, b) => (l) => long(a(l) >> places(b(l))),
  lushr: (a, b) => (l) => long(BigInt.asUintN(64, a(l)) >> places(b(l))),
  fadd: (a, b) => (l) => f(a(l) + b(l)),
  fsub: (a, b) => (l) => f(a(l) - b(l)),
  fmul: (a, b) => (l) => f(a(l) * b(l)),
  fdiv: (a, b) => (l) => f(a(l) / b(l)),
  frem: (a, b) => (l) => f(a(l) % b(l)),
  dadd: (a, b) => (l) => a(l) + b(l),
  dsub: (a, b) => (l) => a(l) - b(l),
  dmul: (a, b) => (l) => a(l) * b(l),
  ddiv: (a, b) => (l) => a(l) / b(l),
  drem: (a, b) => (l) => a(l) % b(l),
}

const same: One = (a) => a
const toFloat: One = (a) => (l) => f(Number(a(l)))
const negated: One = (a) => (l) => -a(l)

export const UNARY: Record<string, One> = {
  ineg: (a) => (l) => -a(l) | 0, lneg: (a) => (l) => long(-a(l)), fneg: negated, dneg: negated,
  i2l: (a) => (l) => BigInt(a(l)), i2f: toFloat, i2d: same,
  i2b: (a) => (l) => (a(l) << 24) >> 24, i2c: (a) => (l) => a(l) & 0xffff, i2s: (a) => (l) => (a(l) << 16) >> 16,
  l2i: (a) => (l) => Number(BigInt.asIntN(32, a(l))), l2f: toFloat, l2d: (a) => (l) => Number(a(l)),
  f2i: (a) => (l) => toInt(a(l)), f2l: (a) => (l) => toLong(a(l)), f2d: same,
  d2i: (a) => (l) => toInt(a(l)), d2l: (a) => (l) => toLong(a(l)), d2f: toFloat,
}

/** The last letter says what a comparison with something that is not a number gives. */
const less: Two = (a, b) => (l) => {
  const [first, second] = [a(l), b(l)]
  return first > second ? 1 : first === second ? 0 : -1
}
const greater: Two = (a, b) => (l) => {
  const [first, second] = [a(l), b(l)]
  return first < second ? -1 : first === second ? 0 : 1
}
export const COMPARE: Record<string, Two> = { lcmp: less, fcmpl: less, dcmpl: less, fcmpg: greater, dcmpg: greater }

type Condition = (a: Expression, b: Expression, yes: number, no: number) => Expression

export const CONDITION: Record<string, Condition> = {
  eq: (a, b, yes, no) => (l) => a(l) === b(l) ? yes : no,
  ne: (a, b, yes, no) => (l) => a(l) !== b(l) ? yes : no,
  lt: (a, b, yes, no) => (l) => a(l) < b(l) ? yes : no,
  ge: (a, b, yes, no) => (l) => a(l) >= b(l) ? yes : no,
  gt: (a, b, yes, no) => (l) => a(l) > b(l) ? yes : no,
  le: (a, b, yes, no) => (l) => a(l) <= b(l) ? yes : no,
}

/** By the number that `newarray` uses for a type, and that number by the letter of the type. */
export const ARRAYS: Record<number, new (length: number) => ArrayBufferView & { length: number }> = {
  4: Uint8Array, 5: Uint16Array, 6: Float32Array, 7: Float64Array, 8: Int8Array, 9: Int16Array, 10: Int32Array, 11: BigInt64Array,
}
export const ELEMENTS: Record<string, number> = { Z: 4, C: 5, F: 6, D: 7, B: 8, S: 9, I: 10, J: 11 }

function divisor(value: number): number {
  if (value === 0) throw new Error("the class files divide by zero")
  return value
}

const places = (value: number) => BigInt(value & 63)

function long(value: Value): bigint {
  return BigInt.asIntN(64, value)
}

function toInt(value: number): number {
  if (Number.isNaN(value)) return 0
  return Math.max(-(2 ** 31), Math.min(2 ** 31 - 1, Math.trunc(value))) | 0
}

function toLong(value: number): bigint {
  if (Number.isNaN(value)) return 0n
  if (value >= 2 ** 63) return 2n ** 63n - 1n
  return value <= -(2 ** 63) ? -(2n ** 63n) : BigInt(Math.trunc(value))
}
