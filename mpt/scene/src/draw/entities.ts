import { mat4, type ReadonlyMat4 } from "gl-matrix"
import type { Entity, HeldItem } from "../time/index.ts"
import { boxFaces, type Rgb } from "./faces.ts"
import type { Looks } from "./looks.ts"
import { type Model, ModelShapes } from "./model.ts"
import { Collected, type Shape, shapeOf } from "./shape.ts"
import { sizeOf } from "./sizes.ts"

export interface Label {
  text: string
  /** In the scene. The text belongs above it. */
  pos: Rgb
}

/** What an entity looks like, or nothing when nobody knows its shape. */
export type ModelOf = (entity: Entity) => readonly Model[] | undefined

const PLAIN: Rgb = [1, 1, 1]
const HURT_TICKS = 10
/** More of them lie there when a stack is larger than this. */
const STACKS = [1, 16, 32, 48]

/** Everything that is not a block of the scene, as one mesh for one moment. */
export class Entities {
  readonly labels: Label[] = []
  private readonly looks: Looks
  private readonly models: ModelShapes | undefined
  private readonly items = new Map<string, Shape | undefined>()
  private readonly boxes = new Map<string, Shape>()
  private readonly collected = new Collected()

  constructor(looks: Looks) {
    this.looks = looks
    this.models = looks.mobs && new ModelShapes(looks.mobs.textures)
  }

  /** The words are only good until the next call. */
  put(entities: readonly Entity[]): Uint32Array {
    this.collected.clear()
    this.labels.length = 0
    for (const entity of entities) {
      if (!this.asBlock(entity) && !this.asItem(entity) && !this.asModel(entity)) this.asBox(entity)
    }
    return this.collected.all()
  }

  private asBlock({ block, pos: [x, y, z] }: Entity): boolean {
    if (block === undefined) return false
    const { solid, seeThrough } = this.looks.of(block).faces(0)
    for (const faces of [solid, seeThrough]) this.collected.block(faces, [x - 0.5, y, z - 0.5])
    return true
  }

  private asItem({ type, name, items, pos: [x, y, z], age }: Entity): boolean {
    if (type !== "item" || !items.item) return false
    const [id, count] = [idOf(items.item), items.item.count]
    if (!this.items.has(id)) this.items.set(id, asShape(this.looks.item(id)))
    const shape = this.items.get(id)
    if (!shape) return false
    // The game lets each item begin at another angle. Here it depends on the name, so a tick always looks the same.
    const start = numberOf(name)
    const height = y + 0.25 + Math.sin(age / 10 + start) * 0.1
    const matrix = mat4.fromTranslation(mat4.create(), [x, height, z])
    mat4.rotateY(matrix, matrix, age / 20 + start)
    const copies = 1 + STACKS.filter((most) => count > most).length
    for (let copy = 0; copy < copies; copy++) this.collected.shape(shape, moved(matrix, [copy * 0.03, copy * 0.03, copy * 0.07]), PLAIN)
    if (count > 1) this.labels.push({ text: String(count), pos: [x, height + 0.3, z] })
    return true
  }

  private asModel(entity: Entity): boolean {
    const { modelOf, textures } = this.looks.mobs ?? {}
    const models = modelOf?.(entity)
    // A box is better than nothing until the textures are there, and if they never come.
    if (!models?.map(({ texture }) => textures!.region(texture))[0]) return false
    for (const model of models!) this.models!.put(model, entity.pos, isHurt(entity), this.collected)
    return true
  }

  private asBox(entity: Entity) {
    const { type, name, items, baby, pos: [x, y, z] } = entity
    let shape = this.boxes.get(type)
    if (!shape) this.boxes.set(type, (shape = shapeOf(boxFaces([{ from: [0, 0, 0], to: [1, 1, 1], color: colorFor(type) }], this.looks.atlas.tile, {}))))
    const [width, height] = sizeOf(type, baby)
    const matrix = mat4.fromTranslation(mat4.create(), [x - width / 2, y, z - width / 2])
    this.collected.shape(shape, mat4.scale(matrix, matrix, [width, height, width]), PLAIN, isHurt(entity))
    const held = type === "item" ? items.item : undefined
    const text = held ? `${idOf(held)}${held.count > 1 ? ` ${held.count}` : ""}` : name
    this.labels.push({ text, pos: [x, y + height + 0.1, z] })
  }
}

const idOf = ({ item }: HeldItem): string => item.replace(/^minecraft:|\[.*$/g, "")
const asShape = (faces: Parameters<typeof shapeOf>[0] | undefined): Shape | undefined => faces && shapeOf(faces)
const moved = (matrix: ReadonlyMat4, way: Rgb): mat4 => mat4.translate(mat4.create(), matrix, way)
const isHurt = ({ sinceHurt, sinceDeath }: Entity): boolean => sinceDeath !== undefined || (sinceHurt ?? HURT_TICKS) < HURT_TICKS

/** Always the same for a name, and spread out. */
function numberOf(name: string): number {
  let number = 7
  for (const letter of name) number = (number * 31 + letter.codePointAt(0)!) % 9973
  return (number / 9973) * Math.PI * 2
}

/** Each kind has a colour of its own, none of them very bright or dark. */
function colorFor(type: string): Rgb {
  const turn = numberOf(type)
  return [0, 1, 2].map((part) => 0.6 + 0.25 * Math.cos(turn + (part * Math.PI * 2) / 3)) as Rgb
}
