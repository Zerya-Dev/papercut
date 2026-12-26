import type { Machine } from "../machine/machine.ts"
import { JavaObject, type Value } from "../machine/values.ts"
import type { StandIns } from "./stand-in.ts"
import { matrixOf, read } from "./turns.ts"

const MATRIX = "org/joml/Matrix4f"
const STACK = "com/mojang/blaze3d/vertex/PoseStack"

/** Row by row, with the place in the last column. */
export type Matrix = readonly number[]

const SAME: Matrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
const moved = (x: number, y: number, z: number): Matrix => [1, 0, 0, x, 0, 1, 0, y, 0, 0, 1, z, 0, 0, 0, 1]
const scaled = (x: number, y = x, z = x): Matrix => [x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1]
const turned = (turn: Value): Matrix => {
  const [a, b, c, d, e, f, g, h, i] = matrixOf(read(turn))
  return [a, b, c, 0, d, e, f, 0, g, h, i, 0, 0, 0, 0, 1]
}
const around = (turn: Value, x: number, y: number, z: number) => times(times(moved(x, y, z), turned(turn)), moved(-x, -y, -z))

function times(a: Matrix, b: Matrix): Matrix {
  return a.map((_, index) => {
    const [row, column] = [index - (index % 4), index % 4]
    return a[row]! * b[column]! + a[row + 1]! * b[column + 4]! + a[row + 2]! * b[column + 8]! + a[row + 3]! * b[column + 12]!
  })
}

/** Where the renderers put things. A stack remembers the place of the whole while they move one part. */
export function places(machine: Machine): StandIns {
  const fresh = (rows: Matrix) => Object.assign(new JavaObject(machine.class(MATRIX)), { rows })
  const then = (change: (...values: Value[]) => Matrix) => (self: Value, ...values: Value[]) => {
    self.rows = times(self.rows, change(...values))
    return self
  }
  const set = (change: (...values: Value[]) => Matrix) => (self: Value, ...values: Value[]) => {
    self.rows = change(...values)
    return self
  }
  const vector = (change: (x: number, y: number, z: number) => Matrix) => (first: Value, y: number, z: number) =>
    first instanceof JavaObject ? change(first.fields[0], first.fields[1], first.fields[2]) : change(first, y, z)
  const onTop = (change: (...values: Value[]) => Matrix) => (self: Value, ...values: Value[]) => {
    const top = self.poses.at(-1)
    top.matrix = fresh(times(top.matrix.rows, change(...values)))
  }
  const about = (axis: Value, degrees: number) => turned(machine.call(axis, "rotationDegrees", degrees))
  const pose = (matrix: JavaObject) => Object.assign(new JavaObject(machine.class(`${STACK}$Pose`)), { matrix })
  return {
    "org/joml/Matrix4fc": {},
    [MATRIX]: {
      interfaces: ["org/joml/Matrix4fc"],
      methods: {
        "<init>": (self) => { self.rows = SAME },
        "<init>(Lorg/joml/Matrix4fc;)V": (self, { rows }) => { self.rows = rows },
        identity: set(() => SAME), set: set(({ rows }) => rows),
        translation: set(vector(moved)), rotation: set(turned), scaling: set(scaled), rotationAround: set(around),
        translate: then(vector(moved)), scale: then(scaled), rotateAround: then(around), mul: then(({ rows }) => rows),
        "rotate(Lorg/joml/Quaternionfc;)Lorg/joml/Matrix4f;": then(turned),
        transformPosition: ({ rows }: { rows: number[] }, x: number, y: number, z: number, target: Value) =>
          machine.call(target, "set", ...[0, 4, 8].map((row) => Math.fround(rows[row]! * x + rows[row + 1]! * y + rows[row + 2]! * z + rows[row + 3]!))),
      },
    },
    [STACK]: {
      methods: {
        "<init>": (self) => { self.poses = [pose(fresh(SAME))] },
        pushPose: (self) => { self.poses.push(pose(fresh(self.poses.at(-1).matrix.rows))) },
        popPose: (self) => { self.poses.pop() },
        last: (self) => self.poses.at(-1),
        isEmpty: (self) => self.poses.length === 1,
        setIdentity: (self) => { self.poses.at(-1).matrix = fresh(SAME) },
        translate: onTop(vector(moved)), scale: onTop(scaled), rotateAround: onTop(around), rotateDegrees: onTop(about),
        "rotate(Lorg/joml/Quaternionfc;)V": onTop(turned),
        "rotate(Lcom/mojang/math/Axis;F)V": onTop((axis, angle) => turned(machine.call(axis, "rotation", angle))),
        "mulPose(Lorg/joml/Matrix4fc;)V": onTop(({ rows }) => rows),
        "mulPose(Lcom/mojang/math/Transformation;)V": onTop((change) => machine.call(change, "getMatrix").rows),
      },
    },
    [`${STACK}$Pose`]: { methods: { pose: (self) => self.matrix } },
  }
}
