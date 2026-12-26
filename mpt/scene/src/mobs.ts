import { type Drawn, draw } from "./drawn.ts"
import type { Jar } from "./jar/zip.ts"
import { Machine } from "./machine/machine.ts"
import { type JavaObject, Thrown } from "./machine/values.ts"
import { avatarsOf, contextOf, providersOf } from "./renderers.ts"
import { Variants } from "./variants.ts"

/** What of an entity decides how it looks. Degrees and ticks as the game counts them. */
export interface Seen {
  type: string
  yaw: number
  pitch: number
  /** Where head and body look, from south. */
  head: number
  body: number
  walk: { position: number; speed: number }
  pose: string
  flags: readonly string[]
  baby: boolean
  variant?: string
  size?: number
  sheared?: boolean
  sitting?: boolean
  markings?: string
  profession?: string
  level?: number
  age: number
  sinceHurt: number | undefined
  sinceDeath: number | undefined
}

/** One layer of a mob. The ones that come later lie on top. */
export interface MobModel extends Drawn {
  /** Such as `entity/cow/cow_temperate`. */
  texture: string
}

const RED_TICKS = 10

export const shortTexture = (texture: string) => texture.replace(/^minecraft:textures\/|\.png$/g, "")

/** Mobs as the game's own renderers draw them. The same entity always gets the same answer. */
export class Mobs {
  readonly machine: Machine
  private readonly context: JavaObject
  private readonly makers: Map<string, (context: JavaObject) => JavaObject>
  private readonly renderers = new Map<string, JavaObject | undefined>()
  private readonly variants: Variants

  constructor(jar: Jar) {
    this.machine = new Machine(jar)
    this.context = contextOf(this.machine)
    this.makers = providersOf(this.machine)
    this.variants = new Variants(this.machine)
  }

  /** Nothing if this kind of entity has no model of its own, such as an item on the ground. */
  modelOf = (entity: Seen): MobModel[] | undefined => {
    const told = this.toldOf(entity)
    if (!told) return undefined
    const models = this.drawn(told.renderer, told.state).flatMap(({ texture, ...drawn }) =>
      texture ? [{ ...drawn, texture: shortTexture(texture) }] : [])
    return models.length ? models : undefined
  }

  /** The renderer that the game has for this kind of entity, and a state that knows everything about this one. */
  toldOf(entity: Seen): { renderer: JavaObject; state: JavaObject } | undefined {
    const renderer = this.rendererOf(entity.type)
    if (!renderer) return undefined
    this.machine.refill()
    const state = this.machine.call(renderer, "createRenderState")
    this.tell(state, entity)
    return { renderer, state }
  }

  /** Some, such as the hook of a fishing rod, look for a player or the graphics card, which are not here. */
  private drawn(renderer: JavaObject, state: JavaObject): Drawn[] {
    try {
      return draw(this.machine, renderer, state)
    } catch (error) {
      if (error instanceof Thrown) return []
      throw error
    }
  }

  private rendererOf(type: string): JavaObject | undefined {
    if (!this.renderers.has(type)) {
      // A recording has no skins, and the one that the game takes then has slim arms.
      const renderer = type === "player" ? avatarsOf(this.machine, this.context).get("player_slim") : type === "painting" ? undefined : this.makers.get(type)?.(this.context)
      this.renderers.set(type, renderer)
    }
    return this.renderers.get(type)
  }

  private tell(state: JavaObject, entity: Seen) {
    const { type, yaw, pitch, head, body, walk, pose, flags, baby, variant, age, sinceHurt, sinceDeath } = entity
    const { machine } = this
    const isLiving = state.cls.fields.some(({ name }) => name === "bodyRot")
    const values: Record<string, number> = {
      ageInTicks: age, xRot: pitch, bodyRot: body, yRot: isLiving ? turnBetween(body, head) : yaw,
      walkAnimationPos: walk.position, walkAnimationSpeed: walk.speed,
      isBaby: Number(baby), ageScale: baby ? 0.5 : 1, scale: 1, size: entity.size ?? Number(type !== "phantom"),
      isSheared: Number(entity.sheared ?? false), isSitting: Number(entity.sitting ?? false),
      deathTime: sinceDeath === undefined ? 0 : Math.max(1, sinceDeath),
      hasRedOverlay: Number(sinceDeath !== undefined || (sinceHurt !== undefined && sinceHurt < RED_TICKS)),
      isInvisible: Number(flags.includes("invisible")), isCrouching: Number(pose === "crouching"),
    }
    for (const [name, value] of Object.entries(values)) if (state.cls.fields.some((field) => field.name === name)) machine.setField(state, name, Math.fround(value))
    this.variants.choose(state, "pose", pose)
    this.variants.set(state, type, variant, baby)
    if (entity.markings) this.variants.choose(state, "markings", entity.markings)
    if (entity.profession && variant) this.variants.employ(state, variant, entity.profession, entity.level ?? 1)
  }
}

const turnBetween = (from: number, to: number) => ((((to - from + 180) % 360) + 360) % 360) - 180
