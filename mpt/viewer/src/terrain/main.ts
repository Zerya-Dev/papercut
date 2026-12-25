import "./terrain.css"
import type { Pos } from "../../../src/protocol.ts"
import { client } from "../client.ts"
import { listenToKeys } from "../playback.ts"
import { Camera } from "../scene/camera.ts"
import { Looks } from "../scene/looks.ts"
import { Resources } from "../scene/resources.ts"
import { Store } from "../state.ts"
import { h, render } from "../ui/dom.ts"
import { fly } from "../ui/flight.ts"
import { backButton } from "../ui/header.ts"
import { texturesCard } from "../ui/notices.ts"
import { shell, showScreen } from "../ui/shell.ts"
import { count, icon } from "../ui/words.ts"
import { readTerrainAddress, writeTerrainAddress } from "./address.ts"
import { terrainDetails } from "./details.ts"
import { layerName, terrainList, whatDiffers, worldName } from "./list.ts"
import { terrainMap } from "./map.ts"
import { boundsOf, type OpenedTerrain, openTerrain, placesOf, type Volume } from "./model.ts"
import { terrainScene } from "./scene.ts"
import { comparedVolume, drawnVolume, framedBounds, highest, placeOf } from "./shown.ts"
import { type Area, LAYERS, type LayerId, type TerrainState, type TerrainView, VIEWS } from "./state.ts"

const AREA_NAMES: Record<Area, string> = { place: "Place", chunk: "Chunk", all: "3 x 3" }

const link = readTerrainAddress(location.search)
const store = new Store<TerrainState>({
  entries: undefined,
  connected: true,
  id: link.id,
  opened: undefined,
  problem: undefined,
  layer: "features",
  stage: "finished",
  view: "both",
  area: "all",
  place: 0,
  cut: undefined,
  hollow: false,
  assets: undefined,
  textures: localStorage.getItem("textures") !== "off",
  consentClosed: localStorage.getItem("consent") === "closed",
})

// ---- Opening a chunk

let opening = 0
let shownFile: string | undefined

/** A link says how to look at its own chunk only. */
async function open(id: string, wanted: Partial<TerrainState> = {}) {
  const turn = ++opening
  const made = store.state.entries?.find((entry) => entry.id === id)?.made
  store.set({ id })
  try {
    const opened = openTerrain(id, await client.chunk(id))
    if (turn !== opening) return
    shownFile = `${id} ${made}`
    store.set({ opened, problem: undefined, ...firstLook(opened), ...wanted })
    frameSoon()
    void askForTextures(opened.minecraft)
  } catch (error) {
    if (turn === opening) store.set({ opened: undefined, problem: (error as Error).message })
  }
}

const differs = (volume: Volume | undefined): boolean => volume !== undefined && placesOf(volume).length > 0

/** Straight to the cause, or to the whole when there is none. */
function firstLook({ layers, wrong }: OpenedTerrain): Pick<TerrainState, "layer" | "stage" | "area" | "place" | "cut" | "hollow"> {
  const there = LAYERS.filter(({ id }) => layers.has(id)).map(({ id }) => id)
  const layer = there.find((id) => differs(layers.get(id)))
  const stage = wrong && differs(wrong.stages.after) ? "after" : "finished"
  return { layer: layer ?? there.at(-1) ?? "terrain", stage, place: 0, cut: undefined, ...(layer ? { area: "place", hollow: true } : { area: "all", hollow: false }) }
}

async function refresh() {
  const entries = await client.terrain()
  store.set({ entries })
  const { id } = store.state
  const entry = entries.find((entry) => entry.id === id)
  if (entry && shownFile !== `${id} ${entry.made}`) await open(entry.id, entry.id === link.id && !shownFile ? link : {})
  else if (id === undefined && entries[0]) await open(entries[0].id)
  else if (id !== undefined && !entry) store.set({ opened: undefined, problem: "This chunk is not in the folder any more. It may have been deleted, or the link comes from another computer." })
}

// ---- Textures

let resources: Resources | undefined
let version: string | undefined

async function askForTextures(wanted: string) {
  if (version === wanted) return
  version = wanted
  resources = undefined
  dress()
  const assets = await client.assets(wanted)
  if (version !== wanted) return
  store.set({ assets })
  if (assets.state === "ready") await loadTextures(wanted)
}

async function loadTextures(wanted: string) {
  const loaded = await Resources.load(await client.assetPack(wanted))
  if (version !== wanted) return
  resources = loaded
  dress()
}

let worn: Resources | undefined

function dress() {
  const next = store.state.textures ? resources : undefined
  if (next === worn) return
  worn = next
  for (const scene of scenes) scene.setLooks(new Looks(next))
}

// ---- What a person can do

const setLayer = (layer: LayerId) => {
  const { opened, area } = store.state
  const volume = opened?.layers.get(layer)
  if (!volume) return
  store.set({ layer, place: 0, ...(area === "place" && !differs(volume) && { area: "all", hollow: false }) })
  if (area === "place" || !isMoved) frameSoon()
}
const setView = (view: TerrainView) => store.set({ view })
const setArea = (area: Area) => {
  store.set({ area, hollow: area === "place", cut: undefined })
  frameSoon()
}
const goTo = (place: number) => {
  store.set({ place, area: "place", hollow: true, cut: undefined })
  if (!camera.isFlying) return frameSoon()
  const { min, max } = framedBounds(store.state, store.state.opened!)!
  flying.drift(min.map((low, axis) => (low + max[axis]!) / 2 - camera.target[axis]!) as Pos)
}
const nextPlace = (direction: 1 | -1) => {
  const { state } = store
  const volume = state.opened && comparedVolume(state, state.opened)
  const amount = volume ? placesOf(volume).length : 0
  if (amount > 0) goTo((state.place + direction + amount) % amount)
}
const nextChunk = (direction: 1 | -1) => {
  const { entries = [], id } = store.state
  const next = entries[entries.findIndex((entry) => entry.id === id) + direction]
  if (next) void open(next.id)
}
const goToFirst = () => {
  const { opened } = store.state
  if (!opened) return
  store.set(firstLook(opened))
  frameSoon()
}
const textureActions = {
  downloadTextures: () => void (version && client.downloadAssets(version).catch(report)),
  setTextures(textures: boolean) {
    localStorage.setItem("textures", textures ? "on" : "off")
    store.set({ textures })
  },
  closeConsent(closed: boolean) {
    localStorage.setItem("consent", closed ? "closed" : "open")
    store.set({ consentClosed: closed })
  },
}

function toggleTheme() {
  const theme = document.documentElement.dataset.theme === "light" ? "dark" : "light"
  localStorage.setItem("theme", theme)
  document.documentElement.dataset.theme = theme
  for (const scene of scenes) scene.themeChanged()
}

function report(error: unknown) {
  message.textContent = `Request failed: ${(error as Error).message}`
  message.hidden = false
  setTimeout(() => (message.hidden = true), 6000)
}

// ---- Page

if (localStorage.getItem("theme") === "light") document.documentElement.dataset.theme = "light"

const message = h("p", { class: "message", role: "alert", hidden: true })
const offline = h("p", { class: "message", role: "status", hidden: true }, "Lost connection to the viewer. Run mpt view again, and this page reconnects automatically.")
const camera = new Camera()
const moved = () => void (isMoved = true)
const scenes = [terrainScene(store, camera, 0, moved), terrainScene(store, camera, 1, moved)] as const
const legend = h("ul", { class: "legend", "aria-label": "Marked blocks" }, h("li", { class: "missing" }, "Missing"), h("li", { class: "differs" }, "Too much"), h("li", { class: "changed" }, "Another block"))
const pair = h("div", { class: "pair-of-scenes" }, scenes.map(({ element }) => element), legend)
const header = h("header", { class: "terrain-header" })
const layerBar = h("div", { class: "layers", role: "group", "aria-label": "Layer" })
const tools = h("div", { class: "terrain-tools" })
const cut = h("input", { type: "range", "aria-label": "Highest block that is shown" })
const cutHeight = h("output", {})
const cutTool = h("label", { class: "cut", title: "Leave out everything above" }, "Height", cut, cutHeight)
const texturesChoice = texturesCard(store, textureActions, (version) => `Block models and textures of Minecraft ${version} can be downloaded from Mojang's servers into your cache folder, about 43 MB.`)
const empty = h("section", { class: "empty" })
const stage = h("div", { class: "terrain-view" }, header, layerBar, h("div", { class: "terrain-bar" }, tools, cutTool, texturesChoice), pair, h("aside", { class: "terrain-side" }, terrainMap(store), terrainDetails(store, goTo)))
const side = h("aside", {}, h("header", { class: "side-bar" }, h("h1", {}, "Generated chunks"), h("a", { href: "/", class: "to-page" }, "Tests")), terrainList(store, (id) => void open(id)))

cut.addEventListener("input", () => {
  const { opened } = store.state
  const volume = opened && drawnVolume(store.state, opened)
  if (volume) store.set({ cut: Number(cut.value) >= highest(volume, opened) ? undefined : Number(cut.value) })
})

/** Somebody turned or moved the camera since it last took everything in. */
let isMoved = false
let framing = 0
/** After the listeners, which decide what is in sight. */
function frameSoon() {
  cancelAnimationFrame(framing)
  framing = requestAnimationFrame(frame)
}
function frame() {
  const { state } = store
  const bounds = state.opened && framedBounds(state, state.opened)
  const canvas = scenes.find(({ element }) => !element.hidden)?.element
  if (!bounds || !canvas?.clientWidth || camera.isFlying) return
  isMoved = false
  camera.frame(bounds, canvas.clientWidth / Math.max(canvas.clientHeight, 1), 0)
  redraw()
}
const redraw = () => camera.viewers.forEach((viewer) => viewer())

const flying = fly({ element: pair, camera, redraw }, stage, {
  isReady: () => store.state.opened !== undefined,
  hints: () => ["E for the other side", "N for the next place", "1 to 5 for layers"],
  keys: {
    KeyE: () => nextView(),
    KeyN: () => nextPlace(1),
    ...Object.fromEntries(LAYERS.map(({ id }, index) => [`Digit${index + 1}`, () => setLayer(id)])),
  },
})

/** Without the two next to each other, so that a difference blinks in one spot. */
const nextView = () => setView(store.state.view === "right" ? "tested" : "right")

document.body.append(...shell(side, h("main", {}, empty, stage)), message, offline)

store.listen((state, changed) => {
  offline.hidden = state.connected
  const { opened, entries, problem } = state
  if (changed("opened", "problem", "entries")) {
    stage.hidden = !opened
    empty.hidden = opened !== undefined
    showScreen(opened ? "detail" : "tests")
    render(empty, !entries ? h("p", { class: "note" }, "Loading") : problem ? h("div", {}, h("h2", {}, "This chunk cannot be shown"), h("p", {}, problem)) : !entries.length && h("div", {},
      h("h2", {}, "No chunks yet"), h("p", {}, "Compare two generators with mpt worldgen live. Every chunk that differs appears here."),
      h("p", { class: "note" }, "To look at one of your choice: mpt worldgen show --seed 42 --chunk 0,0")))
  }
  if (changed("textures")) dress()
  if (!opened) return
  history.replaceState(null, "", writeTerrainAddress(state))
  if (changed("opened", "entries")) render(header, title(state, opened))
  if (changed("opened", "layer")) render(layerBar, layerButtons(state, opened))
  render(tools, toolButtons(state, opened))
  const volume = drawnVolume(state, opened)
  cutTool.hidden = !volume || state.area === "place"
  if (volume && changed("opened", "layer", "stage", "cut", "area")) {
    const top = highest(volume, opened)
    cut.min = String(boundsOf(volume).min[1] + 1)
    cut.max = String(top)
    cut.value = String(state.cut ?? top)
    cutHeight.textContent = String(state.cut ?? top)
  }
  const compared = comparedVolume(state, opened)
  legend.hidden = !differs(compared)
})

function title({ entries }: TerrainState, { id, saved: { world, chunk, sides } }: OpenedTerrain): Node[] {
  const entry = entries?.find((entry) => entry.id === id)
  return [
    backButton(() => showScreen("tests")),
    h("h1", {}, `Chunk ${chunk.join(" ")}`),
    h("span", { class: "note" }, `${worldName(world)}, seed `, h("code", {}, world.seed)),
    ...(entry?.layer ? [h("p", { class: "text failed", title: `${sides[1].name} is not like ${sides[0].name}` }, entry.feature ? `First cause: ${whatDiffers(entry)}` : `First cause: ${layerName(entry.layer)}`),
      h("button", { "data-key": "first", title: "Go to the first cause (X)", onclick: goToFirst }, "Go there")] : [h("p", { class: "text same" }, "The same on both sides")]),
  ]
}

function layerButtons({ layer }: TerrainState, { layers }: OpenedTerrain): Node[] {
  return LAYERS.filter(({ id }) => layers.has(id)).map(({ id, name, about }) => {
    const places = placesOf(layers.get(id)!)
    const cells = places.reduce((sum, place) => sum + place.count, 0)
    return h("button", { "data-key": id, "aria-pressed": String(layer === id), class: cells ? "wrong" : "same", title: `${about} (${LAYERS.findIndex((each) => each.id === id) + 1})`, onclick: () => setLayer(id) },
      h("b", {}, name), h("small", {}, cells ? `${count(cells, id === "noise-biomes" ? "cell" : "block")} differ` : "the same"))
  })
}

function toolButtons(state: TerrainState, opened: OpenedTerrain): Node[] {
  const { view, area, hollow, place } = state
  const [right, tested] = opened.saved.sides
  const names: Record<TerrainView, string> = { both: "Both", right: right.name, tested: tested.name, differences: "Differences" }
  const compared = comparedVolume(state, opened)
  const places = compared ? placesOf(compared).length : 0
  const group = (label: string, ...buttons: Node[]) => h("div", { class: "switch", role: "group", "aria-label": label }, buttons)
  return [
    group("Which side to show", ...VIEWS.filter((each) => each !== "differences" || (places > 0 && state.layer !== "noise-biomes")).map((each) =>
      h("button", { "data-key": `view ${each}`, "aria-pressed": String(view === each), title: each === "right" || each === "tested" ? "Switch (E)" : "", onclick: () => setView(each) }, names[each]))),
    group("How much to show", ...(["place", "chunk", "all"] as const).filter((each) => each !== "place" || places > 0).map((each) =>
      h("button", { "data-key": `area ${each}`, "aria-pressed": String(area === each), onclick: () => setArea(each) }, AREA_NAMES[each]))),
    h("button", { "data-key": "hollow", "aria-pressed": String(hollow), title: "See into caves from outside (H)", onclick: () => store.set({ hollow: !store.state.hollow }) }, "Hollow"),
    ...(places > 0 && placeOf(state, opened) ? [h("div", { class: "row walk" },
      h("button", { "data-key": "previous", title: "Previous place (P)", "aria-label": "Previous place", onclick: () => nextPlace(-1) }, icon("previous")),
      h("span", {}, `${place + 1} of ${places}`),
      h("button", { "data-key": "next", title: "Next place (N)", "aria-label": "Next place", onclick: () => nextPlace(1) }, icon("next")))] : []),
  ]
}

listenToKeys({
  ...Object.fromEntries(LAYERS.map(({ id }, index) => [index + 1, () => setLayer(id)])),
  e: nextView,
  d: () => setView(store.state.view === "differences" ? "both" : "differences"),
  h: () => store.set({ hollow: !store.state.hollow }),
  n: () => nextPlace(1),
  p: () => nextPlace(-1),
  j: () => nextChunk(1),
  k: () => nextChunk(-1),
  x: goToFirst,
  f: frame,
  v: () => flying.toggle(),
  b: () => textureActions.setTextures(!store.state.textures),
  t: toggleTheme,
}, () => false)

client.listen((event) => {
  if (event.kind === "terrain") void refresh().catch(report)
  if (event.kind !== "assets" || event.version !== version) return
  store.set({ assets: event.status })
  if (event.status.state === "ready") void loadTextures(event.version)
}, (connected) => {
  store.set({ connected })
  if (connected) void refresh().catch(report)
})
