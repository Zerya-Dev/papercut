import type { Place, Probe } from "./protocol.ts"

export interface Entity {
  name: string
  type: string
  pos: Place
  yaw: number
  pitch: number
  head: number
  /** Whether it stands on something, once it has moved. */
  ground?: boolean
  health?: number
  baby?: boolean
  variant?: string
  /** What an experience orb is worth. */
  points?: number
  /** By slot, such as `mainhand`, or `item` for what a dropped item is. */
  equipment: Record<string, string>
  pose: string
  flags: string[]
}

export interface OpenWindow {
  name: string
  type: string
  title: string
  /** By slot, empty ones left out. */
  items: Map<number, string>
  /** What the window shows besides items, by number. */
  values: Map<number, number>
}

const describe = (item: string | undefined, count = 1): string | undefined => item && `${item} ${count}`

function put<Key>(items: Map<Key, string>, slot: Key, item: string | undefined): void {
  if (item) items.set(slot, item)
  else items.delete(slot)
}

/** What one player knows at this moment, put together from its probes. Positions stay as the player reports them. */
export class View {
  readonly entities = new Map<string, Entity>()
  readonly inventory = new Map<string, string>()
  window: OpenWindow | undefined
  health = 20
  food = 20
  gameMode = "creative"
  dimension = "overworld"

  apply(probe: Probe): void {
    switch (probe.kind) {
      case "entity":
        return this.#entity(probe)
      case "inventory":
        return put(this.inventory, probe.slot, describe(probe.item, probe.count))
      case "health":
        this.health = probe.health
        this.food = probe.food
        return
      case "dimension":
        this.dimension = probe.dimension
        this.entities.clear()
        return
      case "gamemode":
        this.gameMode = probe.mode
        return
      case "window":
        if (probe.change === "open") this.window = { name: probe.window, type: probe.type, title: probe.title, items: new Map(), values: new Map() }
        else if (this.window?.name !== probe.window) return
        else if (probe.change === "close") this.window = undefined
        else if (probe.change === "value") this.window.values.set(probe.index, probe.value)
        else put(this.window.items, probe.slot, describe(probe.item, probe.count))
    }
  }

  #entity(probe: Extract<Probe, { kind: "entity" }>): void {
    if (probe.change === "appear") {
      const { entity: name, type, pos, yaw, pitch, head = yaw } = probe
      this.entities.set(name, { name, type, pos, yaw, pitch, head, equipment: {}, pose: "standing", flags: [] })
      return
    }
    const entity = this.entities.get(probe.entity)
    if (!entity) return
    if (probe.change === "disappear") this.entities.delete(probe.entity)
    if (probe.change === "move") {
      if (probe.pos) entity.pos = probe.pos
      entity.yaw = probe.yaw ?? entity.yaw
      entity.pitch = probe.pitch ?? entity.pitch
      entity.head = probe.head ?? entity.head
      if (probe.ground !== undefined) entity.ground = probe.ground
    }
    if (probe.change === "state") {
      const { health, baby, variant, points } = probe
      Object.assign(entity, { ...(health !== undefined && { health }), ...(baby !== undefined && { baby }), ...(variant !== undefined && { variant }), ...(points !== undefined && { points }) })
    }
    if (probe.change === "pose") entity.pose = probe.pose
    if (probe.change === "flags") entity.flags = probe.flags
    if (probe.change === "equip") {
      const item = describe(probe.item, probe.count)
      if (item) entity.equipment[probe.slot] = item
      else delete entity.equipment[probe.slot]
    }
  }
}
