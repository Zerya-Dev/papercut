import type { PlacedFeature } from "../../../src/worldgen/generator.ts"
import type { Rgb } from "../scene/faces.ts"
import type { Store } from "../state.ts"
import { h, render } from "../ui/dom.ts"
import { count } from "../ui/words.ts"
import { short } from "./list.ts"
import { differencesOf, type OpenedTerrain, type Place, placesOf, STAGES, type Stage, type Volume } from "./model.ts"
import { colorsOf, comparedVolume } from "./shown.ts"
import type { TerrainState } from "./state.ts"

const MOST_PLACES = 200
const FEATURES_AROUND = 6
const STAGE_NAMES: Record<Stage, string> = { before: "Before it", after: "After it", finished: "Finished" }

/** What is behind the pictures: the first wrong feature, the places that differ, and the biomes. */
export function terrainDetails(store: Store<TerrainState>, goTo: (place: number) => void): HTMLElement {
  const element = h("div", { class: "details" })
  store.listen((state, changed) => {
    const { opened } = state
    if (!opened || !changed("opened", "layer", "stage", "place")) return
    const volume = comparedVolume(state, opened)
    render(element,
      state.layer === "features" && opened.wrong && firstWrong(opened, state.stage, (stage) => store.set({ stage, place: 0 })),
      volume && places(volume, opened.names, state.place, goTo),
      volume && state.layer === "noise-biomes" && biomes(volume, opened.names),
      h("section", {}, h("h2", {}, "Compare it again"), h("pre", { class: "command" }, opened.saved.again),
        h("button", { "data-key": "copy", onclick: () => void navigator.clipboard.writeText(opened.saved.again) }, "Copy")))
  })
  return element
}

function firstWrong({ wrong, saved }: OpenedTerrain, stage: Stage, show: (stage: Stage) => void): Node {
  const { index, expected, actual } = wrong!
  const [right, tested] = saved.sides
  const feature = (expected ?? actual)!
  const isSame = expected && actual && [expected, actual].map(({ feature, chunk, step, index }) => [feature, chunk, step, index].join()).every((each, _, all) => each === all[0])
  const line = (side: string, placed: PlacedFeature | undefined) => [h("dt", {}, side), h("dd", {}, !placed ? "no feature" : isSame ? `changes ${count(placed.changed, "block")}` : `${short(placed.feature)} in chunk ${placed.chunk.join(" ")}`)]
  const lists = saved.placing!.expected.slice(Math.max(0, index - FEATURES_AROUND), index + FEATURES_AROUND)
  return h("section", { class: "wrong-feature" },
    h("h2", {}, "First wrong feature"),
    h("p", { class: "feature-name" }, short(feature.feature)),
    h("p", { class: "note" }, `Number ${index + 1} of ${saved.placing!.expected.length}, for chunk ${feature.chunk.join(" ")}, step ${feature.step}, index ${feature.index}`),
    h("dl", {}, line(right.name, expected), line(tested.name, actual)),
    h("div", { class: "switch", role: "group", "aria-label": "Which moment to show" },
      STAGES.map((each) => h("button", { "data-key": `stage ${each}`, "aria-pressed": String(each === stage), onclick: () => show(each) }, STAGE_NAMES[each]))),
    h("details", { "data-key": "order" }, h("summary", {}, "Features before and after it"),
      h("ol", { start: Math.max(0, index - FEATURES_AROUND) + 1 }, lists.map((placed) => h("li", { class: placed === expected ? "here" : "" }, short(placed.feature), h("small", {}, ` ${placed.changed}`))))))
}

function places(volume: Volume, names: readonly string[], chosen: number, goTo: (place: number) => void): Node {
  const all = placesOf(volume)
  const cells = all.reduce((sum, place) => sum + place.count, 0)
  const unit = volume.step > 1 ? "cell" : "block"
  return h("section", {},
    h("h2", {}, all.length ? `${count(cells, unit)} in ${count(all.length, "place")}` : "No differences here"),
    all.length > 0 && h("ul", { class: "places" }, all.slice(0, MOST_PLACES).map((place, index) =>
      h("li", {}, h("button", { "data-key": `place ${index}`, "aria-current": String(index === chosen), onclick: () => goTo(index) },
        h("span", { class: "position" }, place.pos.join(" ")), h("small", {}, count(place.count, unit)),
        describe(volume, place).map(([expected, actual]) => {
          const [right, tested] = contrasted(names[expected]!, names[actual]!)
          return h("span", { class: "pair" }, h("span", { class: "right" }, right), " → ", h("span", { class: "tested" }, tested))
        }))))),
    all.length > MOST_PLACES && h("p", { class: "note" }, `And ${count(all.length - MOST_PLACES, "smaller place")}`))
}

/** The most common pairs of a place. */
function describe(volume: Volume, { bounds }: Place): [number, number][] {
  const pairs = new Map<string, { pair: [number, number]; count: number }>()
  for (const { expected, actual, height } of differencesOf(volume, bounds)) {
    const key = `${expected} ${actual}`
    const known = pairs.get(key) ?? { pair: [expected, actual], count: 0 }
    known.count += height
    pairs.set(key, known)
  }
  return [...pairs.values()].sort((a, b) => b.count - a.count).slice(0, 3).map(({ pair }) => pair)
}

/** Properties only matter where the block is the same. */
function contrasted(right: string, tested: string): [string, string] {
  const name = (block: string) => block.replace(/\[.*/, "")
  return name(right) === name(tested) ? [right, tested] : [name(right), name(tested)]
}

function biomes(volume: Volume, names: readonly string[]): Node {
  const css = (color: Rgb) => `background: rgb(${color.map((part) => Math.round(part * 255)).join(" ")})`
  return h("section", {}, h("h2", {}, "Biomes"),
    h("ul", { class: "biomes" }, [...colorsOf(volume)].map(([value, color]) => h("li", {}, h("i", { style: css(color) }), names[value]!))))
}
