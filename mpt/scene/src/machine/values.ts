import type { Shape } from "../jar/descriptor.ts"

/**
 * What Java code works with: numbers for all primitive types but long, bigint for long, strings, arrays as typed or
 * plain arrays, null and JavaObject. The instructions say which one it is, the types here cannot.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Value = any

/** The local variables of a running method, with places for the stack behind them. */
export type Locals = Value[]

export type Expression = (locals: Locals) => Value

export interface Method {
  name: string
  descriptor: string
  shape: Shape
  isStatic: boolean
  isAbstract: boolean
  /** Only calls another method of the same name with more exact types. */
  isBridge?: boolean
  /** With the object first, if there is one. */
  call: (values: Value[]) => Value
}

export interface Field {
  name: string
  type: string
  /** The value of a new object. */
  first: Value
}

export interface JavaClass {
  readonly name: string
  readonly parent: JavaClass | undefined
  readonly interfaces: JavaClass[]
  /** By name and descriptor, or only by name if one method stands in for all of that name. */
  readonly methods: Map<string, Method>
  readonly statics: Map<string, { value: Value }>
  /** Every field of an object, those of the parents first. Its place here is the one in the object. */
  readonly fields: readonly Field[]
  readonly places: ReadonlyMap<string, number>
  readonly virtual: Map<string, Method>
  /** Runs once before the class is used. */
  begin: (() => void) | undefined
  /** Such a class only comes along: its methods do nothing and give more objects like it. */
  readonly isHollow: boolean
}

export class JavaObject {
  /** What a class that is written here keeps in its objects, such as the items of a list. */
  [own: string]: Value
  readonly cls: JavaClass
  /** The fields of class files, in the order of the class. */
  readonly fields: Value[]
  /** Whoever wants to know which fields are read puts a list here, and finds a 1 at their places. */
  read: Uint8Array | undefined = undefined

  constructor(cls: JavaClass) {
    this.cls = cls
    this.fields = cls.fields.map(({ first }) => first)
  }
}

/** Java's exceptions on their way through the machine. */
export class Thrown extends Error {
  readonly object: JavaObject

  constructor(object: JavaObject) {
    super(`${object.cls.name}: ${object.message ?? ""}`)
    this.object = object
  }
}

/** Something is asked for that no stand-in knows. */
export class Missing extends Error {}

export function isA(cls: JavaClass | undefined, name: string): boolean {
  if (!cls) return false
  return cls.name === name || isA(cls.parent, name) || cls.interfaces.some((parent) => isA(parent, name))
}
