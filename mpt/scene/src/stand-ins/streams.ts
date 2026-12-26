import type { Machine } from "../machine/machine.ts"
import { JavaObject, type Value } from "../machine/values.ts"
import { itemsOf, listOf, mapOf, setOf } from "./collections.ts"
import type { StandIns } from "./stand-in.ts"

const STREAM = "java/util/stream/Stream"
const COLLECTOR = "java/util/stream/Collector"
const OPTIONAL = "java/util/Optional"

export function streams(machine: Machine): StandIns {
  const stream = (items: Value[]) => {
    const made = new JavaObject(machine.class(STREAM))
    made.items = items
    return made
  }
  const collector = (gather: (items: Value[]) => Value) => {
    const made = new JavaObject(machine.class(COLLECTOR))
    made.gather = gather
    return made
  }
  const optional = (value: Value) => {
    const made = new JavaObject(machine.class(OPTIONAL))
    made.value = value
    return made
  }
  const apply = (run: Value, value: Value) => machine.call(run, "apply", value)
  const test = (run: Value, value: Value) => Boolean(machine.call(run, "test", value))
  return {
    [STREAM]: {
      methods: {
        map: (self, run) => stream(self.items.map((item: Value) => apply(run, item))),
        filter: (self, run) => stream(self.items.filter((item: Value) => test(run, item))),
        flatMap: (self, run) => stream(self.items.flatMap((item: Value) => apply(run, item).items)),
        sorted: (self, order) => stream(self.items.toSorted((a: Value, b: Value) => order ? machine.call(order, "compare", a, b) : machine.call(a, "compareTo", b))),
        forEach: (self, run) => { for (const item of self.items) machine.call(run, "accept", item) },
        toList: (self) => listOf(machine, self.items),
        toArray: (self) => [...self.items],
        collect: (self, { gather }) => gather(self.items),
        findFirst: (self) => optional(self.items[0] ?? null),
        anyMatch: (self, run) => self.items.some((item: Value) => test(run, item)),
        allMatch: (self, run) => self.items.every((item: Value) => test(run, item)),
      },
      statics: { of: (...items) => stream(items.length === 1 && Array.isArray(items[0]) ? items[0] : items) },
    },
    [COLLECTOR]: {},
    "java/util/stream/Collectors": {
      statics: {
        toList: () => collector((items) => listOf(machine, items)),
        toSet: () => collector((items) => setOf(machine, items)),
        joining: (between = "", start = "", end = "") => collector((items) => start + items.map((item) => machine.text(item)).join(between) + end),
        toMap: (key, value, merge, make) => collector((items) => {
          const map = make ? machine.call(make, "get") : mapOf(machine, [])
          for (const item of items) {
            const [name, made] = [apply(key, item), apply(value, item)]
            const before = machine.call(map, "get", name)
            if (before !== null && !merge) throw machine.thrown("java/lang/IllegalStateException", `${machine.text(name)} is there twice`)
            machine.call(map, "put", name, before === null ? made : machine.call(merge, "apply", before, made))
          }
          return map
        }),
      },
    },
    [OPTIONAL]: {
      methods: {
        map: (self, run) => optional(self.value === null ? null : apply(run, self.value)),
        flatMap: (self, run) => self.value === null ? self : apply(run, self.value),
        filter: (self, run) => optional(self.value === null || !test(run, self.value) ? null : self.value),
        orElse: (self, other) => self.value ?? other,
        orElseGet: (self, make) => self.value ?? machine.call(make, "get"),
        orElseThrow: (self) => self.value,
        get: (self) => self.value,
        isPresent: (self) => self.value !== null,
        isEmpty: (self) => self.value === null,
        ifPresent: (self, run) => { if (self.value !== null) machine.call(run, "accept", self.value) },
      },
      statics: { of: optional, ofNullable: optional, empty: () => optional(null) },
    },
    "java/util/stream/StreamSupport": { statics: { stream: (items) => stream(itemsOf(machine, items)) } },
  }
}
