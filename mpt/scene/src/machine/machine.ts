import { ABSTRACT, BRIDGE, ClassFile, type Member, STATIC } from "../jar/class-file.ts"
import type { Jar } from "../jar/zip.ts"
import { classIn, shapeOf, zeroOf } from "../jar/descriptor.ts"
import { standIns } from "../stand-ins/index.ts"
import type { StandIn } from "../stand-ins/stand-in.ts"
import { join } from "./join.ts"
import { type Field, isA, type JavaClass, JavaObject, type Method, Missing, Thrown, type Value } from "./values.ts"

export interface Limits {
  /** Instructions for one call from outside. */
  steps: number
  /** Objects and places in arrays for one call from outside. */
  room: number
  /** Calls inside of calls. */
  depth: number
}

const LIMITS: Limits = { steps: 50_000_000, room: 20_000_000, depth: 400 }
const OBJECT = "java/lang/Object"
const BOXES: Record<string, string> = {
  Z: "java/lang/Boolean", B: "java/lang/Byte", C: "java/lang/Character", S: "java/lang/Short",
  I: "java/lang/Integer", J: "java/lang/Long", F: "java/lang/Float", D: "java/lang/Double",
}

/**
 * Runs methods of class files. They reach only what is in `stand-ins` and other classes of the same jar, so they have
 * no files, no network and no page.
 */
export class Machine {
  readonly limits: Limits
  steps = 0
  room = 0
  depth = 0
  /** What was called without a meaning here, to see what a new version of the game asks for. */
  readonly hollow = new Set<string>()
  /** Classes that could not prepare everything, and why. */
  readonly unfinished = new Map<string, string>()
  /** The classes that were read from the jar. */
  readonly used = new Map<string, number>()
  readonly jar: Jar
  private readonly classes = new Map<string, JavaClass>()
  private readonly anyMethods = new Map<JavaClass, NonNullable<StandIn["anyMethod"]>>()
  private readonly classObjects = new Map<string, JavaObject>()
  private readonly standIns: Record<string, StandIn>

  constructor(jar: Jar, limits: Partial<Limits> = {}) {
    this.jar = jar
    this.limits = { ...LIMITS, ...limits }
    this.standIns = standIns(this)
    this.refill()
  }

  /** Every call from outside has the whole limits for itself. */
  refill() {
    this.steps = this.limits.steps
    this.room = this.limits.room
    this.depth = 0
  }

  take(room: number) {
    this.room -= room
    if (this.room < 0) throw new Error("the class files ask for too much memory")
  }

  class(name: string): JavaClass {
    let found = this.classes.get(name)
    if (!found) {
      found = this.load(name)
      this.classes.set(name, found)
    }
    return found
  }

  ready(name: string): JavaClass {
    const cls = this.class(name)
    if (cls.begin) this.begin(cls)
    return cls
  }

  begin(cls: JavaClass) {
    const begin = cls.begin
    if (!begin) return
    cls.begin = undefined
    if (cls.parent?.begin) this.begin(cls.parent)
    begin()
  }

  create(name: string, descriptor = "()V", ...values: Value[]): JavaObject {
    const object = new JavaObject(this.ready(name))
    this.special(name, "<init>", descriptor).call([object, ...values])
    return object
  }

  /** Calls a method of an object by its name. Among several with that name, the first with as many parameters counts. */
  call(object: Value, name: string, ...values: Value[]): Value {
    const cls = this.classOf(object)
    const method = cls.virtual.get(`${name}/${values.length}`) ?? this.byName(cls, name, values.length)
    return method.call([object, ...values])
  }

  callStatic(owner: string, name: string, descriptor: string, ...values: Value[]): Value {
    return this.static(owner, name, descriptor).call(values)
  }

  /** The method that an object has for a call. */
  virtual(cls: JavaClass, name: string, descriptor: string): Method {
    const key = name + descriptor
    let method = cls.virtual.get(key)
    if (!method) {
      method = find(cls, name, key)
      if (!method || (method.isAbstract && this.anyMethods.has(cls))) method = this.hollowMethod(cls, name, descriptor)
      cls.virtual.set(key, method)
    }
    return method
  }

  special(owner: string, name: string, descriptor: string): Method {
    const cls = this.class(owner)
    return find(cls, name, name + descriptor) ?? this.hollowMethod(cls, name, descriptor)
  }

  static(owner: string, name: string, descriptor: string): Method {
    const cls = this.ready(owner)
    return find(cls, name, name + descriptor, true) ?? this.hollowMethod(cls, name, descriptor, true)
  }

  staticField(owner: string, name: string, descriptor: string, isRead = true): { value: Value } {
    const cls = this.ready(owner)
    const found = this.findStatic(cls, name)
    if (found) return found
    const made = this.standIns[owner]?.anyValue?.(name)
    if (made) {
      const field = { value: made }
      cls.statics.set(name, field)
      return field
    }
    if (!cls.isHollow) throw new Missing(`nothing stands in for the field ${owner}.${name}`)
    const field = { value: isRead ? this.nothing(descriptor, `${owner}.${name}`) : null }
    cls.statics.set(name, field)
    return field
  }

  /** Where the objects of a class have a field. One of the class itself hides one of its parents. */
  placeOf(owner: string, name: string): number {
    return placeIn(this.class(owner), name)
  }

  field(object: JavaObject, name: string): Value {
    return object.fields[placeIn(object.cls, name)]
  }

  setField(object: JavaObject, name: string, value: Value) {
    object.fields[placeIn(object.cls, name)] = value
  }

  classOf(value: Value): JavaClass {
    if (value instanceof JavaObject) return value.cls
    if (typeof value === "string") return this.class("java/lang/String")
    if (value === null) throw this.thrown("java/lang/NullPointerException", "something is null")
    if (Array.isArray(value) || ArrayBuffer.isView(value)) return this.class("[")
    throw new Error(`${typeof value} is not an object of Java`)
  }

  isInstance(value: Value, name: string): boolean {
    if (value === null) return false
    if (name.startsWith("[")) return Array.isArray(value) || ArrayBuffer.isView(value)
    return name === OBJECT || isA(this.classOf(value), name)
  }

  /** What `Thing.class` is. */
  classObject(name: string): JavaObject {
    let object = this.classObjects.get(name)
    if (!object) {
      object = new JavaObject(this.class("java/lang/Class"))
      object.named = name
      this.classObjects.set(name, object)
    }
    return object
  }

  box(value: Value, type: string): JavaObject {
    const object = new JavaObject(this.class(BOXES[type]!))
    object.value = value
    return object
  }

  equal(a: Value, b: Value): boolean {
    if (a === b) return true
    return a instanceof JavaObject && b !== null && Boolean(this.call(a, "equals", b))
  }

  hash(value: Value, type = "Ljava/lang/Object;"): number {
    if (value === null) return 0
    return this.call(typeof value === "number" || typeof value === "bigint" ? this.box(value, type) : value, "hashCode")
  }

  /** As Java writes it into a text. */
  text(value: Value, type = "Ljava/lang/Object;"): string {
    if (value === null) return "null"
    if (type === "Z") return value ? "true" : "false"
    if (type === "C") return String.fromCharCode(value)
    if (type === "F" || type === "D") return Number.isInteger(value) ? `${value}.0` : String(value)
    return typeof value === "object" ? this.call(value, "toString") : String(value)
  }

  thrown(name: string, message: string): Thrown {
    const object = new JavaObject(this.class(name))
    object.message = message
    return new Thrown(object)
  }

  /** An object of a class that is made here, such as a lambda. */
  define(name: string, standIn: StandIn): JavaClass {
    return this.fromStandIn(name, standIn)
  }

  private load(name: string): JavaClass {
    const standIn = this.standIns[name]
    if (standIn) return this.fromStandIn(name, standIn)
    const bytes = name.startsWith("[") ? undefined : this.jar.read(`${name}.class`)
    if (!bytes) return emptyClass(name, this.class(OBJECT), [], [], true)
    this.used.set(name, bytes.length)
    return this.fromFile(new ClassFile(bytes))
  }

  private fromStandIn(name: string, standIn: StandIn): JavaClass {
    const parent = name === OBJECT ? undefined : this.class(standIn.parent ?? OBJECT)
    const own = Object.entries(standIn.fields ?? {}).map(([field, first]) => ({ name: field, type: "", first }))
    const cls = emptyClass(name, parent, (standIn.interfaces ?? []).map((each) => this.class(each)), own, standIn.isHollow)
    const { anyMethod } = standIn
    if (anyMethod) this.anyMethods.set(cls, anyMethod)
    const add = (key: string, run: (...values: Value[]) => Value, isStatic: boolean) => {
      const [method = key] = key.split("(")
      const descriptor = key.slice(method.length)
      cls.methods.set(key, { name: method, descriptor, shape: shapeOf(descriptor || "()V"), isStatic, isAbstract: false, call: (values) => plain(run(...values)) })
    }
    for (const [key, run] of Object.entries(standIn.methods ?? {})) add(key, run, false)
    for (const [key, run] of Object.entries(standIn.statics ?? {})) add(key, run, true)
    if (standIn.values) {
      const values = standIn.values
      cls.begin = () => {
        for (const [field, value] of Object.entries(values())) cls.statics.set(field, { value })
      }
    }
    return cls
  }

  private fromFile(file: ClassFile): JavaClass {
    const parent = this.class(file.parent ?? OBJECT)
    const own = file.fields.filter(({ flags }) => !(flags & STATIC)).map(({ name, descriptor }) => ({ name, type: descriptor, first: zeroOf(descriptor) }))
    const cls = emptyClass(file.name, parent, file.interfaces.map((each) => this.class(each)), own)
    for (const { flags, name, constant, descriptor } of file.fields) {
      if (flags & STATIC) cls.statics.set(name, { value: constant ?? zeroOf(descriptor) })
    }
    for (const member of file.methods) cls.methods.set(member.name + member.descriptor, this.method(file, member))
    const start = cls.methods.get("<clinit>()V")
    if (start) cls.begin = () => this.start(file, cls, start)
    return cls
  }

  /**
   * Many classes also prepare what only a running game needs, such as reading themselves from files. If something is
   * missing for that, the class has what was made until then, and only who asks for the rest gets the error.
   */
  private start(file: ClassFile, { statics }: JavaClass, start: Method) {
    const { depth } = this
    try {
      start.call([])
    } catch (error) {
      if (!(error instanceof Missing)) throw error
      this.depth = depth
      this.unfinished.set(file.name, error.message)
      for (const { flags, name, constant, descriptor } of file.fields) {
        const field = flags & STATIC && constant === undefined && statics.get(name)
        if (field && field.value === zeroOf(descriptor)) field.value = undefined
      }
    }
  }

  private method(file: ClassFile, { name, descriptor, flags, code }: Member): Method {
    const method: Method = {
      name, descriptor, shape: shapeOf(descriptor), isStatic: (flags & STATIC) !== 0, isAbstract: (flags & ABSTRACT) !== 0,
      isBridge: (flags & BRIDGE) !== 0,
      call: (values) => {
        if (!code) throw new Missing(`${file.name}.${name} has no code`)
        method.call = join(this, file, method, code)
        return method.call(values)
      },
    }
    return method
  }

  private byName(cls: JavaClass, name: string, amount: number): Method {
    const seen = [...lineage(cls)]
    for (const parent of seen) {
      for (const [key, method] of parent.methods) {
        if (method.name !== name || method.isStatic || method.isAbstract) continue
        if (method.descriptor && method.shape.parameters.length !== amount) continue
        const best = this.virtual(cls, name, key.slice(name.length))
        cls.virtual.set(`${name}/${amount}`, best)
        return best
      }
    }
    if (seen.some(({ isHollow }) => isHollow)) throw new Missing(`${cls.name}.${name} is asked for, and only stands there`)
    throw new Error(`${cls.name} has no method ${name} with ${amount} parameters`)
  }

  private findStatic(cls: JavaClass, name: string): { value: Value } | undefined {
    for (const each of lineage(cls)) {
      const found = each.statics.get(name)
      if (!found) continue
      if (each.begin) this.begin(each)
      return each.statics.get(name)
    }
  }

  private hollowMethod(cls: JavaClass, name: string, descriptor: string, isStatic = false): Method {
    const any = this.anyMethods.get(cls)
    if (any) return { name, descriptor, shape: shapeOf(descriptor), isStatic, isAbstract: false, call: (values) => plain(any(name, values)) }
    if (![...lineage(cls)].some(({ isHollow }) => isHollow)) throw new Missing(`nothing stands in for ${cls.name}.${name}${descriptor}`)
    const shape = shapeOf(descriptor)
    const about = `${cls.name}.${name}`
    return { name, descriptor, shape, isStatic, isAbstract: false, call: () => this.nothing(shape.result, about) }
  }

  /** Only objects can be hollow. A made up number would end in a wrong shape that nobody notices. */
  private nothing(type: string, about: string): Value {
    this.hollow.add(about)
    if (type === "V") return undefined
    if (!type.startsWith("L")) throw new Missing(`${about} is asked for a value, and nothing stands in for it`)
    return this.empty(classIn(type))
  }

  /** An object that only stands there. */
  empty(name: string): JavaObject {
    return new JavaObject(this.standIns[name]?.isHollow ? this.class(name) : emptyClass(name, this.class(OBJECT), [], [], true))
  }
}

function placeIn({ name: owner, places }: JavaClass, name: string): number {
  const place = places.get(name)
  if (place === undefined) throw new Error(`${owner} has no field ${name}`)
  return place
}

function emptyClass(name: string, parent: JavaClass | undefined, interfaces: JavaClass[], own: Field[] = [], isHollow = false): JavaClass {
  const fields = [...parent?.fields ?? [], ...own]
  return {
    name, parent, interfaces, isHollow, fields,
    methods: new Map(), statics: new Map(), virtual: new Map(), begin: undefined,
    places: new Map(fields.map((field, place) => [field.name, place])),
  }
}

/** A class, its parents and then the interfaces of all of them, in the order in which Java looks for a method. */
function* lineage(cls: JavaClass): Generator<JavaClass> {
  for (let each: JavaClass | undefined = cls; each; each = each.parent) yield each
  for (let each: JavaClass | undefined = cls; each; each = each.parent) {
    for (const parent of each.interfaces) yield* lineage(parent)
  }
}

function find(cls: JavaClass, name: string, key: string, isStatic = false): Method | undefined {
  let abstract: Method | undefined
  for (const each of lineage(cls)) {
    const method = each.methods.get(key) ?? each.methods.get(name)
    if (!method || method.isStatic !== isStatic) continue
    if (!method.isAbstract) return method
    abstract ??= method
  }
  return abstract
}

const plain = (value: Value) => value === true ? 1 : value === false ? 0 : value
