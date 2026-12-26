import type { Atlas } from "./atlas.ts"
import type { Region } from "./faces.ts"

export interface Added {
  x: number
  y: number
  image: ImageData
}

/** Puts the textures of mobs into the free part of an atlas, each when it is first needed. */
export class MobTextures {
  /** In the order in which they came, so that a graphics card can take what it does not have yet. */
  readonly added: Added[] = []
  private readonly regions = new Map<string, Region | undefined>()
  private readonly atlas: Atlas
  private readonly read: (name: string) => Uint8Array | undefined
  private waiting = 0
  private x = 0
  private y: number
  private row = 0

  constructor(atlas: Atlas, read: (name: string) => Uint8Array | undefined) {
    this.atlas = atlas
    this.read = read
    this.y = atlas.free
  }

  get isWaiting(): boolean {
    return this.waiting > 0
  }

  /** Nothing while it is on its way. Asking again is enough. */
  region(name: string): Region | undefined {
    if (!this.regions.has(name)) {
      this.regions.set(name, undefined)
      const bytes = this.read(name)
      if (bytes) void this.add(name, bytes)
      else console.error(`no texture ${name}`)
    }
    return this.regions.get(name)
  }

  private async add(name: string, bytes: Uint8Array) {
    this.waiting++
    try {
      const bitmap = await createImageBitmap(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: "image/png" }), { premultiplyAlpha: "none" })
      const { width, height } = bitmap
      const [x, y] = this.spot(width, height)
      const context = new OffscreenCanvas(width, height).getContext("2d", { willReadFrequently: true })!
      context.drawImage(bitmap, 0, 0)
      bitmap.close()
      this.added.push({ x, y, image: context.getImageData(0, 0, width, height) })
      const { width: size } = this.atlas.image
      this.regions.set(name, [x / size, y / size, (x + width) / size, (y + height) / size])
    } catch (error) {
      console.error(`the texture ${name} cannot be used`, error)
    } finally {
      this.waiting--
    }
  }

  private spot(width: number, height: number): [x: number, y: number] {
    const { width: size } = this.atlas.image
    if (this.x + width > size) [this.x, this.y, this.row] = [0, this.y + this.row, 0]
    if (this.y + height > size) throw new Error("the atlas is full")
    const spot: [number, number] = [this.x, this.y]
    this.x += width
    this.row = Math.max(this.row, height)
    return spot
  }
}
