import type { mat4 } from "gl-matrix"
import type { Pos } from "../../../src/protocol.ts"
import type { Entity } from "../time/entity.ts"
import { posOf, type Timeline } from "../time/timeline.ts"
import { frameAt } from "./animation.ts"
import { Blocks, SECTION } from "./blocks.ts"
import type { Bounds, Camera } from "./camera.ts"
import { Entities, type Label } from "./entities.ts"
import { type Box, type Faces, plainFaces, type Rgb } from "./faces.ts"
import type { Looks } from "./looks.ts"
import { Mesher, meshOf, type PlacedSection, rangesFrom, type SeeThrough, type Solid } from "./mesh.ts"
import { type Cell, farToNear } from "./order.ts"
import { pack, putTriangles, QUAD_WORDS, TEXTURE_STEPS, WORDS } from "./packed.ts"
import { viewOf } from "./view.ts"

export interface Mark {
  key: string
  color: Rgb
  /** One block without it. */
  size?: Pos
}

/** How much of the red that the game lays over what is hurt. */
const HURT_RED = 0.302

const VERTEX = `#version 300 es
layout(location = 0) in vec3 position;
layout(location = 1) in vec2 texturePoint;
layout(location = 2) in vec4 textureLimit;
layout(location = 3) in vec4 color;
uniform mat4 camera;
const float STEPS = ${TEXTURE_STEPS}.0;
out vec2 vTexture;
flat out vec4 vLimit;
out vec3 vColor;
flat out float vRed;
void main() {
  gl_Position = camera * vec4(position, 1.0);
  vTexture = texturePoint / STEPS;
  vLimit = textureLimit / STEPS;
  vColor = color.rgb;
  vRed = color.a * ${HURT_RED};
}`

const FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D atlas;
uniform float opacity;
in vec2 vTexture;
flat in vec4 vLimit;
in vec3 vColor;
flat in float vRed;
out vec4 result;
void main() {
  vec2 halfPixel = 0.5 / vec2(textureSize(atlas, 0));
  vec4 texel = texture(atlas, clamp(vTexture, vLimit.xy + halfPixel, vLimit.zw - halfPixel));
  if (texel.a < 0.02) discard;
  result = vec4(mix(texel.rgb * vColor, vec3(1.0, 0.0, 0.0), vRed), texel.a * opacity);
}`

const HIDDEN_MARK = 0.3

export class SceneRenderer {
  private readonly gl: WebGL2RenderingContext
  private readonly program: WebGLProgram
  private readonly uniforms: { camera: WebGLUniformLocation | null; opacity: WebGLUniformLocation | null }
  private readonly texture: WebGLTexture
  private readonly indices: WebGLBuffer
  private indexed = 0
  private readonly parts = new Map<number, Part>()
  private readonly waiting = new Set<number>()
  private readonly marks: Buffer
  private readonly grid: Buffer
  private readonly moving: Buffer
  private looks: Looks
  private mesher: Mesher
  private entities: Entities
  private entitiesShown: readonly Entity[] = []
  /** How many textures of mobs the card has. */
  private added = 0
  private readonly blocks = new Blocks()
  private gridShown: string | undefined
  private marksShown: { marks: readonly Mark[]; thickness: number } | undefined
  private tick = 0
  /** For each animation the frame that is in the texture. */
  private frames: number[] = []

  constructor(canvas: HTMLCanvasElement, looks: Looks) {
    const gl = canvas.getContext("webgl2", { antialias: true, alpha: false, powerPreference: "high-performance" })
    if (!gl) throw new Error("This browser has no WebGL 2, which the scene needs.")
    this.gl = gl
    this.program = compile(gl)
    this.uniforms = { camera: gl.getUniformLocation(this.program, "camera"), opacity: gl.getUniformLocation(this.program, "opacity") }
    this.texture = gl.createTexture()
    this.indices = gl.createBuffer()
    this.marks = new Buffer(gl, this.indices)
    this.grid = new Buffer(gl, this.indices)
    this.moving = new Buffer(gl, this.indices)
    this.looks = looks
    this.mesher = new Mesher(looks)
    this.entities = new Entities(looks)
    this.upload()
  }

  setLooks(looks: Looks) {
    const isSame = looks === this.looks
    this.looks = looks
    this.entities = new Entities(looks)
    this.showEntities(this.entitiesShown)
    if (isSame) return
    this.mesher = new Mesher(looks)
    this.gridShown = this.marksShown = undefined
    this.upload()
    for (const part of this.parts.values()) part.delete()
    this.parts.clear()
    for (const name of this.blocks.sections.keys()) this.waiting.add(name)
  }

  /** Animated textures follow the tick that is shown, so a tick always looks the same. */
  setTick(tick: number) {
    this.tick = tick
    this.gl.bindTexture(this.gl.TEXTURE_2D, this.texture)
    this.looks.atlas.animations.forEach(({ x, y, frames, playback }, index) => {
      const frame = frameAt(playback, tick)
      if (this.frames[index] === frame) return
      this.frames[index] = frame
      this.gl.texSubImage2D(this.gl.TEXTURE_2D, 0, x, y, this.gl.RGBA, this.gl.UNSIGNED_BYTE, frames[frame]!)
    })
  }

  show(timeline: Timeline, tick: number) {
    this.blocks.show(timeline, tick)
    for (const name of this.blocks.takeChanged()) this.waiting.add(name)
  }

  /** The texts at the entities. They can change when `prepare` takes a texture. */
  get labels(): readonly Label[] {
    return this.entities.labels
  }

  showEntities(entities: readonly Entity[]) {
    if (entities.length > 0 || this.entitiesShown.length > 0) this.setWords(this.moving, this.entities.put(entities))
    this.entitiesShown = entities
  }

  /** Changes in sight are built at once, new sections until the time is over. Returns whether nothing is left to build. */
  prepare(camera: Camera, milliseconds: number, isSeenOnly = false): boolean {
    const isDressed = this.takeTextures()
    if (this.waiting.size === 0) return isDressed
    const end = performance.now() + milliseconds
    const [isSeen, eye] = [viewOf(this.matrix(camera)), eyeOf(camera)]
    const inOrder = [...this.waiting].map((name) => {
      const { pos } = this.blocks.sections.get(name)!
      const isInView = isSeen({ min: pos.map((value) => value * SECTION - 1) as Pos, max: pos.map((value) => (value + 1) * SECTION + 1) as Pos })
      const distance = Math.hypot(...pos.map((value, axis) => (value + 0.5) * SECTION - eye[axis]!))
      return { name, isInView, isUrgent: isInView && this.parts.has(name), distance }
    }).filter(({ isInView }) => isInView || !isSeenOnly)
      .sort((a, b) => Number(b.isUrgent) - Number(a.isUrgent) || Number(b.isInView) - Number(a.isInView) || a.distance - b.distance)
    for (const [index, { name, isUrgent }] of inOrder.entries()) {
      if (index > 0 && !isUrgent && performance.now() > end) return false
      this.build(name)
      this.waiting.delete(name)
    }
    return isDressed
  }

  setMarks(marks: readonly Mark[], thickness: number) {
    if (this.marksShown?.marks === marks && this.marksShown.thickness === thickness) return
    this.marksShown = { marks, thickness }
    const boxes = marks.flatMap(({ key, color, size }) => frame(posOf(key), size ?? [1, 1, 1], color, thickness))
    this.fill(this.marks, plainFaces(boxes, this.looks.atlas.tile))
  }

  setGrid({ min, max }: Bounds, color: Rgb, thickness: number) {
    const shown = JSON.stringify([min, max, color, thickness])
    if (shown === this.gridShown) return
    this.gridShown = shown
    const [x0, x1, z0, z1] = [min[0] - 1, max[0] + 1, min[2] - 1, max[2] + 1]
    const [half, top] = [thickness / 2, min[1] - 0.002]
    const line = (from: [number, number], to: [number, number]): Box => ({
      from: [from[0] - half, top - 0.001, from[1] - half],
      to: [to[0] + half, top, to[1] + half],
      color,
    })
    const boxes: Box[] = []
    for (let x = x0; x <= x1; x++) boxes.push(line([x, z0], [x, z1]))
    for (let z = z0; z <= z1; z++) boxes.push(line([x0, z], [x1, z]))
    this.fill(this.grid, plainFaces(boxes, this.looks.atlas.tile))
  }

  draw(camera: Camera, background: Rgb) {
    const { gl } = this
    const { width, height } = gl.canvas
    gl.viewport(0, 0, width, height)
    gl.clearColor(...background, 1)
    gl.depthMask(true)
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
    gl.enable(gl.DEPTH_TEST)
    gl.enable(gl.CULL_FACE)
    gl.disable(gl.BLEND)
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA)
    gl.useProgram(this.program)
    const matrix = this.matrix(camera)
    gl.uniformMatrix4fv(this.uniforms.camera, false, matrix)

    this.opacity(1)
    this.grid.draw()
    const [isSeen, eye] = [viewOf(matrix), eyeOf(camera)]
    const parts = farToNear([...this.parts.values()], eye.map((value) => Math.floor(value / SECTION)) as Pos)
    // What is near hides what is behind it, and the card need not colour that.
    for (const { solid } of parts.toReversed()) if (solid && isSeen(solid.bounds)) solid.draw(eye)
    gl.enable(gl.BLEND)
    // The layers of a mob often lie in the same place, and the last one counts.
    gl.depthFunc(gl.LEQUAL)
    this.moving.draw()
    gl.depthFunc(gl.LESS)
    gl.depthMask(false)
    for (const { seeThrough } of parts) if (seeThrough && isSeen(seeThrough.bounds)) seeThrough.draw(eye)
    this.marks.draw()
    gl.disable(gl.DEPTH_TEST)
    this.opacity(HIDDEN_MARK)
    this.marks.draw()
  }

  private matrix(camera: Camera): mat4 {
    const { width, height } = this.gl.canvas
    return camera.matrix(width / height)
  }

  private opacity(value: number) {
    this.gl.uniform1f(this.uniforms.opacity, value)
  }

  private build(name: number) {
    const section = this.blocks.sections.get(name)!
    this.setSection({ name, pos: section.pos, ...this.mesher.facesOf(this.blocks, section) })
  }

  /** For worlds that are too large for `show`. */
  setSection({ name, pos, ...faces }: PlacedSection) {
    this.removeSection(name)
    const { solid, seeThrough } = meshOf(faces)
    if (!solid && !seeThrough) return
    this.parts.set(name, new Part(pos, solid && new SolidPart(this.gl, this.indicesFor(solid.words), solid), seeThrough && new SeeThroughPart(this.gl, seeThrough)))
  }

  removeSection(name: number) {
    this.parts.get(name)?.delete()
    this.parts.delete(name)
  }

  private fill(buffer: Buffer, faces: Faces) {
    this.setWords(buffer, pack(faces, false).words)
  }

  private setWords(buffer: Buffer, words: Uint32Array) {
    this.indicesFor(words)
    buffer.set(words)
  }

  /** All quads are cut into triangles in the same way, so one list is enough. */
  private indicesFor(words: Uint32Array): WebGLBuffer {
    const quads = words.length / QUAD_WORDS
    if (quads > this.indexed) {
      this.indexed = Math.max(quads, this.indexed * 2, 4096)
      const indices = new Uint32Array(this.indexed * 6)
      putTriangles(0, this.indexed, indices, 0)
      fillIndices(this.gl, this.indices, indices)
    }
    return this.indices
  }

  private upload() {
    const { gl } = this
    gl.bindTexture(gl.TEXTURE_2D, this.texture)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.looks.atlas.image)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
    this.frames = []
    this.added = 0
    this.setTick(this.tick)
  }

  /** Textures of mobs come later than the mobs. Returns whether all of them are there. */
  private takeTextures(): boolean {
    const textures = this.looks.mobs?.textures
    if (!textures) return true
    if (this.added < textures.added.length) {
      this.gl.bindTexture(this.gl.TEXTURE_2D, this.texture)
      for (const { x, y, image } of textures.added.slice(this.added)) this.gl.texSubImage2D(this.gl.TEXTURE_2D, 0, x, y, this.gl.RGBA, this.gl.UNSIGNED_BYTE, image)
      this.added = textures.added.length
      this.showEntities(this.entitiesShown)
    }
    return !textures.isWaiting
  }
}

class Buffer {
  private readonly gl: WebGL2RenderingContext
  private readonly vertices: WebGLBuffer
  private readonly array: WebGLVertexArrayObject
  private quads = 0

  constructor(gl: WebGL2RenderingContext, indices: WebGLBuffer) {
    this.gl = gl
    this.vertices = gl.createBuffer()
    this.array = gl.createVertexArray()
    gl.bindVertexArray(this.array)
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vertices)
    const layout = [[3, gl.FLOAT, false], [2, gl.UNSIGNED_SHORT, false], [4, gl.UNSIGNED_SHORT, false], [4, gl.UNSIGNED_INT_2_10_10_10_REV, true]] as const
    let word = 0
    layout.forEach(([size, type, isShare], location) => {
      gl.enableVertexAttribArray(location)
      gl.vertexAttribPointer(location, size, type, isShare, WORDS * 4, word * 4)
      word += type === gl.FLOAT ? size : type === gl.UNSIGNED_SHORT ? size / 2 : 1
    })
    gl.bindVertexArray(null)
  }

  set(words: Uint32Array) {
    this.gl.bindBuffer(this.gl.ARRAY_BUFFER, this.vertices)
    this.gl.bufferData(this.gl.ARRAY_BUFFER, words, this.gl.DYNAMIC_DRAW)
    this.quads = words.length / QUAD_WORDS
  }

  /** `ranges` has pairs of a first quad and an amount. */
  draw(ranges: readonly number[] = [0, this.quads]) {
    if (this.quads === 0 || ranges.length === 0) return
    this.gl.bindVertexArray(this.array)
    for (let at = 0; at < ranges.length; at += 2) this.gl.drawElements(this.gl.TRIANGLES, ranges[at + 1]! * 6, this.gl.UNSIGNED_INT, ranges[at]! * 6 * 4)
    this.gl.bindVertexArray(null)
  }

  delete() {
    this.gl.deleteBuffer(this.vertices)
    this.gl.deleteVertexArray(this.array)
  }
}

class Part {
  readonly pos: Pos
  readonly solid: SolidPart | undefined
  readonly seeThrough: SeeThroughPart | undefined

  constructor(pos: Pos, solid: SolidPart | undefined, seeThrough: SeeThroughPart | undefined) {
    this.pos = pos
    this.solid = solid
    this.seeThrough = seeThrough
  }

  delete() {
    this.solid?.delete()
    this.seeThrough?.delete()
  }
}

class SolidPart {
  readonly bounds: Bounds
  private readonly buffer: Buffer
  private readonly groups: Pick<Solid, "starts" | "planes">

  constructor(gl: WebGL2RenderingContext, indices: WebGLBuffer, { words, starts, planes, min, max }: Solid) {
    this.bounds = { min, max }
    this.groups = { starts, planes }
    this.buffer = new Buffer(gl, indices)
    this.buffer.set(words)
  }

  draw(eye: Pos) {
    this.buffer.draw(rangesFrom(eye, this.groups))
  }

  delete() {
    this.buffer.delete()
  }
}

/** The see-through faces of one section. Their order depends on the block that the camera is in. */
class SeeThroughPart {
  readonly bounds: Bounds
  private readonly gl: WebGL2RenderingContext
  private readonly buffer: Buffer
  private readonly indices: WebGLBuffer
  private readonly cells: readonly Cell[]
  private readonly quads: number
  private seenFrom: Pos | undefined

  constructor(gl: WebGL2RenderingContext, { words, cells, min, max }: SeeThrough) {
    this.bounds = { min, max }
    this.gl = gl
    this.cells = cells
    this.quads = words.length / QUAD_WORDS
    this.indices = gl.createBuffer()
    this.buffer = new Buffer(gl, this.indices)
    this.buffer.set(words)
  }

  draw(eye: Pos) {
    // From outside the section, how far away the camera is does not change the order.
    const cell = eye.map((value, axis) => {
      const low = Math.floor(this.cells[0]!.pos[axis]! / SECTION) * SECTION
      return Math.min(low + SECTION, Math.max(low - 1, Math.floor(value)))
    }) as Pos
    if (!this.seenFrom || cell.some((value, axis) => value !== this.seenFrom![axis])) {
      this.seenFrom = cell
      const indices = new Uint32Array(this.quads * 6)
      let at = 0
      for (const { first, quads } of farToNear(this.cells, cell)) {
        putTriangles(first, quads, indices, at)
        at += quads * 6
      }
      fillIndices(this.gl, this.indices, indices)
    }
    this.buffer.draw()
  }

  delete() {
    this.buffer.delete()
    this.gl.deleteBuffer(this.indices)
  }
}

function fillIndices(gl: WebGL2RenderingContext, buffer: WebGLBuffer, indices: Uint32Array) {
  gl.bindVertexArray(null)
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buffer)
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.DYNAMIC_DRAW)
}

function compile(gl: WebGL2RenderingContext): WebGLProgram {
  const program = gl.createProgram()
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const shader = gl.createShader(type)!
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    gl.attachShader(program, shader)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(`The scene's shader does not compile: ${gl.getProgramInfoLog(program)}`)
  return program
}

const eyeOf = (camera: Camera): Pos => [...camera.position()] as Pos

/** The twelve edges of a box, slightly outside of it. */
function frame([x, y, z]: Pos, size: Pos, color: Rgb, thickness: number): Box[] {
  const ends = size.map((length): [number, number][] => [[-thickness, 0], [length, length + thickness]])
  const [alongX, alongY, alongZ] = size.map((length): [number, number] => [-thickness, length + thickness]) as [[number, number], [number, number], [number, number]]
  const [xs, ys, zs] = ends as [[number, number][], [number, number][], [number, number][]]
  const boxes: Box[] = []
  for (const a of [0, 1]) {
    for (const b of [0, 1]) {
      for (const [ex, ey, ez] of [[alongX, ys[a]!, zs[b]!], [xs[a]!, alongY, zs[b]!], [xs[a]!, ys[b]!, alongZ]] as const) {
        boxes.push({ from: [x + ex[0], y + ey[0], z + ez[0]], to: [x + ex[1], y + ey[1], z + ez[1]], color })
      }
    }
  }
  return boxes
}
