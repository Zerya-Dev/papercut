import type { Machine } from "../machine/machine.ts"
import { JavaObject, type Value } from "../machine/values.ts"
import type { StandIns } from "./stand-in.ts"

const PLAIN = ["BiConsumer", "BiFunction", "BooleanSupplier", "Consumer", "IntFunction", "Supplier", "ToIntFunction", "ToDoubleFunction"]

export function functions(machine: Machine): StandIns {
  let made = 0
  /** A function of Java that this code writes. */
  const functionOf = (type: string, method: string, run: (...values: Value[]) => Value) =>
    new JavaObject(machine.define(`${type}$${made++}`, { interfaces: [type], methods: { [method]: (_self, ...values) => run(...values) } }))

  const apply = (self: Value, value: Value) => machine.call(self, "apply", value)
  const test = (self: Value, value: Value) => machine.call(self, "test", value)
  const FUNCTION = "java/util/function/Function"
  const PREDICATE = "java/util/function/Predicate"
  const OPERATOR = "java/util/function/UnaryOperator"
  return {
    ...Object.fromEntries(PLAIN.map((name) => [`java/util/function/${name}`, {}])),
    [FUNCTION]: {
      methods: {
        andThen: (self, next) => functionOf(FUNCTION, "apply", (value) => apply(next, apply(self, value))),
        compose: (self, first) => functionOf(FUNCTION, "apply", (value) => apply(self, apply(first, value))),
      },
      statics: { identity: () => functionOf(FUNCTION, "apply", (value) => value) },
    },
    [OPERATOR]: { interfaces: [FUNCTION], statics: { identity: () => functionOf(OPERATOR, "apply", (value) => value) } },
    "java/util/Comparator": {
      statics: Object.fromEntries([["comparing", "apply"], ["comparingInt", "applyAsInt"], ["comparingDouble", "applyAsDouble"]]
        .map(([name, method]) => [name!, (key: Value) => functionOf("java/util/Comparator", "compare", (a, b) => {
          const [first, second] = [machine.call(key, method!, a), machine.call(key, method!, b)]
          return first instanceof JavaObject || typeof first === "string" ? machine.call(first, "compareTo", second) : first - second
        })])),
    },
    "java/util/function/BinaryOperator": { interfaces: ["java/util/function/BiFunction"] },
    [PREDICATE]: {
      methods: {
        and: (self, other) => functionOf(PREDICATE, "test", (value) => test(self, value) && test(other, value)),
        or: (self, other) => functionOf(PREDICATE, "test", (value) => test(self, value) || test(other, value)),
        negate: (self) => functionOf(PREDICATE, "test", (value) => !test(self, value)),
      },
    },
  }
}
