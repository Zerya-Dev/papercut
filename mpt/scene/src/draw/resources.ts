import {
  BlockColors,
  BlockDefinition,
  BlockModel,
  BlockState as DeepslateState,
  Cull,
  Identifier,
  ItemModel,
  ItemStack,
  Mesh,
  type Quad,
  SpecialRenderers,
  type TextureAtlasProvider,
} from "deepslate"
import { strFromU8, unzipSync } from "fflate"
import { glMatrix, mat4, quat } from "gl-matrix"
import type { BlockState } from "../../../src/protocol.ts"
import { parseBlock } from "../block.ts"
import type { AnimationFile } from "./animation.ts"
import { type Atlas, packTextures, type Texture } from "./atlas.ts"
import { doubleChest } from "./chest.ts"
import { facesOf, type Faces, type Hidden, type Region } from "./faces.ts"
import { insideOut } from "./order.ts"
import { lockUv, type ModelElement, turning, withUv } from "./uv.ts"
import { ROOT, WANTED } from "./wanted.ts"

const META = ".png.mcmeta"
/** Much less than a pixel of the atlas. */
const ROUNDED = 1e-6

/** The game draws these as ordinary models since 26.1, but deepslate 0.27.3 still adds its own on top. */
const MODEL_ONLY = /_(sign|bed)$/
/** Blocks that deepslate gives no shape. Coloured shapes stand in for them. */
const UNKNOWN_TO_DEEPSLATE = /(_wall_head|_wall_skull|^shulker_box|^moving_piston|^end_portal|^end_gateway)$/

/** Entity textures that deepslate draws blocks and items with. All of them together would need an atlas four times as large. */
const IN_ATLAS = /^(block|item|entity\/(banner|bed|bell|chest|conduit|copper_golem|creeper|decorated_pot|enderdragon|piglin|player\/wide|shield|shulker|signs|skeleton|zombie))\//

const LEAF_LITTER: [number, number, number] = [0.64, 0.45, 0.28]

type Variant = { model: string; x?: number; y?: number; z?: number; uvlock?: boolean }
type Rotation = { origin: [number, number, number]; x: number; y: number; z: number }

export interface BlockFaces {
  solid: Faces
  /** Faces that let something through, in the order in which they must be drawn. */
  seeThrough: Faces
}

export class Resources {
  readonly atlas: Atlas
  private readonly definitions = new Map<string, BlockDefinition>()
  private readonly models = new Map<string, Model>()
  private readonly items = new Map<string, ItemModel>()
  private readonly solid = new Map<BlockState, boolean>()

  /** From the client, or from an archive with the same files. */
  static async load(archive: Uint8Array): Promise<Resources> {
    const files = unzipSync(archive, { filter: ({ name }) => WANTED.test(name) })
    const images: Record<string, Uint8Array> = {}
    for (const [path, bytes] of Object.entries(files)) {
      const name = path.slice(`${ROOT}textures/`.length, -".png".length)
      if (path.endsWith(".png") && IN_ATLAS.test(name)) images[name] = bytes
    }
    const animated: Record<string, AnimationFile> = {}
    for (const [path, bytes] of Object.entries(files)) {
      const animation = path.endsWith(META) && JSON.parse(strFromU8(bytes)).animation
      if (animation) animated[path.slice(`${ROOT}textures/`.length, -META.length)] = animation
    }
    return new Resources(files, await packTextures(images, animated))
  }

  private constructor(files: Record<string, Uint8Array>, atlas: Atlas) {
    this.atlas = atlas
    for (const [path, bytes] of Object.entries(files)) {
      if (!path.endsWith(".json")) continue
      const data = JSON.parse(strFromU8(bytes))
      const [, kind, name = ""] = new RegExp(`^${ROOT}(blockstates|models|items)/(.+)\\.json$`).exec(path) ?? []
      if (kind === "blockstates") this.definitions.set(name, BlockDefinition.fromJson(data))
      if (kind === "items") this.items.set(name, ItemModel.fromJson(data.model))
      if (kind === "models") this.models.set(`minecraft:${name}`, new Model(data))
    }
    const provider = { getBlockModel: (id: Identifier) => this.models.get(id.toString()) ?? null }
    for (const model of this.models.values()) model.flatten(provider)
  }

  /** Nothing for blocks that need a coloured shape. An empty list of faces is a block without a look, such as light. */
  faces(state: BlockState, hidden: Hidden): BlockFaces | undefined {
    const { name, props } = parseBlock(state)
    const definition = this.definitions.get(name)
    if (!definition || UNKNOWN_TO_DEEPSLATE.test(name)) return undefined
    const mesh = new Mesh()
    const cull = hidden as Cull
    const seeThrough = new Set<Region>()
    const atlas = this.provider(({ translucent, region }) => translucent && seeThrough.add(region))
    try {
      for (const variant of definition.getModelVariants(props) as Variant[]) mesh.merge(this.variant(name, props, variant, cull, atlas))
      const chest = doubleChest(name, props, atlas)
      if (chest) mesh.merge(chest)
      const scale = mat4.fromScaling(mat4.create(), [1 / 16, 1 / 16, 1 / 16])
      mesh.transform(scale)
      if (!chest && !MODEL_ONLY.test(name)) mesh.merge(SpecialRenderers.getBlockMesh(new DeepslateState(name, props), undefined, atlas, cull))
      else if (props.waterlogged === "true") mesh.merge(SpecialRenderers.getBlockMesh(new DeepslateState("water", { level: "0" }), undefined, atlas, cull))
    } catch (error) {
      console.error(`deepslate cannot draw ${state}`, error)
      return undefined
    }
    const isSeeThrough = (quad: Quad) => isWithin(quad.vertices()[0]!.textureLimit, seeThrough)
    return {
      solid: facesOf(mesh.quads.filter((quad) => !isSeeThrough(quad))),
      seeThrough: insideOut(facesOf(mesh.quads.filter(isSeeThrough))),
    }
  }

  /** As it lies on the ground, around the middle of its place. Nothing for items without a picture. */
  item(name: string): Faces | undefined {
    const model = this.items.get(name)
    if (!model) return undefined
    try {
      const resources = { ...this.provider(() => {}), getBlockModel: (id: Identifier) => this.models.get(id.toString()) ?? null, getItemModel: () => model, getItemComponents: () => new Map() }
      const mesh = model.getMesh(new ItemStack(Identifier.create(name), 1), resources, { display_context: "ground" })
      const toBlocks = mat4.fromScaling(mat4.create(), [1 / 16, 1 / 16, 1 / 16])
      const faces = facesOf(mesh.transform(mat4.translate(toBlocks, toBlocks, [-8, -8, -8])).quads)
      return faces.length > 0 ? faces : undefined
    } catch (error) {
      console.error(`deepslate cannot draw the item ${name}`, error)
      return undefined
    }
  }

  /** Whether the block hides everything behind it. */
  isSolid(state: BlockState): boolean {
    let solid = this.solid.get(state)
    if (solid === undefined) {
      const { name, props } = parseBlock(state)
      solid = ((this.definitions.get(name)?.getModelVariants(props) ?? []) as Variant[])
        .some(({ model }) => this.models.get(Identifier.parse(model).toString())?.isOpaqueCube(this.atlas.textures))
      this.solid.set(state, solid)
    }
    return solid
  }

  private variant(name: string, props: Record<string, string>, { model: id, x = 0, y = 0, z = 0, uvlock }: Variant, cull: Cull, atlas: TextureAtlasProvider): Mesh {
    const plain = this.models.get(Identifier.parse(id).toString())
    if (!plain) throw new Error(`no model ${id}`)
    const model = uvlock && (x || y) ? plain.locked(x, y) : plain
    const color = BlockColors[name]?.(props) ?? (name === "leaf_litter" ? LEAF_LITTER : undefined)
    const mesh = model.getMesh(atlas, z ? Cull.none() : Cull.rotate(cull, x, y), color)
    if (!x && !y && !z) return mesh
    const turn = turning(x, y)
    mat4.translate(turn, turn, [8, 8, 8])
    mat4.rotateZ(turn, turn, -glMatrix.toRadian(z))
    return mesh.transform(mat4.translate(turn, turn, [-8, -8, -8]))
  }

  private provider(used: (texture: Texture) => unknown): TextureAtlasProvider {
    return {
      getTextureAtlas: () => this.atlas.image,
      getTextureUV: (id) => {
        const texture = this.atlas.textures.get(id.path)
        if (!texture) throw new Error(`no texture ${id.path}`)
        used(texture)
        return texture.region
      },
    }
  }
}

type Element = NonNullable<ConstructorParameters<typeof BlockModel>[2]>[number]

/** Adds what 26.4.1 uses and deepslate 0.27.3 does not know: elements turned around more than one axis, and `uvlock`. */
class Model extends BlockModel {
  constructor(data: { parent?: string; textures?: Record<string, string>; elements?: Element[]; display?: ConstructorParameters<typeof BlockModel>[3] }) {
    super(data.parent === undefined ? undefined : Identifier.parse(data.parent), data.textures, data.elements?.map((element) => withUv(element as ModelElement) as Element), data.display)
  }

  private readonly turned = new Map<string, Model>()

  /** deepslate gives a flat item only a front, and not in the middle of its place. */
  override flatten(...accessor: Parameters<BlockModel["flatten"]>) {
    super.flatten(...accessor)
    const flat = this as unknown as { generationMarker: boolean; elements?: ModelElement[] }
    if (!flat.generationMarker) return
    flat.elements = flat.elements?.map((element) => ({
      ...element,
      from: [0, 0, 7.5],
      to: [16, 16, 8.5],
      faces: { south: element.faces!.south!, north: { ...element.faces!.south!, uv: [16, 0, 0, 16] } },
    }))
  }

  /** Call only after `flatten`. */
  locked(x: number, y: number): Model {
    const id = `${x} ${y}`
    let model = this.turned.get(id)
    if (!model) {
      const { elements, textures } = this as unknown as { elements?: ModelElement[]; textures?: Record<string, string> }
      model = new Model({ ...(textures && { textures }), elements: (elements ?? []).map((element) => lockUv(element, x, y) as Element) })
      this.turned.set(id, model)
    }
    return model
  }

  override getElementMesh(element: Element, ...rest: Parameters<BlockModel["getElementMesh"]> extends [unknown, ...infer R] ? R : never): Mesh {
    const rotation = element.rotation as Partial<Rotation> | undefined
    if (!rotation || rotation.x === undefined) return super.getElementMesh(element, ...rest)
    const { rotation: _, ...straight } = element
    const { origin = [8, 8, 8], x = 0, y = 0, z = 0 } = rotation
    const turn = quat.fromEuler(quat.create(), x, y, z, "zyx")
    const back = origin.map((value) => -value) as [number, number, number]
    const matrix = mat4.fromTranslation(mat4.create(), origin)
    mat4.multiply(matrix, matrix, mat4.fromQuat(mat4.create(), turn))
    return super.getElementMesh(straight, ...rest).transform(mat4.translate(matrix, matrix, back))
  }

  isOpaqueCube(textures: Map<string, Texture>): boolean {
    const { elements, textures: names } = this as unknown as { elements?: Element[]; textures?: Record<string, string | { sprite: string }> }
    const opaque = (reference: string): boolean => {
      let next: string | undefined = reference
      for (let hops = 0; next?.startsWith("#") && hops < 10; hops++) {
        const value: string | { sprite: string } | undefined = names?.[next.slice(1)]
        next = typeof value === "object" ? value.sprite : value
      }
      return next !== undefined && textures.get(Identifier.parse(next).path)?.opaque === true
    }
    return (elements ?? []).some(({ from, to, rotation, faces }) =>
      !rotation && from.every((value) => value <= 0) && to.every((value) => value >= 16)
      && Object.values(faces ?? {}).length === 6 && Object.values(faces ?? {}).every((face) => opaque(face.texture)))
  }
}

/** Water and the cube inside a slime block use only a part of their texture. */
export function isWithin(limit: Region | undefined, regions: Iterable<Region>): boolean {
  if (!limit) return false
  const [u0, v0, u1, v1] = limit
  return [...regions].some((region) => u0 >= region[0] - ROUNDED && v0 >= region[1] - ROUNDED && u1 <= region[2] + ROUNDED && v1 <= region[3] + ROUNDED)
}
