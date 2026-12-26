import type { Machine } from "../machine/machine.ts"
import { JavaObject, type Value } from "../machine/values.ts"
import { listOf } from "./collections.ts"
import { Keyed } from "./keyed.ts"
import type { StandIns } from "./stand-in.ts"

const REGISTRY = "net/minecraft/core/MappedRegistry"
export const KEY = "Lnet/minecraft/resources/ResourceKey;"
const REFERENCE = "net/minecraft/core/Holder$Reference"

interface Entry {
  key: JavaObject
  value: Value
  holder: JavaObject
}

/** A list of things with names, such as all kinds of entities. The game fills it with everything it has at the start. */
export function registryOf(machine: Machine, key: () => JavaObject): JavaObject {
  const registry = new JavaObject(machine.class(REGISTRY))
  registry.ownKey = key
  registry.names = new Keyed(machine)
  registry.things = new Map<Value, Entry>()
  return registry
}

export function entriesOf(registry: JavaObject): Entry[] {
  return [...registry.things.values()]
}

/** In the game these lists take care of themselves and of the ids in packets. Here they only remember what they are given. */
export function registries(machine: Machine): StandIns {
  const identifier = (key: JavaObject) => machine.isInstance(key, "net/minecraft/resources/ResourceKey") ? machine.call(key, "identifier") : key
  const find = (self: Value, key: JavaObject): Entry | undefined => self.names.get(identifier(key))?.value
  const maybe = (value: Value) => machine.callStatic("java/util/Optional", "ofNullable", "", value)
  /** Tags come from data packs, so nothing has any here. */
  const holderOf = (self: Value, key: Value) => {
    const holder = machine.callStatic(REFERENCE, "createStandAlone", `(Lnet/minecraft/core/HolderOwner;Lnet/minecraft/resources/ResourceKey;)L${REFERENCE};`, self, key)
    machine.call(holder, "bindTags", listOf(machine, []))
    return holder
  }
  return {
    [REGISTRY]: {
      interfaces: ["net/minecraft/core/WritableRegistry"],
      methods: {
        key: (self) => self.ownKey(),
        register: (self, key, value) => {
          const holder = holderOf(self, key)
          machine.call(holder, "bindValue", value)
          const entry: Entry = { key, value, holder }
          self.names.set(identifier(key), entry)
          self.things.set(value, entry)
          return holder
        },
        getKey: (self, value) => self.things.has(value) ? identifier(self.things.get(value).key) : null,
        getResourceKey: (self, value) => maybe(self.things.get(value)?.key ?? null),
        getValue: (self, key) => find(self, key)?.value ?? null,
        get: (self, key) => maybe(find(self, key)?.holder ?? null),
        containsKey: (self, key) => Boolean(find(self, key)),
        wrapAsHolder: (self, value) => self.things.get(value)?.holder ?? machine.callStatic("net/minecraft/core/Holder", "direct", "(Ljava/lang/Object;)Lnet/minecraft/core/Holder;", value),
        createIntrusiveHolder: (self) => holderOf(self, null),
        holders: (self) => listOf(machine, entriesOf(self).map(({ holder }) => holder)),
        iterator: (self) => machine.call(listOf(machine, [...self.things.keys()]), "iterator"),
      },
    },
    // Which blocks there are matters to nobody here, and preparing all of them would take longer than all the rest.
    "net/minecraft/world/level/block/Blocks": { anyValue: () => machine.empty("net/minecraft/world/level/block/Block") },
    "net/minecraft/core/registries/BuiltInRegistries": {
      anyValue: (name) => registryOf(machine, () => machine.staticField("net/minecraft/core/registries/Registries", name, KEY).value),
    },
  }
}
