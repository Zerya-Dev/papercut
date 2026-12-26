import type { Machine } from "../machine/machine.ts"
import { JavaObject, type Value } from "../machine/values.ts"

/**
 * What maps and sets of Java keep. Two keys are the same when `equals` says so. They stay in the order in which they came,
 * other than in Java, where a HashMap has an order that nobody may rely on.
 */
export class Keyed {
  private readonly entries = new Map<Value, { key: Value; value: Value }>()
  private readonly alike = new Map<number, Value[]>()
  private readonly machine: Machine

  constructor(machine: Machine) {
    this.machine = machine
  }

  get size(): number {
    return this.entries.size
  }

  get(key: Value): { key: Value; value: Value } | undefined {
    return this.entries.get(this.identity(key))
  }

  set(key: Value, value: Value): Value {
    const identity = this.identity(key)
    const entry = this.entries.get(identity)
    const before = entry?.value ?? null
    if (entry) entry.value = value
    else {
      this.machine.take(1)
      this.entries.set(identity, { key, value })
    }
    return before
  }

  delete(key: Value): boolean {
    return this.entries.delete(this.identity(key))
  }

  clear() {
    this.entries.clear()
    this.alike.clear()
  }

  all(): { key: Value; value: Value }[] {
    return [...this.entries.values()]
  }

  /** Strings and objects without an `equals` of their own are keys of a Map as they are. */
  private identity(key: Value): Value {
    if (!(key instanceof JavaObject)) return key
    if (this.machine.virtual(key.cls, "equals", "(Ljava/lang/Object;)Z") === this.machine.virtual(this.machine.class("java/lang/Object"), "equals", "(Ljava/lang/Object;)Z")) return key
    const hash = this.machine.hash(key)
    const others = this.alike.get(hash) ?? []
    const found = others.find((other) => this.machine.equal(key, other))
    if (found) return found
    others.push(key)
    this.alike.set(hash, others)
    return key
  }
}
