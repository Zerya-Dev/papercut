import type { BlockState, EntityState, Place } from "../../../src/protocol.ts"

export interface HeldItem {
  item: string
  count: number
}

/** One entity at one moment. Everything about time is in ticks and may have a fraction. */
export interface Entity extends EntityState {
  /** As in the recording, such as `cow#2` or the name of a player. */
  name: string
  type: string
  /** The middle of its feet, in blocks. */
  pos: Place
  velocity: Place
  /** Degrees as the game counts them: 0 looks south, 90 west. A pitch above 0 looks down. */
  yaw: number
  pitch: number
  head: number
  /** Where the body points, which follows the way it walks and the head. */
  body: number
  ground: boolean
  /** How far its legs have moved, and how wide they swing, from 0 to 1. */
  walk: { position: number; speed: number }
  /** Such as `standing`, `crouching` or `sleeping`. */
  pose: string
  /** Such as `on_fire`, `sprinting` or `invisible`. */
  flags: readonly string[]
  baby: boolean
  /** By slot, such as `mainhand` or `head`. The slot `item` is what a dropped item or a frame holds. */
  items: Readonly<Record<string, HeldItem>>
  /** What a falling block is made of. */
  block: BlockState | undefined
  /** Since it came into sight. */
  age: number
  sinceHurt: number | undefined
  sinceSwing: number | undefined
  /** Since it began to die. */
  sinceDeath: number | undefined
  /** Whether the recording has this place, or it is computed from the places before and after. */
  isRecorded: boolean
}
