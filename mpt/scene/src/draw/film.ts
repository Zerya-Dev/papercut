import type { Timeline } from "../time/timeline.ts"
import type { Tracks } from "../time/tracks.ts"
import { type Bounds, Camera } from "./camera.ts"
import type { Rgb } from "./faces.ts"
import { Looks } from "./looks.ts"
import { SceneRenderer } from "./renderer.ts"

// The corners of a scene are mostly empty, so the picture may cut them.
const MARGIN = -0.3
const MARK = 0.006
const BUILD_MS = 6

export type Size = Pick<HTMLCanvasElement, "width" | "height">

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

  /** Returns whether the picture is finished. If not, the next call goes on. */
  paint(target: HTMLCanvasElement, { width, height }: Size, timeline: Timeline, tracks: Tracks, tick: number, bounds: Bounds, wrong: readonly string[], colors: { ground: Rgb; wrong: Rgb }): boolean {
    if (!this.renderer) return true
    if (this.canvas.width !== width || this.canvas.height !== height) Object.assign(this.canvas, { width, height })
    this.camera.frame(bounds, width / height, MARGIN)
    this.renderer.show(timeline, tick)
    this.renderer.showEntities(tracks.at(tick))
    this.renderer.setTick(tick)
    if (!this.renderer.prepare(this.camera, BUILD_MS, true)) return false
    this.renderer.setMarks(wrong.map((key) => ({ key, color: colors.wrong })), MARK * this.camera.distance)
    this.renderer.draw(this.camera, colors.ground)
    // In the same task, because the browser clears the picture after it.
    Object.assign(target, { width, height })
    target.getContext("2d")!.drawImage(this.canvas, 0, 0)
    return true
  }
}
