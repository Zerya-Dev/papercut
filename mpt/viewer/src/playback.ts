import type { SceneActions } from "./actions.ts"
import { currentStep } from "./model/opened.ts"
import type { Step } from "./model/steps.ts"
import { jump } from "./model/world.ts"
import type { Store } from "./state.ts"

export interface Playback {
  actions: SceneActions
  pause(): void
}

/** Moving through the ticks of the open run. */
export function playback(store: Store, setPlayer: (player: string) => void = () => {}): Playback {
  const seekWhilePlaying = (tick: number) => {
    const { opened } = store.state
    if (opened) store.set({ tick: Math.min(Math.max(tick, 0), opened.lastTick), step: undefined, before: undefined })
  }
  const pause = () => {
    if (store.state.playing) store.set({ playing: false })
  }

  let clock = 0
  let last = 0
  store.listen(({ playing, speed }, changed) => {
    if (!changed("playing", "speed")) return
    cancelAnimationFrame(clock)
    if (!playing) return
    last = performance.now()
    const beat = (now: number) => {
      const { opened, tick } = store.state
      const passed = Math.floor(((now - last) / 1000) * speed)
      if (passed > 0 && opened) {
        last += (passed * 1000) / speed
        seekWhilePlaying(tick + passed)
        if (tick + passed >= opened.lastTick) return store.set({ playing: false })
      }
      clock = requestAnimationFrame(beat)
    }
    clock = requestAnimationFrame(beat)
  })

  const seek = (tick: number) => {
    pause()
    seekWhilePlaying(tick)
  }
  const openStep = ({ id, tick, key, player }: Step) => {
    const { opened } = store.state
    if (!opened) return
    pause()
    if (player !== undefined && player !== opened.player) setPlayer(player)
    store.set({ step: id, tick: Math.min(tick, opened.lastTick), before: undefined, selected: key })
  }
  const actions: SceneActions = {
    setPlayer,
    openStep,
    moveStep(direction) {
      const { opened, tick, step } = store.state
      if (!opened) return
      const next = opened.steps[opened.steps.indexOf(currentStep(opened, tick, step)!) + direction]
      if (next) openStep(next)
    },
    showBefore(before) {
      const { tick } = store.state
      store.set({ before: before ? Math.max(0, tick - 1) : undefined })
    },
    seek,
    jump(direction) {
      const { opened, tick } = store.state
      const next = opened && jump(opened.stops, tick, direction)
      if (next !== undefined) seek(next)
    },
    play(playing) {
      const { opened, tick } = store.state
      if (!opened) return
      if (playing && tick >= opened.lastTick) seekWhilePlaying(0)
      store.set({ playing })
    },
    setSpeed(speed) {
      store.set({ speed })
    },
    setSide(side) {
      if (store.state.opened?.expected) store.set({ side })
    },
    select(key) {
      store.set({ selected: key })
    },
    hover(key) {
      store.set({ hovered: key })
    },
  }
  return { actions, pause }
}

/** Keys that work wherever a scene is shown. */
export function sceneKeys(store: Store, actions: SceneActions, scene: { turn(yaw: number, pitch: number): void; zoom(factor: number): void; frame(): void }): Record<string, () => void> {
  return {
    " ": () => actions.play(!store.state.playing),
    ArrowLeft: () => actions.seek(store.state.tick - 1),
    ArrowRight: () => actions.seek(store.state.tick + 1),
    "Shift+ArrowLeft": () => actions.jump(-1),
    "Shift+ArrowRight": () => actions.jump(1),
    Home: () => actions.seek(0),
    End: () => actions.seek(store.state.opened?.lastTick ?? 0),
    x: () => store.state.opened?.difference && actions.seek(store.state.opened.difference.tick),
    ArrowUp: () => actions.moveStep(-1),
    ArrowDown: () => actions.moveStep(1),
    c: () => actions.showBefore(store.state.before === undefined),
    e: () => actions.setSide(store.state.side === "actual" ? "expected" : "actual"),
    w: () => scene.turn(0, 1),
    s: () => scene.turn(0, -1),
    a: () => scene.turn(-1, 0),
    d: () => scene.turn(1, 0),
    "+": () => scene.zoom(0.85),
    "=": () => scene.zoom(0.85),
    "-": () => scene.zoom(1.18),
    f: () => scene.frame(),
  }
}

/** Runs the handler of a key, unless the person is typing or presses a button. */
export function listenToKeys(keys: Record<string, () => void>, blocked: () => boolean) {
  addEventListener("keydown", (event) => {
    const target = event.target as HTMLElement
    if (event.ctrlKey || event.metaKey || event.altKey || blocked()) return
    if (target.matches("input:not([type=range], [type=checkbox]), select, textarea")) {
      // The browser empties a search field with this key, and tells nobody when the field has lost the focus.
      const isFilled = target instanceof HTMLInputElement && target.type === "search" && target.value !== ""
      if (event.key === "Escape" && !isFilled) target.blur()
      return
    }
    // Space on a focused button must press that button.
    if (event.key === " " && target.closest("button, summary, input")) return
    const arrow = event.key.startsWith("Arrow")
    const handler = keys[arrow && event.shiftKey ? `Shift+${event.key}` : event.key.length === 1 ? event.key.toLowerCase() : event.key]
    if (!handler) return
    event.preventDefault()
    handler()
  })
}
