import type { Machine } from "./machine/machine.ts"
import { type JavaClass, JavaObject, type Value } from "./machine/values.ts"
import { type Part, partOf } from "./shapes.ts"

const COLLECTOR = "net/minecraft/client/renderer/SubmitNodeCollector"
const CAMERA = "net/minecraft/client/renderer/state/level/CameraRenderState"
const STACK = "com/mojang/blaze3d/vertex/PoseStack"

/** One model that a renderer draws, and all that the graphics card would be told about it. */
export interface Drawn {
  model: string
  /** Such as `minecraft:textures/entity/cow/cow_temperate.png`, if it is a file and not a part of a joined texture. */
  texture: string | undefined
  /** How the game draws it, such as `entityCutout` or `eyes`. */
  kind: string
  /** Opacity, red, green and blue in one number, as the game has it. */
  tint: number
  /**
   * Puts the root part beside the entity's feet, in blocks and column by column as WebGL has it. It holds the turn of
   * the body, the size and the fall of a dying one.
   */
  matrix: number[]
  root: Part
}

/** A model at the moment in which a renderer gives it away, already moved. */
export interface Submitted {
  model: JavaObject
  root: JavaObject
  texture: JavaObject | null
  kind: string
  tint: number
  /** Row by row. */
  matrix: readonly number[]
}

/** Lets a renderer of the game draw an entity, and gives away what it wants to draw instead of drawing it. */
export function submit(machine: Machine, renderer: JavaObject, state: JavaObject, take: (submitted: Submitted) => void) {
  machine.refill()
  const collector = new JavaObject(collectorOf(machine))
  collector.keep = (name: string, [, model, state, stack, type, , , tint]: Value[]) => {
    if (name !== "submitModel") return
    machine.call(model, "setupAnim", state)
    take({ model, root: machine.call(model, "root"), texture: type.texture, kind: type.kind, tint, matrix: stack.poses.at(-1).matrix.rows })
  }
  machine.call(renderer, "submit", state, machine.create(STACK), collector, machine.create(CAMERA))
}

export function draw(machine: Machine, renderer: JavaObject, state: JavaObject): Drawn[] {
  const drawn: Drawn[] = []
  submit(machine, renderer, state, ({ model, root, texture, kind, tint, matrix }) => drawn.push({
    model: model.cls.name, texture: texture ? machine.text(texture) : undefined, kind, tint, matrix: columnsOf(matrix), root: partOf(machine, root),
  }))
  return drawn
}

const collectors = new WeakMap<Machine, JavaClass>()

function collectorOf(machine: Machine): JavaClass {
  let cls = collectors.get(machine)
  if (!cls) collectors.set(machine, (cls = machine.define("collector", { interfaces: [COLLECTOR], methods: { order: (self) => self }, anyMethod: (name, values) => values[0].keep(name, values) })))
  return cls
}

const columnsOf = (rows: readonly number[]) => rows.map((_, index) => Math.fround(rows[(index % 4) * 4 + Math.floor(index / 4)]!))
