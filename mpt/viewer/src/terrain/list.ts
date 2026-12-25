import type { TerrainEntry } from "../../shared/terrain.ts"
import type { Store } from "../state.ts"
import { h, render } from "../ui/dom.ts"
import { ago, count, stateMark } from "../ui/words.ts"
import { LAYERS, type TerrainState } from "./state.ts"

export const short = (name: string): string => name.replace("minecraft:", "")
export const layerName = (id: string): string => LAYERS.find((layer) => layer.id === id)?.name ?? id
const words = (name: string): string => short(name).replaceAll("_", " ")

export function whatDiffers({ layer, feature, different }: TerrainEntry): string {
  if (!layer) return "The same on both sides"
  return `${feature ? words(feature) : layerName(layer)}, ${count(different, layer === "noise-biomes" ? "cell" : "block")}`
}

export const worldName = ({ dimension, preset }: TerrainEntry["world"]): string =>
  [words(dimension).replace(/^the /, ""), ...(preset === "minecraft:normal" ? [] : [words(preset)])].join(", ")

/** Every chunk that `mpt worldgen` saved. */
export function terrainList(store: Store<TerrainState>, open: (id: string) => void): HTMLElement {
  const list = h("ul", { class: "chunks" })
  store.listen(({ entries, id: chosen }, changed) => {
    if (!changed("entries", "id")) return
    render(list, entries?.map((entry) => {
      const { id, world, chunk, layer, sides, made } = entry
      return h("li", {}, h("button", { "data-key": id, "aria-current": String(id === chosen), title: `Seed ${world.seed}, ${sides.map(({ name }) => name).join(" and ")}`, onclick: () => open(id) },
        stateMark(layer ? "fail" : "pass", layer ? "Differs" : "The same"),
        h("span", { class: "chunk-name" }, h("b", {}, chunk.join(" ")), ` ${worldName(world)}`),
        h("small", { class: "chunk-time" }, ago(made)),
        h("small", { class: "chunk-what" }, whatDiffers(entry))))
    }))
  })
  return list
}
