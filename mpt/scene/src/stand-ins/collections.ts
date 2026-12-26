import type { Machine } from "../machine/machine.ts"
import { JavaObject, type Value } from "../machine/values.ts"
import { Keyed } from "./keyed.ts"
import { constantsOf, enumOf } from "./language.ts"
import type { StandIn, StandIns } from "./stand-in.ts"

const OBJECT_FUNCTION = "it/unimi/dsi/fastutil/objects/Object2ObjectFunction"
const COLLECTION = "java/util/Collection"
const LIST = "java/util/List"
const SET = "java/util/Set"
const MAP = "java/util/Map"
const ITERATOR = "java/util/Iterator"

export function listOf(machine: Machine, items: Value[]): JavaObject {
  const list = new JavaObject(machine.class("java/util/ArrayList"))
  list.items = items
  return list
}

export function setOf(machine: Machine, items: Value[]): JavaObject {
  const set = new JavaObject(machine.class("java/util/LinkedHashSet"))
  set.keyed = new Keyed(machine)
  for (const item of items) set.keyed.set(item, item)
  return set
}

export function mapOf(machine: Machine, entries: [Value, Value][], type = "java/util/LinkedHashMap"): JavaObject {
  const map = new JavaObject(machine.class(type))
  map.keyed = new Keyed(machine)
  for (const [key, value] of entries) map.keyed.set(key, value)
  return map
}

/** Everything in a collection or an array of Java. */
export function itemsOf(machine: Machine, collection: Value): Value[] {
  if (Array.isArray(collection)) return collection
  if (collection.items) return collection.items
  if (collection.keyed) return (collection.keyed as Keyed).all().map(({ key }) => key)
  const iterator = machine.call(collection, "iterator")
  const items = []
  while (machine.call(iterator, "hasNext")) items.push(machine.call(iterator, "next"))
  return items
}

const entriesOf = (map: Value) => (map.keyed as Keyed).all()
const pairs = (values: Value[]): [Value, Value][] => Array.from({ length: values.length / 2 }, (_, index) => [values[index * 2], values[index * 2 + 1]])
/** A method with any number of values takes them as one array, those with a few take them one by one. */
const spread = (values: Value[]) => values.length === 1 && Array.isArray(values[0]) ? values[0].slice() : values

export function collections(machine: Machine): StandIns {
  const iterator = (items: Value[]) => {
    const made = new JavaObject(machine.class(ITERATOR))
    made.items = items
    made.next = 0
    return made
  }
  const list = (items: Value[]) => listOf(machine, items)
  const set = (items: Value[]) => setOf(machine, items)
  const map = (entries: [Value, Value][]) => mapOf(machine, entries)
  const missing = (text: string) => machine.thrown("java/util/NoSuchElementException", text)
  const at = (self: Value, index: number) => {
    if (index < 0 || index >= self.items.length) throw machine.thrown("java/lang/IndexOutOfBoundsException", String(index))
    return index
  }
  const alike = (a: Value[], b: Value[]) => a.length === b.length && a.every((item, index) => machine.equal(item, b[index]))

  const empty: StandIn = { parent: "java/util/ArrayList" }
  const emptySet: StandIn = { parent: "java/util/HashSet" }
  const emptyMap: StandIn = { parent: "java/util/HashMap" }
  /** The maps of fastutil keep plain numbers, and what they give for a missing key can be chosen. */
  const plainMap: StandIn = {
    ...emptyMap,
    methods: {
      "<init>": (self) => { [self.keyed, self.otherwise] = [new Keyed(machine), 0] },
      defaultReturnValue: (self, value) => { self.otherwise = value },
      object2IntEntrySet: (self) => set(entriesOf(self).map(entry)),
      getInt: (self, key) => self.keyed.get(key)?.value ?? self.otherwise,
      getFloat: (self, key) => self.keyed.get(key)?.value ?? self.otherwise,
      get: (self, key) => self.keyed.get(key)?.value ?? (self.otherwise || null),
      [`computeIfAbsent(Ljava/lang/Object;L${OBJECT_FUNCTION};)Ljava/lang/Object;`]: (self, key, make) => {
        if (!self.keyed.get(key)) self.keyed.set(key, machine.call(make, "get", key))
        return self.keyed.get(key).value
      },
    },
  }
  const lists = { of: (...items: Value[]) => list(spread(items)), copyOf: (from: Value) => list([...itemsOf(machine, from)]) }
  const sets = { of: (...items: Value[]) => set(spread(items)), copyOf: (from: Value) => set(itemsOf(machine, from)) }
  const maps = {
    of: (...items: Value[]) => map(pairs(items)),
    copyOf: (from: Value) => map(entriesOf(from).map(({ key, value }) => [key, value])),
    entry: (key: Value, value: Value) => entry({ key, value }),
    ofEntries: (entries: Value[]) => map(entries.map((each) => [each.of.key, each.of.value])),
  }
  const constants = (named: string, items: Value[]) => Object.assign(set(items), { named })
  const entry = (of: { key: Value; value: Value }) => {
    const made = new JavaObject(machine.class("java/util/Map$Entry"))
    made.of = of
    return made
  }

  return {
    "java/lang/Iterable": { methods: { forEach: (self, run) => { for (const item of itemsOf(machine, self)) machine.call(run, "accept", item) } } },
    [ITERATOR]: {
      methods: {
        hasNext: (self) => self.next < self.items.length,
        next: (self) => {
          if (self.next >= self.items.length) throw missing("the end")
          return self.items[self.next++]
        },
      },
    },
    [COLLECTION]: {
      interfaces: ["java/lang/Iterable"],
      methods: {
        iterator: (self) => iterator([...itemsOf(machine, self)]),
        addAll: (self, from) => {
          for (const item of [...itemsOf(machine, from)]) machine.call(self, "add", item)
          return true
        },
        containsAll: (self, others) => itemsOf(machine, others).every((item) => machine.call(self, "contains", item)),
        toArray: (self) => [...itemsOf(machine, self)],
        stream: (self) => machine.callStatic("java/util/stream/StreamSupport", "stream", "", self),
        toString: (self: Value) => `[${itemsOf(machine, self).map((item) => machine.text(item)).join(", ")}]`,
      },
    },
    [LIST]: { interfaces: [COLLECTION], statics: lists },
    "java/util/ArrayList": {
      interfaces: [LIST],
      methods: {
        "<init>": (self) => { self.items = [] },
        "<init>(Ljava/util/Collection;)V": (self, from) => { self.items = [...itemsOf(machine, from)] },
        "add(ILjava/lang/Object;)V": (self, index, item) => { self.items.splice(index, 0, item) },
        add: (self, item) => {
          machine.take(1)
          self.items.push(item)
          return true
        },
        get: (self, index) => self.items[at(self, index)],
        set: (self, index, item) => self.items.splice(at(self, index), 1, item)[0],
        size: (self) => self.items.length,
        isEmpty: (self) => self.items.length === 0,
        contains: (self, item) => self.items.some((each: Value) => machine.equal(each, item)),
        indexOf: (self, item) => self.items.findIndex((each: Value) => machine.equal(each, item)),
        clear: (self) => { self.items = [] },
        equals: (self, other) => Array.isArray(other?.items) && alike(self.items, other.items),
        hashCode: (self) => self.items.reduce((hash: number, item: Value) => (Math.imul(hash, 31) + machine.hash(item)) | 0, 1),
        getFirst: (self) => self.items[at(self, 0)],
        getLast: (self) => self.items[at(self, self.items.length - 1)],
      },
    },
    "com/google/common/collect/ImmutableList": { ...empty, statics: { ...lists, toImmutableList: () => machine.callStatic("java/util/stream/Collectors", "toList", ""), builder: () => machine.create("com/google/common/collect/ImmutableList$Builder") } },
    "com/google/common/collect/ImmutableList$Builder": {
      methods: {
        "<init>": (self) => { self.items = [] },
        add: (self, ...items) => {
          self.items.push(...spread(items))
          return self
        },
        build: (self) => list([...self.items]),
      },
    },
    "com/google/common/collect/Lists": {
      statics: {
        newArrayList: (...items) => list(spread(items)),
        transform: (from, change) => list(itemsOf(machine, from).map((item) => machine.call(change, "apply", item))),
      },
    },
    [SET]: { interfaces: [COLLECTION], statics: sets },
    "java/util/HashSet": {
      interfaces: [SET],
      methods: {
        "<init>": (self) => { self.keyed = new Keyed(machine) },
        "<init>(Ljava/util/Collection;)V": (self, from) => { self.keyed = set(itemsOf(machine, from)).keyed },
        add: (self, item) => {
          const isNew = !self.keyed.get(item)
          if (isNew) self.keyed.set(item, item)
          return isNew
        },
        remove: (self, item) => self.keyed.delete(item),
        contains: (self, item) => Boolean(self.keyed.get(item)),
        size: (self) => self.keyed.size,
        isEmpty: (self) => self.keyed.size === 0,
        clear: (self) => self.keyed.clear(),
        equals: (self, other) => other?.keyed?.size === self.keyed.size && itemsOf(machine, self).every((item) => other.keyed.get(item)),
        hashCode: (self) => itemsOf(machine, self).reduce((hash, item) => (hash + machine.hash(item)) | 0, 0),
      },
    },
    "java/util/LinkedHashSet": emptySet,
    "com/google/common/collect/ImmutableSet": {
      ...emptySet,
      statics: {
        ...sets,
        toImmutableSet: () => machine.callStatic("java/util/stream/Collectors", "toSet", ""),
        builder: () => machine.create("com/google/common/collect/ImmutableSet$Builder"),
      },
    },
    "com/google/common/collect/ImmutableSet$Builder": { parent: "com/google/common/collect/ImmutableList$Builder", methods: { build: (self) => set(self.items) } },
    "java/util/EnumSet": {
      ...emptySet,
      statics: {
        allOf: (type) => constants(type.named, constantsOf(machine, type.named)),
        noneOf: (type) => constants(type.named, []),
        of: (...items) => constants(enumOf(items[0]), items.flat()),
        copyOf: sets.copyOf,
        complementOf: ({ named, keyed }) => constants(named, constantsOf(machine, named).filter((each) => !keyed.get(each))),
      },
    },
    [MAP]: { statics: maps },
    "java/util/Map$Entry": {
      methods: { getKey: (self) => self.of.key, getValue: (self) => self.of.value, getIntValue: (self) => self.of.value },
    },
    "java/util/HashMap": {
      interfaces: [MAP],
      methods: {
        "<init>": (self) => { self.keyed = new Keyed(machine) },
        "<init>(Ljava/util/Map;)V": (self, from) => { self.keyed = maps.copyOf(from).keyed },
        get: (self, key) => self.keyed.get(key)?.value ?? null,
        getOrDefault: (self, key, other) => self.keyed.get(key)?.value ?? other,
        put: (self, key, value) => self.keyed.set(key, value),
        putAll: (self, from) => { for (const { key, value } of entriesOf(from)) self.keyed.set(key, value) },
        putIfAbsent: (self, key, value) => {
          const known = self.keyed.get(key)?.value ?? null
          if (known === null) self.keyed.set(key, value)
          return known
        },
        computeIfAbsent: (self, key, make) => {
          const known = self.keyed.get(key)?.value ?? null
          if (known !== null) return known
          const value = machine.call(make, "apply", key)
          if (value !== null) self.keyed.set(key, value)
          return value
        },
        remove: (self, key) => {
          const known = self.keyed.get(key)?.value ?? null
          self.keyed.delete(key)
          return known
        },
        containsKey: (self, key) => Boolean(self.keyed.get(key)),
        size: (self) => self.keyed.size,
        isEmpty: (self) => self.keyed.size === 0,
        clear: (self) => self.keyed.clear(),
        keySet: (self) => set(itemsOf(machine, self)),
        values: (self) => list(entriesOf(self).map(({ value }) => value)),
        entrySet: (self) => set(entriesOf(self).map(entry)),
        forEach: (self, run) => { for (const { key, value } of entriesOf(self)) machine.call(run, "accept", key, value) },
        equals: (self, other) => other?.keyed?.size === self.keyed.size && entriesOf(self).every(({ key, value }) => other.keyed.get(key) && machine.equal(value, other.keyed.get(key).value)),
        hashCode: (self) => entriesOf(self).reduce((hash, { key, value }) => (hash + (machine.hash(key) ^ machine.hash(value))) | 0, 0),
        toString: (self: Value) => `{${entriesOf(self).map(({ key, value }) => `${machine.text(key)}=${machine.text(value)}`).join(", ")}}`,
      },
    },
    "java/util/LinkedHashMap": emptyMap,
    "java/util/TreeMap": emptyMap,
    "java/util/IdentityHashMap": emptyMap,
    "java/util/EnumMap": emptyMap,
    "java/util/concurrent/ConcurrentHashMap": emptyMap,
    "it/unimi/dsi/fastutil/objects/ObjectOpenHashSet": emptySet,
    "it/unimi/dsi/fastutil/objects/ReferenceOpenHashSet": emptySet,
    ...Object.fromEntries(["Object2Object", "Object2Int", "Object2Float", "Reference2Object", "Reference2Int"]
      .flatMap((kind) => ["ArrayMap", "OpenHashMap"].map((name) => [`it/unimi/dsi/fastutil/objects/${kind}${name}`, plainMap]))),
    "it/unimi/dsi/fastutil/ints/Int2ObjectOpenHashMap": plainMap,
    "com/google/common/collect/Maps": { statics: { newHashMap: () => map([]), newLinkedHashMap: () => map([]), newEnumMap: () => map([]) } },
    "com/google/common/collect/ImmutableMap": {
      ...emptyMap,
      statics: { ...maps, builder: () => machine.create("com/google/common/collect/ImmutableMap$Builder") },
    },
    "com/google/common/collect/ImmutableMap$Builder": {
      methods: {
        "<init>": (self) => { self.keyed = new Keyed(machine) },
        put: (self, key, value) => {
          if (self.keyed.get(key)) throw machine.thrown("java/lang/IllegalArgumentException", `${machine.text(key)} is there twice`)
          self.keyed.set(key, value)
          return self
        },
        putAll: (self, from) => {
          for (const { key, value } of entriesOf(from)) self.keyed.set(key, value)
          return self
        },
        ...Object.fromEntries(["build", "buildOrThrow"].map((name) => [name, (self: Value) =>
          mapOf(machine, entriesOf(self).map(({ key, value }) => [key, value]), "com/google/common/collect/ImmutableMap")])),
      },
    },
    "com/google/common/collect/MapMaker": {
      methods: { weakKeys: (self) => self, weakValues: (self) => self, makeMap: () => map([]) },
    },
    "java/util/Collections": {
      statics: {
        emptyList: () => list([]), emptyMap: () => map([]), emptySet: () => set([]),
        unmodifiableList: (from) => from, unmodifiableMap: (from) => from, unmodifiableSet: (from) => from,
      },
    },
    "java/util/Arrays": {
      statics: {
        asList: (items) => list(items),
        stream: (items) => machine.call(list(items), "stream"),
        setAll: (items, make) => { for (let index = 0; index < items.length; index++) items[index] = machine.call(make, "apply", index) },
        fill: (items, value) => { items.fill(value) },
        copyOf: (items, length) => Array.isArray(items) ? Array.from({ length }, (_, index) => items[index] ?? null) : items.slice(0, length),
      },
    },
    "java/util/Objects": {
      statics: {
        requireNonNull: (value) => {
          if (value === null) throw machine.thrown("java/lang/NullPointerException", "something is null")
          return value
        },
        equals: (a, b) => machine.equal(a, b),
        hash: (items) => items.reduce((hash: number, item: Value) => (Math.imul(hash, 31) + machine.hash(item)) | 0, 1),
        hashCode: (value) => machine.hash(value),
        requireNonNullElse: (value, other) => value ?? other,
        requireNonNullElseGet: (value, make) => value ?? machine.call(make, "get"),
        isNull: (value) => value === null, nonNull: (value) => value !== null,
      },
    },
  }
}
