import type { Value } from "../machine/values.ts"

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Run = (...values: any[]) => Value

/** What a class of Java does, written here because class files outside of the client are not at hand. */
export interface StandIn {
  parent?: string
  interfaces?: string[]
  /** By name for all methods of that name, or by name and descriptor. The object comes first. */
  methods?: Record<string, Run>
  statics?: Record<string, Run>
  /** Fields of an object with their first values, for code that reads them without a method. */
  fields?: Record<string, Value>
  /** Static fields. */
  values?: () => Record<string, Value>
  /** For methods that are not above. */
  anyMethod?: (name: string, values: Value[]) => Value
  /** Every other method does nothing and gives an empty object, as it is with classes that are not at hand. */
  isHollow?: boolean
  /** For static fields that have no value above. */
  anyValue?: (name: string) => Value
}

export type StandIns = Record<string, StandIn>
