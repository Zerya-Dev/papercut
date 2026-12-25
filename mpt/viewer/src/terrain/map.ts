import { parseBlock } from "../model/block.ts"
import { simpleShape } from "../scene/shapes.ts"
import type { Store } from "../state.ts"
import { h } from "../ui/dom.ts"
import { blockOf, isAir } from "./mesh.ts"
import { boundsOf, type OpenedTerrain, placesOf, type Volume } from "./model.ts"
import { colorsOf, comparedVolume, drawnVolume, shownBounds } from "./shown.ts"
import type { TerrainState } from "./state.ts"

const CHUNK = 16

/** The nine chunks from above, with every column that differs. A click goes to the nearest place. */
export function terrainMap(store: Store<TerrainState>): HTMLElement {
  const canvas = h("canvas", { width: 48, height: 48, role: "img", "aria-label": "The nine chunks from above. Click a red column to go there." })
  const middle = h("i", { class: "middle" })
  const frame = h("i", { class: "shown" })
  const element = h("div", { class: "map" }, canvas, middle, frame)
  const context = canvas.getContext("2d")!

  canvas.addEventListener("click", (event) => {
    const { opened } = store.state
    const volume = opened && comparedVolume(store.state, opened)
    if (!volume) return
    const { left, top, width, height } = canvas.getBoundingClientRect()
    const { min } = boundsOf(volume)
    const [x, z] = [min[0] + ((event.clientX - left) / width) * 48, min[2] + ((event.clientY - top) / height) * 48]
    const away = placesOf(volume).map(({ bounds }) => Math.hypot(x - (bounds.min[0] + bounds.max[0]) / 2, z - (bounds.min[2] + bounds.max[2]) / 2))
    const place = away.indexOf(Math.min(...away))
    if (place >= 0) store.set({ place, area: "place" })
  })

  store.listen((state, changed) => {
    const { opened } = state
    if (!opened || !changed("opened", "layer", "stage", "view", "area", "place", "cut")) return
    const drawn = drawnVolume(state, opened)
    const compared = comparedVolume(state, opened)
    if (!drawn || !compared) return
    context.putImageData(picture(state, opened, drawn, compared), 0, 0)
    const whole = boundsOf(drawn)
    const put = (box: HTMLElement, x: number, z: number, width: number, depth: number) =>
      box.setAttribute("style", [["left", x - whole.min[0]], ["top", z - whole.min[2]], ["width", width], ["height", depth]].map(([side, blocks]) => `${side}: ${(Number(blocks) / 48) * 100}%`).join("; "))
    const [x, z] = opened.saved.chunk
    put(middle, x * CHUNK, z * CHUNK, CHUNK, CHUNK)
    const { min, max } = shownBounds(state, opened)!
    frame.hidden = state.area !== "place"
    put(frame, min[0], min[2], max[0] - min[0], max[2] - min[2])
  })
  return element
}

function picture(state: TerrainState, opened: OpenedTerrain, drawn: Volume, compared: Volume): ImageData {
  const image = new ImageData(48, 48)
  const { size: [width, height, depth], from } = drawn
  const values = drawn.sides[state.view === "tested" ? 1 : 0]
  const top = Math.min(height, (state.cut ?? Infinity) - from[1])
  const biomes = state.layer === "noise-biomes" ? colorsOf(compared) : undefined
  const colors = new Map<number, readonly number[]>()
  const colorOf = (value: number) => {
    if (!colors.has(value)) colors.set(value, simpleShape(parseBlock(blockOf(opened.names[value]!))).boxes[0]?.color ?? [0.5, 0.5, 0.5])
    return colors.get(value)!
  }
  const ground = new Int16Array(width * depth)
  for (let column = 0; column < ground.length; column++) {
    let y = top - 1
    while (y >= 0 && isAir(opened.names[values[column * height + y]!]!)) y--
    ground[column] = y
  }
  const different = differentColumns(compared)
  for (let x = 0; x < width; x++) {
    for (let z = 0; z < depth; z++) {
      const column = x * depth + z
      const y = ground[column]!
      const { step, size } = compared
      const place = Math.floor(x / step) * size[2] + Math.floor(z / step)
      const biome = biomes && compared.sides[0][place * size[1] + Math.min(size[1] - 1, Math.max(0, Math.floor(y / step)))]
      const color = y < 0 ? [0, 0, 0] : biome === undefined ? colorOf(values[column * height + y]!) : biomes!.get(biome)!
      const light = 0.8 + Math.max(-0.2, Math.min(0.2, (y - (z > 0 ? ground[column - 1]! : y)) * 0.08))
      const rgb = different[place] ? [1, 0.32, 0.28] : color.map((part) => part * light)
      image.data.set([...rgb.map((part) => part * 255), 255], (z * 48 + x) * 4)
    }
  }
  return image
}

function differentColumns({ size: [width, height, depth], sides: [right, tested] }: Volume): Uint8Array {
  const columns = new Uint8Array(width * depth)
  if (right !== tested) for (let index = 0; index < right.length; index++) if (right[index] !== tested[index]) columns[Math.floor(index / height)] = 1
  return columns
}
