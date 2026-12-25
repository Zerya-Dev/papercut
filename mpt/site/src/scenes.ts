import { Camera, chooseDrawing, EMPTY, followStep, h, logView, Looks, markStep, type Opened, openRun, playback, render, sceneKeys, sceneView, signalsView, stateMark, stepList, Store, tabs, tapeView, texturesCard, tickPanel, verdictBar, type View, VIEWS } from "@mpt/viewer/embed"
import { type Results, resultsOf, type Test, type TestDetail } from "../shared/results.ts"
import { downloadTextures, savedTextures } from "./textures.ts"
import { dateOf, driverOf, helpOf, versionOf } from "./words.ts"

export interface Choice {
  left: string
  right: string | undefined
  tick?: number | undefined
}

export interface Scenes {
  /** From the first difference down to the tabs. */
  elements: HTMLElement[]
  /** Where the source goes. */
  source: HTMLElement
  /** After the source has changed. */
  markStep(): void
  keys: Record<string, () => void>
  show(results: Results, test: Test, detail: TestDetail, choice: Choice): void
  pause(): void
  themeChanged(): void
}

/** Two servers next to each other, in the same tick and from the same side. */
export function scenes(moved: (tick: number) => void): Scenes {
  const camera = new Camera()
  const left = pane("server", camera)
  const right = pane("with", camera)
  // The timeline belongs to the left scene, or to the right one when the left server has nothing to show.
  const lead = new Store({ ...EMPTY })
  let open: { run: Opened["run"]; id: string } | undefined
  const { actions, pause } = playback(lead, (player) => open && lead.set({ opened: openRun(open.id, open.run, player) }))
  for (const { store } of [left, right]) store.listen(({ selected }, changed) => changed("selected") && lead.set({ selected }))
  lead.listen(({ tick, selected, hovered, opened }, changed) => {
    if (!opened) return
    for (const { store } of [left, right]) {
      const last = store.state.opened?.lastTick
      if (last !== undefined) store.set({ tick: Math.min(tick, last), selected, hovered })
    }
    if (changed("tick")) moved(tick)
  })

  const setView = (view: View) => lead.set({ view })
  const source = h("div", { class: "source-view" })
  followStep(lead, source)
  const verdict = verdictBar(lead, actions)
  const steps = stepList(lead, actions)
  const panels = tabs(lead, setView, [["changes", "Changes", tickPanel(lead, actions)], ["signals", "Signals", signalsView(lead, actions)], ["source", "Source", source], ["log", "Log", logView(lead, actions)]])
  const textures = texturesOf(lead, (looks) => {
    // Each scene keeps its own copy on the graphics card.
    left.scene.setLooks(looks())
    right.scene.setLooks(looks())
    tape.setLooks(looks())
  })
  const tape = tapeView(lead, actions, textures.element)
  const stage = h("div", { class: "scenes" }, left.element, right.element)
  return {
    elements: [verdict, tape.element, steps, stage, panels],
    source,
    markStep: () => markStep(lead, source),
    keys: {
      ...sceneKeys(lead, actions, {
        turn: (yaw, pitch) => left.scene.turn(yaw, pitch),
        zoom: (factor) => left.scene.zoom(factor),
        frame: () => (left.store.state.opened ? left : right).scene.frame(),
      }),
      b: textures.toggle,
      ...Object.fromEntries(VIEWS.slice(0, 4).map((view, index) => [index + 1, () => setView(view)])),
    },
    show(results, test, detail, { left: first, right: second, tick }) {
      pause()
      left.show(results, test, detail, first, second)
      right.show(results, test, detail, second, first)
      const main = left.store.state.opened ?? right.store.state.opened
      open = main && { id: main.id, run: main.run }
      for (const part of [verdict, tape.element, steps]) part.hidden = !main
      const other = main === left.store.state.opened ? right.store.state.opened : undefined
      const [one, two] = [left.store.state.opened, right.store.state.opened]
      const isPair = one !== undefined && two !== undefined && second !== undefined
      left.store.set({ beside: isPair ? { name: second, opened: two } : undefined })
      right.store.set({ beside: isPair ? { name: first, opened: one } : undefined })
      if (main) lead.set({ opened: main, step: undefined, name: main === left.store.state.opened ? first : second, beside: other && second !== undefined ? { name: second, opened: other } : undefined, selected: main.difference?.key, tick: Math.min(tick ?? main.difference?.tick ?? main.stops[0] ?? 0, main.lastTick) })
    },
    pause,
    themeChanged() {
      left.scene.themeChanged()
      right.scene.themeChanged()
      tape.themeChanged()
    },
  }
}

/** Mojang's textures, only after the visitor agreed. We may not host them. */
function texturesOf(store: Store, dress: (looks: () => Looks) => void): { element: HTMLElement; toggle(): void } {
  let version: string | undefined
  let load: Promise<typeof import("@mpt/viewer/resources")> | undefined
  store.set({ textures: localStorage.getItem("textures") !== "off", consentClosed: localStorage.getItem("consent") !== "open" })

  const use = async (pack: Uint8Array, wanted: string) => {
    const { Resources } = await (load ??= import("@mpt/viewer/resources"))
    const resources = await Resources.load(pack)
    if (version !== wanted) return
    show = () => dress(() => new Looks(store.state.textures ? resources : undefined))
    show()
    store.set({ assets: { state: "ready", source: "downloaded" } })
  }
  let show = () => {}
  const failed = (error: unknown) => store.set({ assets: { state: "failed", message: `${(error as Error).message}.` } })

  store.listen(({ opened }, changed) => {
    const wanted = opened?.run.engine.minecraft
    if (changed("textures")) show()
    if (!wanted || wanted === version) return
    version = wanted
    show = () => dress(() => new Looks())
    show()
    store.set({ assets: { state: "missing" } })
    void savedTextures(wanted).then((pack) => pack && use(pack, wanted)).catch(failed)
  })
  const actions = {
    downloadTextures() {
      const wanted = version!
      store.set({ assets: { state: "downloading", received: 0, total: 0 } })
      downloadTextures(wanted, (received, total) => version === wanted && store.set({ assets: { state: "downloading", received, total } }))
        .then((pack) => use(pack, wanted)).catch(failed)
    },
    setTextures(textures: boolean) {
      localStorage.setItem("textures", textures ? "on" : "off")
      store.set({ textures })
    },
    closeConsent(closed: boolean) {
      localStorage.setItem("consent", closed ? "closed" : "open")
      store.set({ consentClosed: closed })
    },
  }
  return {
    element: texturesCard(store, actions, (wanted) =>
      `Your browser can load the blocks of Minecraft ${wanted} from Mojang's servers and keep them: about 6 MB, or 43 MB in some browsers. Mojang then sees your IP address.`),
    toggle: () => {
      const { assets, textures } = store.state
      const isReady = assets?.state === "ready"
      chooseDrawing(isReady, !(isReady && textures), actions)
    },
  }
}

/** What exactly was tested, and when. */
function factsOf(results: Results, name: string | undefined, found: TestDetail["runs"][number] | undefined): string {
  const server = results.servers.find((each) => each.name === name)
  if (!server || !found) return ""
  const { engineVersion, minecraft } = found.run.engine
  const version = engineVersion === "unknown" ? versionOf(server) : engineVersion
  const game = minecraft === "unknown" ? server.minecraft.join(", ") : minecraft
  return [...new Set([version, `Minecraft ${game}`, `by ${driverOf(server)}`, dateOf(found.date)])].join(", ")
}

function pane(name: "server" | "with", camera: Camera) {
  const store = new Store({ ...EMPTY })
  const { actions } = playback(store)
  const scene = sceneView(store, { ...actions, setPlayer() {} }, camera)
  const caption = h("header", {})
  const nothing = h("div", { class: "no-scene" })
  const element = h("figure", { class: "pane" }, caption, scene.element, nothing)

  function show(results: Results, test: Test, detail: TestDetail, server: string | undefined, other: string | undefined) {
    const result = (of: string | undefined) => resultsOf(test)[results.servers.findIndex(({ name }) => name === of)] ?? "not-run"
    const found = detail.runs.find((run) => run.server === server)
    const visible = found && (found.run.scene.length > 0 || found.run.operations.length > 0)
    element.hidden = server === undefined
    render(caption,
      stateMark(result(server)),
      h("select", { "data-key": name, name, "aria-label": name === "server" ? "Server" : "Compared with" },
        results.servers.filter((option) => option.name !== other).map((option) =>
          h("option", { value: option.name, selected: option.name === server }, option.name))),
      h("span", { class: "note one-line" }, factsOf(results, server, found)))
    scene.element.hidden = !visible
    nothing.hidden = Boolean(visible)
    if (!visible) {
      render(nothing, h("p", {}, found?.run.reason ?? "This test did not run on this server."), h("p", { class: "note" }, helpOf(result(server))))
      return store.set({ opened: undefined })
    }
    store.set({ opened: openRun(`${test.id} ${server}`, found.run), selected: undefined })
  }
  return { element, store, scene, show }
}
