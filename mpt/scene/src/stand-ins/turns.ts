import type { Machine } from "../machine/machine.ts"
import type { Value } from "../machine/values.ts"
import type { StandIns } from "./stand-in.ts"

const f = Math.fround
const QUATERNION = "org/joml/Quaternionf"
const MATRIX = "org/joml/Matrix3f"

export type Turn = [x: number, y: number, z: number, w: number]
type Matrix = [number, number, number, number, number, number, number, number, number]

const about = (x: number, y: number, z: number, angle: number): Turn => {
  const [sin, cos] = [Math.sin(angle / 2), Math.cos(angle / 2)]
  return [x * sin, y * sin, z * sin, cos]
}

const after = ([ax, ay, az, aw]: Turn, [bx, by, bz, bw]: Turn): Turn => [
  aw * bx + ax * bw + ay * bz - az * by,
  aw * by - ax * bz + ay * bw + az * bx,
  aw * bz + ax * by - ay * bx + az * bw,
  aw * bw - ax * bx - ay * by - az * bz,
]

/** Row by row. */
export const matrixOf = ([x, y, z, w]: Turn): Matrix => [
  1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w),
  2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w),
  2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y),
]

/** First about x, then y, then z. */
const zyx = (z: number, y: number, x: number): Turn => after(after(about(0, 0, 1, z), about(0, 1, 0, y)), about(1, 0, 0, x))

export const read = ({ fields }: Value): Turn => fields

/** Turns are calculated with double numbers and only stored as floats, so the last place may differ from the game. */
export function turns(machine: Machine): StandIns {
  const store = (self: Value, turn: Turn) => {
    for (const [place, value] of turn.entries()) self.fields[place] = f(value)
    return self
  }
  const further = (turnOf: (...angles: number[]) => Turn) => (self: Value, ...angles: number[]) => store(self, after(read(self), turnOf(...angles)))
  return {
    "org/joml/Quaternionfc": {},
    [QUATERNION]: {
      interfaces: ["org/joml/Quaternionfc"],
      fields: { x: 0, y: 0, z: 0, w: 1 },
      methods: {
        "<init>": () => undefined,
        "<init>(FFFF)V": (self, ...turn) => { store(self, turn as Turn) },
        "<init>(Lorg/joml/Quaternionfc;)V": (self, other) => { store(self, read(other)) },
        x: (self) => self.fields[0], y: (self) => self.fields[1], z: (self) => self.fields[2], w: (self) => self.fields[3],
        setAngleAxis: (self, angle, x, y, z) => store(self, about(x, y, z, angle)),
        rotationX: (self, angle) => store(self, about(1, 0, 0, angle)),
        rotationY: (self, angle) => store(self, about(0, 1, 0, angle)),
        rotationZ: (self, angle) => store(self, about(0, 0, 1, angle)),
        rotationZYX: (self, z, y, x) => store(self, zyx(z, y, x)),
        rotationXYZ: (self, x, y, z) => store(self, after(after(about(1, 0, 0, x), about(0, 1, 0, y)), about(0, 0, 1, z))),
        rotationYXZ: (self, y, x, z) => store(self, after(after(about(0, 1, 0, y), about(1, 0, 0, x)), about(0, 0, 1, z))),
        rotationAxis: (self, angle, { fields: [x, y, z] }) => store(self, about(x, y, z, angle)),
        rotateX: further((angle) => about(1, 0, 0, angle!)),
        rotateY: further((angle) => about(0, 1, 0, angle!)),
        rotateZ: further((angle) => about(0, 0, 1, angle!)),
        rotateAxis: further((angle, x, y, z) => about(x!, y!, z!, angle!)),
        "mul(Lorg/joml/Quaternionfc;)Lorg/joml/Quaternionf;": (self, other) => store(self, after(read(self), read(other))),
      },
    },
    [MATRIX]: {
      methods: {
        "<init>": (self) => { self.rows = matrixOf([0, 0, 0, 1]) },
        rotationZYX: (self, z, y, x) => {
          self.rows = matrixOf(zyx(z, y, x))
          return self
        },
        rotate: (self, turn) => {
          self.rows = times(self.rows, matrixOf(read(turn)))
          return self
        },
        getEulerAnglesZYX: ({ rows }: { rows: Matrix }, target) =>
          machine.call(target, "set", f(Math.atan2(rows[7], rows[8])), f(Math.atan2(-rows[6], Math.hypot(rows[7], rows[8]))), f(Math.atan2(rows[3], rows[0]))),
      },
    },
  }
}

function times(a: Matrix, b: Matrix): Matrix {
  return a.map((_, index) => {
    const [row, column] = [index - (index % 3), index % 3]
    return a[row]! * b[column]! + a[row + 1]! * b[column + 3]! + a[row + 2]! * b[column + 6]!
  }) as Matrix
}
