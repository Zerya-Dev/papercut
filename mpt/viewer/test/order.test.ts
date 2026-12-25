import { expect, test } from "vitest"
import type { Pos } from "../../src/protocol.ts"
import { Camera } from "../src/scene/camera.ts"
import { type Box, boxFaces, CORNERS, type Faces, FLOATS, type Hidden, type Region } from "../src/scene/faces.ts"
import { farToNear, insideOut } from "../src/scene/order.ts"
import { isWithin } from "../src/scene/resources.ts"

const QUAD = CORNERS * FLOATS
const box = (from: Pos, to: Pos): Box => ({ from: from.map((value) => value / 16) as Pos, to: to.map((value) => value / 16) as Pos, color: [1, 1, 1] })
const look = (boxes: Box[], hidden: Hidden = {}): Faces => insideOut(boxFaces(boxes, [0, 0, 1, 1], hidden))

const CUBE = box([0, 0, 0], [16, 16, 16])
/** The outer cube first, which is the wrong way around. */
const NESTED = [CUBE, box([3, 3, 3], [13, 13, 13])]
const CROSS = [box([7, 0, 7], [9, 16, 9]), box([7, 0, 0], [9, 16, 7]), box([9, 0, 7], [16, 16, 9])]

/** The see-through faces of a scene in the order in which they are drawn, as `renderer.ts` does it. */
function drawn(blocks: { pos: Pos; faces: Faces }[], eye: Pos): Faces {
  return Float32Array.from(farToNear(blocks, eye.map(Math.floor) as Pos).flatMap(({ pos, faces }) =>
    [...faces].map((value, index) => value + (pos[index % FLOATS] ?? 0))))
}

const minus = (a: Pos, b: Pos): Pos => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const dot = (a: Pos, b: Pos) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: Pos, b: Pos): Pos => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]

interface Plane {
  corners: Pos[]
  normal: Pos
  /** For each edge the direction that leads into the face. */
  inwards: Pos[]
}

function planesOf(faces: Faces): Plane[] {
  return Array.from({ length: faces.length / QUAD }, (_, quad) => {
    const corners = Array.from({ length: CORNERS }, (_, corner) => [...faces.subarray(quad * QUAD + corner * FLOATS, quad * QUAD + corner * FLOATS + 3)] as Pos)
    const normal = cross(minus(corners[1]!, corners[0]!), minus(corners[2]!, corners[0]!))
    return { corners, normal, inwards: corners.map((corner, index) => cross(normal, minus(corners[(index + 1) % CORNERS]!, corner))) }
  })
}

/** How far away the ray meets each face that is turned to it, in the order in which they are drawn. */
function met(planes: Plane[], eye: Pos, ray: Pos): number[] {
  const distances: number[] = []
  for (const { corners, normal, inwards } of planes) {
    const speed = dot(ray, normal)
    if (speed >= -1e-9) continue
    const distance = dot(minus(corners[0]!, eye), normal) / speed
    const point: Pos = [eye[0] + ray[0] * distance, eye[1] + ray[1] * distance, eye[2] + ray[2] * distance]
    if (distance > 0 && inwards.every((inward, index) => dot(inward, minus(point, corners[index]!)) > 1e-7)) distances.push(distance)
  }
  return distances
}

const EYES = [0.4, 1.9, 3.5, 5.2].flatMap((yaw) => [-0.7, 0.05, 0.6, 1.3, 1.55].map((pitch) => ({ yaw, pitch })))
const RAYS = Array.from({ length: 21 }, (_, x) => Array.from({ length: 21 }, (_, y) => [x / 10.1 - 0.97, y / 10.1 - 0.96] as const)).flat()

const scenes: Record<string, { pos: Pos; faces: Faces }[]> = {
  "a cube in a cube": [{ pos: [0, 0, 0], faces: look(NESTED) }],
  "two kinds beside and above each other": [
    { pos: [0, 0, 0], faces: look(NESTED) }, { pos: [0, 1, 0], faces: look([CUBE]) },
    { pos: [1, 0, 0], faces: look([CUBE]) }, { pos: [1, 1, 0], faces: look(NESTED) }, { pos: [0, 0, 1], faces: look(NESTED) },
  ],
  "equal blocks without the sides between them": [
    { pos: [0, 0, 0], faces: look(NESTED, { east: true }) }, { pos: [1, 0, 0], faces: look(NESTED, { west: true }) },
  ],
  "panes with arms": [{ pos: [0, 0, 0], faces: look(CROSS) }, { pos: [1, 0, 0], faces: look(NESTED) }, { pos: [0, 0, 1], faces: look(CROSS) }],
  "across the border of two sections": [-1, 0, 1].flatMap((x) => [15, 16].map((y) => ({ pos: [x, y, -1] as Pos, faces: look(NESTED) }))),
}

test.each(Object.keys(scenes))("%s: from everywhere, what is behind is drawn first", (name) => {
  const blocks = scenes[name]!
  const camera = new Camera()
  const [min, max] = [Math.min, Math.max].map((pick) => [0, 1, 2].map((axis) => pick(...blocks.map(({ pos }) => pos[axis]!))) as Pos)
  camera.frame({ min: min!, max: max!.map((value) => value + 1) as Pos }, 1, 0)
  const wrong: string[] = []
  let several = 0
  for (const { yaw, pitch } of EYES) {
    Object.assign(camera, { yaw, pitch })
    const eye = [...camera.position()] as Pos
    const planes = planesOf(drawn(blocks, eye))
    for (const [x, y] of RAYS) {
      const distances = met(planes, eye, [...camera.ray(x, y, 1)] as Pos)
      several += distances.length > 1 ? 1 : 0
      if (distances.some((distance, index) => index > 0 && distance > distances[index - 1]! + 1e-4)) wrong.push(`yaw ${yaw}, pitch ${pitch}: ${distances}`)
    }
  }
  expect(wrong).toEqual([])
  expect(several).toBeGreaterThan(300)
})

test("the camera may stand between the blocks", () => {
  const cells = [-2, -1, 0, 1, 2].map((x) => ({ pos: [x, 0, 0] as Pos }))
  expect(farToNear(cells, [0, 0, 0]).map(({ pos }) => Math.abs(pos[0]))).toEqual([2, 2, 1, 1, 0])
})

test("faces that go through each other are all drawn once", () => {
  const faces = boxFaces([box([0, 0, 0], [10, 10, 10]), box([5, 5, 5], [16, 16, 16])], [0, 0, 1, 1], {})
  const places = (all: Faces) => Array.from({ length: all.length / QUAD }, (_, quad) => all.subarray(quad * QUAD, (quad + 1) * QUAD).join()).sort()
  expect(places(insideOut(faces))).toEqual(places(faces))
})

test("a face that uses a part of a half transparent texture lets something through", () => {
  const water: Region = [0.25, 0.5, 0.5, 0.75]
  const isSeeThrough = (limit: Region | undefined) => isWithin(limit, [[0, 0, 0.125, 0.125], water])
  expect([water, [0.25, 0.5, 0.375, 0.625], [0.3, 0.5, 0.5, 0.75]].map((limit) => isSeeThrough(limit as Region))).toEqual([true, true, true])
  expect([undefined, [0.5, 0.5, 0.75, 0.75], [0, 0, 0.25, 0.25]].map((limit) => isSeeThrough(limit as Region | undefined))).toEqual([false, false, false])
})
