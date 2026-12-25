import { expect, test } from "vitest"
import type { Pos } from "../../src/protocol.ts"
import { glide, heading, nextSpeed } from "../src/model/flight.ts"
import { Camera } from "../src/scene/camera.ts"

const near = (actual: ArrayLike<number>, wanted: Pos) => wanted.forEach((value, axis) => expect(actual[axis]).toBeCloseTo(value, 4))

test("the keys lead where the camera looks, at one height", () => {
  near(heading(new Set(["KeyW"]), 0), [0, 0, -1])
  near(heading(new Set(["KeyW"]), Math.PI / 2), [-1, 0, 0])
  near(heading(new Set(["KeyD", "Space"]), 0), [1, 1, 0])
  near(heading(new Set(["KeyA", "KeyS"]), 0), [-Math.SQRT1_2, 0, Math.SQRT1_2])
  near(heading(new Set(["KeyW", "KeyS", "ShiftLeft", "KeyX"]), 1), [0, -1, 0])
})

test("the way forward is the way the camera looks", () => {
  const camera = new Camera()
  camera.takeOff()
  camera.look(1.1, -camera.pitch)
  const eye = camera.position()
  near(heading(new Set(["KeyW"]), camera.yaw), [0, 1, 2].map((axis) => (camera.target[axis]! - eye[axis]!) / camera.distance) as Pos)
})

test("the camera flies from where it is, turns in place and lands where it was", () => {
  const camera = new Camera()
  camera.lookAt({ min: [0, 0, 0], max: [9, 9, 9] })
  const before = [...camera.position()] as Pos
  camera.takeOff()
  near(camera.position(), before)
  camera.look(0.7, -0.4)
  near(camera.position(), before)
  camera.move([1, 2, 3])
  near(camera.position(), [before[0] + 1, before[1] + 2, before[2] + 3])
  camera.land()
  near(camera.position(), before)
  expect(camera.isFlying).toBe(false)
})

test("the speed has limits, and the camera comes to rest", () => {
  expect(nextSpeed(10, 1)).toBeGreaterThan(10)
  expect(nextSpeed(10, 99)).toBe(200)
  expect(nextSpeed(10, -99)).toBe(1)
  let velocity: Pos = [10, 0, 0]
  for (let frame = 0; frame < 60; frame++) velocity = glide(velocity, [0, 0, 0], 1 / 60)
  expect(velocity).toEqual([0, 0, 0])
})
