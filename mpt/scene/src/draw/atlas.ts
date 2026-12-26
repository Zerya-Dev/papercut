import { type AnimationFile, type Playback, playback } from "./animation.ts"
import type { Region } from "./faces.ts"

export interface Texture {
  region: Region
  /** No pixel lets anything through. */
  opaque: boolean
  /** Some pixels are half transparent, so the block must be drawn after the others. */
  translucent: boolean
}

export interface Animation {
  x: number
  y: number
  frames: ImageData[]
  playback: Playback
}

export interface Atlas {
  image: ImageData
  animations: Animation[]
  textures: Map<string, Texture>
  /** White with a slightly darker edge. */
  tile: Region
  /** Below this row nothing is used. */
  free: number
}

const START_SIZE = 1024
const TILE_SIZE = 16
const TILE_EDGE = 214

/** An atlas without any texture, for coloured shapes. */
export function plainAtlas(): Atlas {
  const context = new OffscreenCanvas(TILE_SIZE, TILE_SIZE).getContext("2d")!
  drawTile(context, 0, 0)
  return { image: context.getImageData(0, 0, TILE_SIZE, TILE_SIZE), animations: [], textures: new Map(), tile: [0, 0, 1, 1], free: TILE_SIZE }
}

/** deepslate's own atlas cuts everything to 16x16, but chests, signs and heads use larger textures. */
export async function packTextures(files: Record<string, Uint8Array>, animated: Record<string, AnimationFile> = {}): Promise<Atlas> {
  const images = await Promise.all(Object.entries(files).map(async ([name, bytes]) => {
    const bitmap = await createImageBitmap(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: "image/png" }), { premultiplyAlpha: "none" })
    // An animated texture is a column of square frames, and starts with the first one.
    const height = /^(block|item)\//.test(name) && bitmap.height > bitmap.width ? bitmap.width : bitmap.height
    return { name, bitmap, width: bitmap.width, height }
  }))
  images.sort((a, b) => b.height - a.height || b.width - a.width || a.name.localeCompare(b.name))
  const { size, spots, tile, free } = arrange(images)

  const canvas = new OffscreenCanvas(size, size)
  const context = canvas.getContext("2d", { willReadFrequently: true })!
  drawTile(context, ...tile)
  const animations: Animation[] = []
  images.forEach(({ name, bitmap, width, height }, index) => {
    const [x, y] = spots[index]!
    context.drawImage(bitmap, 0, 0, width, height, x, y, width, height)
    const plays = animated[name] && playback(animated[name], Math.floor(bitmap.height / height))
    if (plays && plays.steps.length > 1) animations.push({ x, y, frames: framesOf(bitmap, width, height), playback: plays })
    bitmap.close()
  })
  const image = context.getImageData(0, 0, size, size)

  const region = (x: number, y: number, width: number, height: number): Region => [x / size, y / size, (x + width) / size, (y + height) / size]
  const textures = new Map(images.map(({ name, width, height }, index) => {
    const [x, y] = spots[index]!
    return [name, { region: region(x, y, width, height), ...transparency(image, x, y, width, height) }] as const
  }))
  return { image, animations, textures, tile: region(tile[0], tile[1], TILE_SIZE, TILE_SIZE), free }
}

function framesOf(bitmap: ImageBitmap, width: number, height: number): ImageData[] {
  const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d", { willReadFrequently: true })!
  context.drawImage(bitmap, 0, 0)
  return Array.from({ length: Math.floor(bitmap.height / height) }, (_, index) => context.getImageData(0, index * height, width, height))
}

function drawTile(context: OffscreenCanvasRenderingContext2D, x: number, y: number) {
  context.fillStyle = `rgb(${TILE_EDGE}, ${TILE_EDGE}, ${TILE_EDGE})`
  context.fillRect(x, y, TILE_SIZE, TILE_SIZE)
  context.fillStyle = "white"
  context.fillRect(x + 1, y + 1, TILE_SIZE - 2, TILE_SIZE - 2)
}

type Spot = [x: number, y: number]

/** Rows of falling height. */
function arrange(images: { width: number; height: number }[]): { size: number; spots: Spot[]; tile: Spot; free: number } {
  for (let size = START_SIZE; ; size *= 2) {
    const spots: Spot[] = []
    let [x, y, row] = [0, 0, 0]
    for (const { width, height } of [...images, { width: TILE_SIZE, height: TILE_SIZE }]) {
      if (x + width > size) [x, y, row] = [0, y + row, 0]
      spots.push([x, y])
      x += width
      row = Math.max(row, height)
    }
    const tile = spots.pop()!
    if (y + row <= size) return { size, spots, tile, free: y + row }
  }
}

function transparency({ data, width: stride }: ImageData, x: number, y: number, width: number, height: number) {
  let opaque = true
  let translucent = false
  for (let row = y; row < y + height; row++) {
    for (let column = x; column < x + width; column++) {
      const alpha = data[(row * stride + column) * 4 + 3]!
      if (alpha === 255) continue
      opaque = false
      if (alpha > 0) translucent = true
    }
  }
  return { opaque, translucent }
}
