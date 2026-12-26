import { mat4, vec3, vec4 } from "gl-matrix"
import type { Pos } from "../../../src/protocol.ts"

export interface Bounds {
  min: Pos
  /** One past the last block. */
  max: Pos
}

const radians = (degrees: number) => (degrees * Math.PI) / 180
const FROM_AFAR = radians(40)
const AS_IN_THE_GAME = radians(70)
/** While flying, the target is only this far ahead, so that lines and marks are as thin as near blocks need. */
const AHEAD = 4
const STEEPEST = Math.PI / 2 - 0.01
const NEAREST = 1.5
const FARTHEST = 1500
const MARGIN = 1.4

/** Turns around a point, or flies. */
export class Camera {
  private fieldOfView = FROM_AFAR
  private landing: { yaw: number; pitch: number; distance: number; target: vec3 } | undefined
  yaw = -0.6
  pitch = 0.6
  distance = 10
  readonly target = vec3.create()
  /** What a person did with it in one scene counts for all scenes that share it. */
  isMoved = false
  /** In a long scene it goes with what changes. The person may turn and zoom, and it still does. */
  isFollowing = false
  /** The test that it was set up for. */
  framed: string | undefined
  /** Called when something may have changed. */
  readonly viewers = new Set<() => void>()

  lookAt({ min, max }: Bounds) {
    vec3.set(this.target, (min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2)
  }

  /** Goes as near as possible while the scene and the grid around it stay in view. */
  frame(bounds: Bounds, aspect: number, margin = MARGIN) {
    const { min, max } = bounds
    this.lookAt(bounds)
    const sides = [[min[0] - margin, max[0] + margin], [min[1], max[1]], [min[2] - margin, max[2] + margin]] as const
    const corners = sides[0].flatMap((x) => sides[1].flatMap((y) => sides[2].map((z): Pos => [x, y, z])))
    const visible = () => corners.every((corner) => this.project(corner, aspect)?.every((value) => Math.abs(value) < 0.94))
    this.distance = NEAREST
    while (!visible() && this.distance < FARTHEST) this.distance *= 1.04
  }

  turn(yaw: number, pitch: number) {
    this.yaw += yaw
    this.pitch = Math.min(STEEPEST, Math.max(-STEEPEST, this.pitch + pitch))
  }

  zoom(factor: number) {
    this.distance = Math.min(FARTHEST, Math.max(NEAREST, this.distance * factor))
  }

  /** Moves in the plane of the screen. One unit is the height of the view. */
  pan(right: number, up: number) {
    const span = 2 * this.distance * Math.tan(this.fieldOfView / 2)
    const [sin, cos] = [Math.sin(this.yaw), Math.cos(this.yaw)]
    vec3.scaleAndAdd(this.target, this.target, [cos, 0, -sin], right * span)
    const [sinPitch, cosPitch] = [Math.sin(this.pitch), Math.cos(this.pitch)]
    vec3.scaleAndAdd(this.target, this.target, [-sin * sinPitch, cosPitch, -cos * sinPitch], up * span)
  }

  /** From here on the camera itself moves and turns, starting where it is. */
  takeOff() {
    const { yaw, pitch, distance } = this
    const eye = this.position()
    this.landing = { yaw, pitch, distance, target: vec3.clone(this.target) }
    this.distance = AHEAD
    this.fieldOfView = AS_IN_THE_GAME
    this.standAt(eye)
  }

  /** Back to the view from before. */
  land() {
    if (!this.landing) return
    const { target, ...view } = this.landing
    this.landing = undefined
    Object.assign(this, view, { fieldOfView: FROM_AFAR })
    vec3.copy(this.target, target)
  }

  get isFlying(): boolean {
    return this.landing !== undefined
  }

  /** Turns the head, while `turn` goes around the target. */
  look(yaw: number, pitch: number) {
    const eye = this.position()
    this.turn(yaw, pitch)
    this.standAt(eye)
  }

  move(by: Pos) {
    vec3.add(this.target, this.target, by)
  }

  private standAt(eye: vec3) {
    vec3.add(this.target, this.target, vec3.subtract(vec3.create(), eye, this.position()))
  }

  position(): vec3 {
    const flat = Math.cos(this.pitch) * this.distance
    return vec3.add(vec3.create(), this.target, [Math.sin(this.yaw) * flat, Math.sin(this.pitch) * this.distance, Math.cos(this.yaw) * flat])
  }

  matrix(aspect: number): mat4 {
    const projection = mat4.perspective(mat4.create(), this.fieldOfView, aspect, this.distance / 50, this.distance + 1000)
    return mat4.multiply(projection, projection, mat4.lookAt(mat4.create(), this.position(), this.target, [0, 1, 0]))
  }

  /** From -1 to 1 on both axes, or nothing when the point is behind the camera. */
  project(point: vec3 | Pos, aspect: number): [number, number] | undefined {
    const [x, y, , w] = vec4.transformMat4(vec4.create(), [point[0]!, point[1]!, point[2]!, 1], this.matrix(aspect)) as [number, number, number, number]
    return w > 0 ? [x / w, y / w] : undefined
  }

  /** The direction from the camera through a point of the screen. */
  ray(x: number, y: number, aspect: number): vec3 {
    const back = mat4.invert(mat4.create(), this.matrix(aspect))!
    const far = vec3.transformMat4(vec3.create(), [x, y, 1], back)
    return vec3.normalize(far, vec3.subtract(far, far, this.position()))
  }
}
