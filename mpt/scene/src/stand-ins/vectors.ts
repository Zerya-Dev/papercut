import type { Machine } from "../machine/machine.ts"
import { JavaObject, type Value } from "../machine/values.ts"
import type { StandIns } from "./stand-in.ts"

const f = Math.fround
const VECTOR = "org/joml/Vector3f"

/** The mathematics of the game come from the library JOML, which web pages cannot fetch. */
export function vectors(machine: Machine): StandIns {
  const set = (self: Value, x: number, y: number, z: number) => {
    self.fields[0] = x
    self.fields[1] = y
    self.fields[2] = z
    return self
  }
  /** Changes this vector, or fills another one that comes last. The second operand is a vector or one number. */
  const each = (run: (a: number, b: number) => number) => (self: Value, ...given: Value[]) => {
    const target = given.length === 2 || given.length === 4 ? given.at(-1) : self
    const [first] = given
    const [byX, byY, byZ] = given.length >= 3 ? given : first instanceof JavaObject ? first.fields : [first, first, first]
    const [x, y, z] = self.fields
    return set(target, f(run(x, byX)), f(run(y, byY)), f(run(z, byZ)))
  }
  const between = (from: number, to: number, share: number) => f(from + f(f(to - from) * share))
  return {
    "org/joml/Vector3fc": {},
    [VECTOR]: {
      interfaces: ["org/joml/Vector3fc"],
      fields: { x: 0, y: 0, z: 0 },
      methods: {
        "<init>": (self) => set(self, 0, 0, 0),
        "<init>(F)V": (self, value) => set(self, value, value, value),
        "<init>(FFF)V": set,
        "<init>(Lorg/joml/Vector3fc;)V": (self, { fields: [x, y, z] }) => set(self, x, y, z),
        x: (self) => self.fields[0], y: (self) => self.fields[1], z: (self) => self.fields[2],
        "set(FFF)Lorg/joml/Vector3f;": set,
        "set(F)Lorg/joml/Vector3f;": (self, value) => set(self, value, value, value),
        "set(Lorg/joml/Vector3fc;)Lorg/joml/Vector3f;": (self, { fields: [x, y, z] }) => set(self, x, y, z),
        add: each((a, b) => a + b), sub: each((a, b) => a - b), mul: each((a, b) => a * b), div: each((a, b) => a / b),
        negate: (self) => set(self, -self.fields[0], -self.fields[1], -self.fields[2]),
        lerp: (self, other, share, target = self) => {
          const [[x, y, z], [toX, toY, toZ]] = [self.fields, other.fields]
          return set(target, between(x, toX, share), between(y, toY, share), between(z, toZ, share))
        },
        equals: (self, other) => machine.isInstance(other, VECTOR) && self.fields.every((value: number, axis: number) => value === other.fields[axis]),
      },
    },
  }
}
