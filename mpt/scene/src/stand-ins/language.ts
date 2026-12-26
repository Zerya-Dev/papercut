import type { Machine } from "../machine/machine.ts"
import { JavaObject, type Value } from "../machine/values.ts"
import type { StandIn, StandIns } from "./stand-in.ts"

const f = Math.fround
const hashes = new WeakMap<object, number>()
let hashed = 0

export function language(machine: Machine): StandIns {
  const atomic = (type: string, apply: string): StandIn => {
    const change = (self: Value, value: Value, isBefore = false) => {
      const before = self.value
      self.value = value
      return isBefore ? before : value
    }
    const one = type === "J" ? 1n : 1
    return {
      methods: {
        "<init>": (self, value = type === "J" ? 0n : 0) => { self.value = value },
        get: (self) => self.value,
        set: (self, value) => { self.value = value },
        incrementAndGet: (self) => change(self, self.value + one),
        getAndIncrement: (self) => change(self, self.value + one, true),
        updateAndGet: (self, run) => change(self, machine.call(run, apply, self.value)),
        compareAndSet: (self, from, to) => self.value === from && change(self, to) === to,
      },
    }
  }
  return {
    "java/lang/Object": {
      methods: {
        "<init>": () => undefined,
        equals: (self, other) => self === other,
        hashCode: identityHash,
        toString: (self: Value) => `${self.cls.name}@${identityHash(self)}`,
        getClass: (self) => machine.classObject(machine.classOf(self).name),
      },
    },
    "[": { methods: { clone: (self) => self.slice() } },
    "java/lang/Record": {},
    "java/lang/Class": {
      methods: {
        getName: (self) => self.named.replaceAll("/", "."),
        getSimpleName: (self) => self.named.split(/[/$]/).at(-1),
        getSuperclass: (self) => {
          const parent = machine.class(self.named).parent
          return parent ? machine.classObject(parent.name) : null
        },
        desiredAssertionStatus: () => false,
        isInstance: (self, value) => machine.isInstance(value, self.named),
        getEnumConstants: (self) => constantsOf(machine, self.named),
        toString: (self: Value) => `class ${self.named.replaceAll("/", ".")}`,
      },
    },
    "java/lang/Enum": {
      interfaces: ["java/lang/Comparable"],
      methods: {
        "<init>": (self, name, ordinal) => { [self.enumName, self.enumOrdinal] = [name, ordinal] },
        name: (self) => self.enumName,
        ordinal: (self) => self.enumOrdinal,
        toString: (self: Value) => self.enumName,
        compareTo: (self, other) => self.enumOrdinal - other.enumOrdinal,
        getDeclaringClass: (self) => machine.classObject(enumOf(self)),
      },
      statics: {
        valueOf: (type: Value, name: string) => {
          const found = constantsOf(machine, type.named).find((each) => each.enumName === name)
          if (!found) throw machine.thrown("java/lang/IllegalArgumentException", `no ${name} in ${type.named}`)
          return found
        },
      },
    },
    "java/lang/System": {
      statics: {
        getProperty: (_name, other = null) => other, getenv: () => null,
        // The machine has no clock, so that the same input always gives the same picture.
        nanoTime: () => 0n, currentTimeMillis: () => 0n,
        identityHashCode: identityHash,
        arraycopy: (from, at, to, target, length) => { for (const [index, item] of [...from.slice(at, at + length)].entries()) to[target + index] = item },
      },
    },
    "java/lang/Runtime": { methods: { availableProcessors: () => 1 }, statics: { getRuntime: () => machine.create("java/lang/Runtime") } },
    "java/util/concurrent/atomic/AtomicLong": atomic("J", "applyAsLong"),
    "java/util/concurrent/atomic/AtomicInteger": atomic("I", "applyAsInt"),
    "java/time/Duration": {
      methods: { toNanos: ({ value }) => value * 1_000_000n, toMillis: ({ value }) => value },
      statics: Object.fromEntries([["ofMillis", 1n], ["ofSeconds", 1000n], ["ofMinutes", 60_000n]].map(([name, unit]) => [name, (amount: bigint) => {
        const duration = machine.create("java/time/Duration")
        duration.value = amount * (unit as bigint)
        return duration
      }])),
    },
    "org/slf4j/Logger": { isHollow: true, methods: { isDebugEnabled: () => false, isTraceEnabled: () => false } },
    "java/lang/Comparable": {},
    "java/lang/CharSequence": {},
    ...texts(machine),
    ...numbers(machine),
    ...throwables(),
  }
}

export function constantsOf(machine: Machine, name: string): JavaObject[] {
  return machine.callStatic(name, "values", `()[L${name};`)
}

/** A constant with methods of its own has a class of its own below that of the enum. */
export function enumOf(constant: JavaObject): string {
  const { cls } = constant
  return cls.parent!.name === "java/lang/Enum" ? cls.name : cls.parent!.name
}

function identityHash(object: object): number {
  let hash = hashes.get(object)
  if (hash === undefined) {
    hash = ++hashed
    hashes.set(object, hash)
  }
  return hash
}

function texts(machine: Machine): StandIns {
  const format = (pattern: string, values: Value[]) => {
    let next = 0
    return pattern.replace(/%[sd]/g, () => machine.text(values[next++]))
  }
  const append = (type?: string) => (self: Value, value: Value) => {
    self.value += machine.text(value, type)
    return self
  }
  return {
    "java/lang/String": {
      interfaces: ["java/lang/CharSequence", "java/lang/Comparable"],
      methods: {
        equals: (self, other) => self === other,
        hashCode: (self: string) => [...self].reduce((hash, letter) => (Math.imul(hash, 31) + letter.charCodeAt(0)) | 0, 0),
        toString: (self: Value) => self,
        length: (self) => self.length,
        isEmpty: (self) => self === "",
        charAt: (self, index) => self.charCodeAt(index),
        concat: (self, other) => self + other,
        startsWith: (self, start) => self.startsWith(start),
        endsWith: (self, end) => self.endsWith(end),
        "contains": (self, part) => self.includes(machine.text(part)),
        "indexOf(I)I": (self, letter) => self.indexOf(String.fromCharCode(letter)),
        "indexOf(Ljava/lang/String;)I": (self, part) => self.indexOf(part),
        substring: (self, from, to) => self.substring(from, to),
        "replace(CC)Ljava/lang/String;": (self, from, to) => self.replaceAll(String.fromCharCode(from), String.fromCharCode(to)),
        toLowerCase: (self) => self.toLowerCase(),
        toUpperCase: (self) => self.toUpperCase(),
        compareTo: (self, other) => self < other ? -1 : self > other ? 1 : 0,
      },
      statics: {
        ...Object.fromEntries("ZCIJFD".split("").map((type) => [`valueOf(${type})Ljava/lang/String;`, (value: Value) => machine.text(value, type)])),
        "valueOf(Ljava/lang/Object;)Ljava/lang/String;": (value) => machine.text(value),
        "format(Ljava/lang/String;[Ljava/lang/Object;)Ljava/lang/String;": format,
        "format(Ljava/util/Locale;Ljava/lang/String;[Ljava/lang/Object;)Ljava/lang/String;": (_locale, pattern, values) => format(pattern, values),
      },
    },
    "java/lang/StringBuilder": {
      interfaces: ["java/lang/CharSequence"],
      methods: {
        "<init>": (self) => { self.value = "" },
        "<init>(Ljava/lang/String;)V": (self, value) => { self.value = value },
        ...Object.fromEntries("CZFDIJ".split("").map((type) => [`append(${type})Ljava/lang/StringBuilder;`, append(type)])),
        append: append(),
        length: (self) => self.value.length,
        charAt: (self, index) => self.value.charCodeAt(index),
        toString: (self: Value) => self.value,
      },
    },
  }
}

function numbers(machine: Machine): StandIns {
  const value = (self: Value) => self.value
  const box = (name: string, type: string, statics: Record<string, (...values: Value[]) => Value> = {}): StandIns => ({
    [`java/lang/${name}`]: {
      parent: "java/lang/Number",
      interfaces: ["java/lang/Comparable"],
      methods: {
        hashCode: ({ value }) => type === "F" ? bitsOf(value) : Number(BigInt.asIntN(32, BigInt(Math.trunc(Number(value))))),
        equals: (self, other) => other instanceof JavaObject && other.cls === self.cls && other.value === self.value,
        toString: (self: Value) => machine.text(self.value, type),
        compareTo: (self, other) => self.value < other.value ? -1 : self.value > other.value ? 1 : 0,
      },
      statics: { [`valueOf(${type})Ljava/lang/${name};`]: (value) => machine.box(value, type), ...statics },
    },
  })
  const compare = (a: Value, b: Value) => a < b ? -1 : a > b ? 1 : 0
  return {
    "java/lang/Number": {
      methods: {
        intValue: ({ value }) => Number(value) | 0, floatValue: ({ value }) => f(Number(value)), doubleValue: ({ value }) => Number(value),
        longValue: ({ value }) => typeof value === "bigint" ? value : BigInt(Math.trunc(value)), booleanValue: value, charValue: value,
      },
    },
    ...box("Integer", "I", { compare, parseInt: Number }),
    ...box("Float", "F", {
      floatToIntBits: bitsOf, floatToRawIntBits: bitsOf, isNaN: Number.isNaN, compare,
      isFinite: Number.isFinite, isInfinite: (value) => Math.abs(value) === Infinity,
      intBitsToFloat: (bits) => {
        INTS[0] = bits
        return FLOATS[0]
      },
    }),
    ...box("Double", "D", {
      compare, isNaN: Number.isNaN,
      doubleToLongBits: longBitsOf, doubleToRawLongBits: longBitsOf,
      longBitsToDouble: (bits) => {
        LONGS[0] = bits
        return DOUBLES[0]
      },
    }),
    ...box("Long", "J", { compare }),
    ...box("Boolean", "Z"), ...box("Character", "C", { isISOControl: (letter) => letter < 0x20 || (letter > 0x7e && letter < 0xa0) }), ...box("Byte", "B"), ...box("Short", "S"),
    "java/lang/Math": {
      statics: {
        ...Object.fromEntries((["sin", "cos", "tan", "asin", "acos", "atan", "atan2", "sqrt", "floor", "ceil", "pow", "exp", "log"] as const)
          .map((name) => [name, Math[name]])),
        min: least, max: most, signum: Math.sign,
        "abs(I)I": (value) => Math.abs(value) | 0,
        abs: (value) => value < 0 ? -value : value === 0 ? (typeof value === "bigint" ? 0n : 0) : value,
        "clamp(JII)I": (value, low, high) => Math.max(low, Math.min(high, Number(value))),
        clamp: (value, low, high) => least(high, most(value, low)),
        "round(F)I": (value) => Math.max(-(2 ** 31), Math.min(2 ** 31 - 1, Math.floor(value + 0.5))) | 0,
        toRadians: (value) => value * (Math.PI / 180), toDegrees: (value) => value * (180 / Math.PI),
        fma: (a, b, c) => f(a * b + c),
        floorMod: (a, b) => typeof a === "bigint" ? ((a % BigInt(b)) + BigInt(b)) % BigInt(b) : ((a % b) + b) % b,
        floorDiv: (a, b) => Math.floor(a / b),
      },
    },
  }
}

const FLOATS = new Float32Array(1)
const INTS = new Int32Array(FLOATS.buffer)
const DOUBLES = new Float64Array(1)
const LONGS = new BigInt64Array(DOUBLES.buffer)

function longBitsOf(value: number): bigint {
  DOUBLES[0] = value
  return LONGS[0]!
}

function bitsOf(value: number): number {
  FLOATS[0] = value
  return INTS[0]!
}

function least(a: Value, b: Value): Value {
  return typeof a === "bigint" ? (a < b ? a : b) : Math.min(a, b)
}

function most(a: Value, b: Value): Value {
  return typeof a === "bigint" ? (a > b ? a : b) : Math.max(a, b)
}

function throwables(): StandIns {
  const RUNTIME = "java/lang/RuntimeException"
  const parents: Record<string, string> = {
    "java/lang/Exception": "java/lang/Throwable",
    "java/lang/Error": "java/lang/Throwable",
    [RUNTIME]: "java/lang/Exception",
    "java/lang/IllegalArgumentException": RUNTIME,
    "java/lang/IllegalStateException": RUNTIME,
    "java/lang/NullPointerException": RUNTIME,
    "java/lang/UnsupportedOperationException": RUNTIME,
    "java/lang/IndexOutOfBoundsException": RUNTIME,
    "java/lang/ArrayIndexOutOfBoundsException": "java/lang/IndexOutOfBoundsException",
    "java/lang/NegativeArraySizeException": RUNTIME,
    "java/lang/MatchException": RUNTIME,
    "java/util/NoSuchElementException": RUNTIME,
    "java/lang/NoSuchFieldError": "java/lang/Error",
  }
  return {
    "java/lang/Throwable": {
      methods: {
        "<init>": (self, message) => { self.message = message ?? null },
        getMessage: (self) => self.message,
        toString: (self: Value) => `${self.cls.name}: ${self.message}`,
      },
    },
    ...Object.fromEntries(Object.entries(parents).map(([name, parent]) => [name, { parent }])),
  }
}
