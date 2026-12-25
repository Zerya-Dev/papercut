import type { Timeline } from "../model/world.ts"
import { type Bounds, Camera } from "./camera.ts"
import type { Rgb } from "./faces.ts"
import { Looks } from "./looks.ts"
import { SceneRenderer } from "./renderer.ts"

// The corners of a scene are mostly empty, so the picture may cut them.
const MARGIN = -0.3
const MARK = 0.006

/** Draws small pictures of a scene, all with one graphics context. */
export class Film {
  private readonly canvas = document.createElement("canvas")
  private readonly camera = new Camera()
  private readonly renderer: SceneRenderer | undefined

  constructor() {
    try {
      this.renderer = new SceneRenderer(this.canvas, new Looks())
    } catch {
      // The scene itself tells the person what is missing.
    }
  }

  setLooks(looks: Looks) {
    this.renderer?.setLooks(looks)
  }

  paint(target: HTMLCanvasElement, timeline: Timeline, tick: number, bounds: Bounds, wrong: readonly string[], colors: { ground: Rgb; wrong: Rgb }) {
    if (!this.renderer) return
    const { width, height } = target
    if (this.canvas.width !== width || this.canvas.height !== height) Object.assign(this.canvas, { width, height })
    this.camera.frame(bounds, width / height, MARGIN)
    this.renderer.show(timeline, tick)
    this.renderer.setTick(tick)
    this.renderer.prepare(this.camera, Infinity, true)
    this.renderer.setMarks(wrong.map((key) => ({ key, color: colors.wrong })), MARK * this.camera.distance)
    this.renderer.draw(this.camera, colors.ground)
    // In the same task, because the browser clears the picture after it.
    target.getContext("2d")!.drawImage(this.canvas, 0, 0)
  }
}
