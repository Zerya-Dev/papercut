import type { Face, Pos } from "../../../src/protocol.ts"
import { keyOf, posOf, type World } from "../model/world.ts"
import { frameAt } from "./animation.ts"
import type { Bounds, Camera } from "./camera.ts"
import { type Box, CORNERS, type Faces, FLOATS, type Hidden, place, plainFaces, type Rgb } from "./faces.ts"
import type { Looks } from "./looks.ts"
import { type Cell, farToNear } from "./order.ts"

export interface Mark {
  key: string
  color: Rgb
  /** One block without it. */
  size?: Pos
}

/** The faces of some blocks and where each of them is. */
export type Placed = Parameters<typeof place>[0][number]

const VERTEX = `#version 300 es
layout(location = 0) in vec3 position;
layout(location = 1) in vec2 texturePoint;
layout(location = 2) in vec4 textureLimit;
layout(location = 3) in vec3 color;
layout(location = 4) in float light;
uniform mat4 camera;
out vec2 vTexture;
flat out vec4 vLimit;
out vec3 vColor;
void main() {
  gl_Position = camera * vec4(position, 1.0);
  vTexture = texturePoint;
  vLimit = textureLimit;
  vColor = color * light;
}`

const FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D atlas;
uniform float opacity;
in vec2 vTexture;
flat in vec4 vLimit;
in vec3 vColor;
out vec4 result;
void main() {
  vec2 halfPixel = 0.5 / vec2(textureSize(atlas, 0));
  vec4 texel = texture(atlas, clamp(vTexture, vLimit.xy + halfPixel, vLimit.zw - halfPixel));
  if (texel.a < 0.02) discard;
  result = vec4(texel.rgb * vColor, texel.a * opacity);
}`

const SECTION = 16
const SIDES: { side: Face; offset: Pos }[] = [
  { side: "up", offset: [0, 1, 0] },
  { side: "down", offset: [0, -1, 0] },
  { side: "north", offset: [0, 0, -1] },
  { side: "south", offset: [0, 0, 1] },
  { side: "west", offset: [-1, 0, 0] },
  { side: "east", offset: [1, 0, 0] },
]
const LAYOUT = [3, 2, 4, 3, 1]
const HIDDEN_MARK = 0.3

export class SceneRenderer {
  private readonly gl: WebGL2RenderingContext
  private readonly program: WebGLProgram
  private readonly uniforms: { camera: WebGLUniformLocation | null; opacity: WebGLUniformLocation | null }
  private readonly texture: WebGLTexture
  private readonly indices: WebGLBuffer
  private indexed = 0
  private readonly solid = new Map<string, Buffer>()
  private readonly seeThrough = new Map<string, SeeThrough>()
  private readonly marks: Buffer
  private readonly grid: Buffer
  private looks: Looks
  private world: World = new Map()
  /** The blocks of each part. */
  private readonly sections = new Map<string, Set<string>>()
  private gridShown: string | undefined
  private marksShown: { marks: readonly Mark[]; thickness: number } | undefined
  private tick = 0
  /** For each animation the frame that is in the texture. */
  private frames: number[] = []

  constructor(canvas: HTMLCanvasElement, looks: Looks) {
    const gl = canvas.getContext("webgl2", { antialias: true, alpha: false })
    if (!gl) throw new Error("This browser has no WebGL 2, which the scene needs.")
    this.gl = gl
    this.program = compile(gl)
    this.uniforms = { camera: gl.getUniformLocation(this.program, "camera"), opacity: gl.getUniformLocation(this.program, "opacity") }
    this.texture = gl.createTexture()
    this.indices = gl.createBuffer()
    this.marks = new Buffer(gl, this.indices)
    this.grid = new Buffer(gl, this.indices)
    this.looks = looks
    this.upload()
  }

  setLooks(looks: Looks) {
    this.looks = looks
    this.gridShown = this.marksShown = undefined
    this.upload()
    const { world } = this
    this.setWorld(new Map())
    this.setWorld(world)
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

  /** Rebuilds only the parts in which something changed. */
  setWorld(world: World) {
    const dirty = new Set<string>()
    const change = (key: string, isThere: boolean) => {
      const [x, y, z] = posOf(key)
      const section = sectionOf([x, y, z])
      const blocks = this.sections.get(section) ?? new Set()
      this.sections.set(section, blocks)
      if (isThere) blocks.add(key)
      else blocks.delete(key)
      dirty.add(section)
      for (const { offset } of SIDES) dirty.add(sectionOf([x + offset[0], y + offset[1], z + offset[2]]))
    }
    for (const [key, state] of world) if (this.world.get(key) !== state) change(key, true)
    for (const key of this.world.keys()) if (!world.has(key)) change(key, false)
    this.world = world
    for (const section of dirty) this.build(section, [...(this.sections.get(section) ?? [])].map((key) => [key, world.get(key)!]))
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
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA)
    gl.useProgram(this.program)
    gl.uniformMatrix4fv(this.uniforms.camera, false, camera.matrix(width / height))

    this.opacity(1)
    this.grid.draw()
    for (const buffer of this.solid.values()) buffer.draw()
    gl.depthMask(false)
    const eye = [...camera.position()] as Pos
    for (const section of farToNear([...this.seeThrough.values()], cellOf(eye, SECTION))) section.draw(eye)
    this.marks.draw()
    gl.disable(gl.DEPTH_TEST)
    this.opacity(HIDDEN_MARK)
    this.marks.draw()
  }

  private opacity(value: number) {
    this.gl.uniform1f(this.uniforms.opacity, value)
  }

  private build(section: string, blocks: [string, string][]) {
    const [solid, seeThrough]: [Placed[], Placed[]] = [[], []]
    for (const [key, state] of blocks) {
      const [x, y, z] = posOf(key)
      const hidden: Hidden = {}
      for (const { side, offset } of SIDES) {
        const neighbour = this.world.get(keyOf([x + offset[0], y + offset[1], z + offset[2]]))
        hidden[side] = neighbour !== undefined && this.looks.hides(neighbour, state)
      }
      const look = this.looks.faces(state, hidden)
      if (look.solid.length > 0) solid.push({ faces: look.solid, x, y, z })
      if (look.seeThrough.length > 0) seeThrough.push({ faces: look.seeThrough, x, y, z })
    }
    this.setSection(section, solid, seeThrough)
  }

  /** For worlds that are too large for `setWorld`. The section is its place in the grid of sections, such as `0 -1 3`. */
  setSection(section: string, solid: readonly Placed[], seeThrough: readonly Placed[]) {
    if (solid.length > 0) {
      const buffer = this.solid.get(section) ?? new Buffer(this.gl, this.indices)
      this.solid.set(section, buffer)
      this.fill(buffer, place(solid))
    } else {
      this.solid.get(section)?.delete()
      this.solid.delete(section)
    }
    this.seeThrough.get(section)?.delete()
    this.seeThrough.delete(section)
    if (seeThrough.length > 0) this.seeThrough.set(section, new SeeThrough(this.gl, section.split(" ").map(Number) as Pos, seeThrough))
  }

  private fill(buffer: Buffer, faces: Faces) {
    const quads = faces.length / FLOATS / CORNERS
    if (quads > this.indexed) {
      this.indexed = Math.max(quads, this.indexed * 2, 4096)
      const indices = new Uint32Array(this.indexed * 6)
      for (let quad = 0; quad < this.indexed; quad++) indices.set(trianglesOf(quad), quad * 6)
      fillIndices(this.gl, this.indices, indices)
    }
    buffer.set(faces, quads)
  }

  private upload() {
    const { gl } = this
    gl.bindTexture(gl.TEXTURE_2D, this.texture)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.looks.atlas.image)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
    this.frames = []
    this.setTick(this.tick)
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
    let offset = 0
    LAYOUT.forEach((size, location) => {
      gl.enableVertexAttribArray(location)
      gl.vertexAttribPointer(location, size, gl.FLOAT, false, FLOATS * 4, offset * 4)
      offset += size
    })
    gl.bindVertexArray(null)
  }

  set(faces: Faces, quads: number) {
    this.gl.bindBuffer(this.gl.ARRAY_BUFFER, this.vertices)
    this.gl.bufferData(this.gl.ARRAY_BUFFER, faces, this.gl.DYNAMIC_DRAW)
    this.quads = quads
  }

  draw() {
    if (this.quads === 0) return
    this.gl.bindVertexArray(this.array)
    this.gl.drawElements(this.gl.TRIANGLES, this.quads * 6, this.gl.UNSIGNED_INT, 0)
    this.gl.bindVertexArray(null)
  }

  delete() {
    this.gl.deleteBuffer(this.vertices)
    this.gl.deleteVertexArray(this.array)
  }
}

/** The see-through faces of one section. Their order depends on the block that the camera is in. */
class SeeThrough {
  readonly pos: Pos
  private readonly gl: WebGL2RenderingContext
  private readonly buffer: Buffer
  private readonly indices: WebGLBuffer
  private readonly cells: Cell[] = []
  private readonly quads: number
  private seenFrom: string | undefined

  constructor(gl: WebGL2RenderingContext, pos: Pos, blocks: Parameters<typeof place>[0]) {
    this.pos = pos
    this.gl = gl
    this.indices = gl.createBuffer()
    this.buffer = new Buffer(gl, this.indices)
    let first = 0
    for (const { faces, x, y, z } of blocks) {
      const quads = faces.length / FLOATS / CORNERS
      this.cells.push({ pos: [x, y, z], first, quads })
      first += quads
    }
    this.quads = first
    this.buffer.set(place(blocks), first)
  }

  draw(eye: Pos) {
    // From outside the section, how far away the camera is does not change the order.
    const low = this.pos.map((value) => value * SECTION)
    const cell = cellOf(eye, 1).map((value, axis) => Math.min(low[axis]! + SECTION, Math.max(low[axis]! - 1, value))) as Pos
    if (this.seenFrom !== cell.join()) {
      this.seenFrom = cell.join()
      const indices = new Uint32Array(this.quads * 6)
      let at = 0
      for (const { first, quads } of farToNear(this.cells, cell)) {
        for (let quad = first; quad < first + quads; quad++, at += 6) indices.set(trianglesOf(quad), at)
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

const trianglesOf = (quad: number): number[] => [0, 1, 2, 0, 2, 3].map((corner) => quad * CORNERS + corner)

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

const cellOf = (pos: Pos, size: number): Pos => pos.map((value) => Math.floor(value / size)) as Pos
const sectionOf = (pos: Pos): string => cellOf(pos, SECTION).join(" ")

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
