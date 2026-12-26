import type { Machine } from "./machine/machine.ts"
import type { JavaObject, Value } from "./machine/values.ts"
import { itemsOf } from "./stand-ins/collections.ts"
import type { Keyed } from "./stand-ins/keyed.ts"

const LAYERS = "net/minecraft/client/model/geom/LayerDefinitions"

export interface Corner {
  x: number
  y: number
  z: number
  u: number
  v: number
}

export interface Side {
  normal: [number, number, number]
  corners: Corner[]
}

export interface Cube {
  from: [number, number, number]
  to: [number, number, number]
  sides: Side[]
}

export const POSE = ["x", "y", "z", "xRot", "yRot", "zRot", "xScale", "yScale", "zScale"] as const

/** The place, the turn and the size of a part, in the order of POSE. */
export type Pose = number[]

export interface Part {
  pose: Pose
  /** False hides its children too. */
  visible: boolean
  /** Empty while the game hides only the part itself. */
  cubes: Cube[]
  children: Record<string, Part>
}

/** Every layer that the client knows, such as `minecraft:cow#main`, before its shape is made. */
export function layersOf(machine: Machine): Map<string, JavaObject> {
  machine.refill()
  const layers = machine.callStatic(LAYERS, "createRoots", "()Ljava/util/Map;")
  return new Map((layers.keyed as Keyed).all().map(({ key, value }) => [machine.text(key), value]))
}

/** The parts of a layer as the machine has them, which models take and move. */
export function bake(machine: Machine, layer: JavaObject): JavaObject {
  machine.refill()
  return machine.call(layer, "bakeRoot")
}

const NO_CUBES: Cube[] = []
const known = new WeakMap<JavaObject, Cube[]>()

/** Cubes never change, so a part has the same array of them every time. */
export function cubesOf(machine: Machine, part: JavaObject): Cube[] {
  let cubes = known.get(part)
  if (!cubes) known.set(part, (cubes = itemsOf(machine, machine.field(part, "cubes")).map((cube) => cubeOf(machine, cube))))
  return cubes
}

export function partOf(machine: Machine, part: JavaObject): Part {
  const children = (machine.field(part, "children").keyed as Keyed).all()
  return {
    pose: poseOf(machine, part),
    visible: machine.field(part, "visible") === 1,
    cubes: machine.field(part, "skipDraw") ? NO_CUBES : cubesOf(machine, part),
    children: Object.fromEntries(children.map(({ key, value }) => [key, partOf(machine, value)])),
  }
}

export function poseOf(machine: Machine, part: JavaObject): Pose {
  return POSE.map((name) => machine.field(part, name))
}

function cubeOf(machine: Machine, cube: JavaObject): Cube {
  const numbers = (names: string[]) => names.map((name) => machine.field(cube, name)) as [number, number, number]
  return {
    from: numbers(["minX", "minY", "minZ"]),
    to: numbers(["maxX", "maxY", "maxZ"]),
    sides: machine.field(cube, "polygons").map((side: Value) => sideOf(machine, side)),
  }
}

function sideOf(machine: Machine, side: JavaObject): Side {
  const normal = machine.call(side, "normal")
  return {
    normal: ["x", "y", "z"].map((axis) => machine.call(normal, axis)) as [number, number, number],
    corners: machine.call(side, "vertices").map((corner: Value) => {
      const [x, y, z, u, v] = ["x", "y", "z", "u", "v"].map((name) => machine.call(corner, name)) as [number, number, number, number, number]
      return { x, y, z, u, v }
    }),
  }
}
