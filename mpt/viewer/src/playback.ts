import type { SceneActions } from "./actions.ts"
import { currentStep } from "./model/opened.ts"
import type { Step } from "./model/steps.ts"
import { MOVE, moved, wholeOf, ZOOM, zoomedAround } from "./model/range.ts"
import { jump } from "./model/world.ts"
import { type Store, stepsShown } from "./state.ts"

export interface Playback {
  actions: SceneActions
  pause(): void
}

/** Moving through the ticks of the open run. */
export function playback(store: Store, setPlayer: (player: string) => void = () => {}): Playback {
  const seekWhilePlaying = (tick: number) => {
    const { opened } = store.state
    if (opened) store.set({ tick: Math.min(Math.max(tick, 0), opened.lastTick), part: 0, step: undefined })
  }
  const pause = () => {
    if (store.state.playing) store.set({ playing: false, part: 0 })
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
      store.set({ part: Math.max(0, ((now - last) / 1000) * speed) })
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
    if (player !== undefined && player !== opened.player && opened.players.includes(player)) setPlayer(player)
    store.set({ step: id, tick: Math.min(tick, opened.lastTick), selected: key })
  }
  const actions: SceneActions = {
    setPlayer,
    openStep,
    moveStep(direction) {
      const { opened, tick, step } = store.state
      if (!opened) return
      const steps = stepsShown(store.state)
      const next = steps[steps.indexOf(currentStep(steps, tick, step)!) + direction]
      if (next) openStep(next)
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
      store.set({ playing, part: 0 })
    },
    setSpeed(speed) {
      store.set({ speed })
    },
    select(key) {
      store.set({ selected: key })
    },
    hover(key) {
      store.set({ hovered: key })
    },
    showRange(range) {
      store.set({ range })
    },
  }
  return { actions, pause }
}

/** Keys that work wherever a scene is shown. */
export function sceneKeys(store: Store, actions: SceneActions, scene: { turn(yaw: number, pitch: number): void; zoom(factor: number): void; frame(): void }): Record<string, () => void> {
  const move = (by: number) => {
    const { opened, range } = store.state
    if (opened) actions.showRange(moved(range, by * range.ticks, opened.lastTick))
  }
  const zoom = (factor: number) => {
    const { opened, range, tick } = store.state
    if (opened) actions.showRange(zoomedAround(range, factor, tick, opened.lastTick))
  }
  return {
    "[": () => move(-MOVE),
    "]": () => move(MOVE),
    "{": () => zoom(1 / ZOOM),
    "}": () => zoom(ZOOM),
    0: () => store.state.opened && actions.showRange(wholeOf(store.state.opened.lastTick)),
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
export function listenToKeys(keys: Record<string, () => void>, blocked: (key: string) => boolean) {
  addEventListener("keydown", (event) => {
    const target = event.target as HTMLElement
    if (event.ctrlKey || event.metaKey || event.altKey || blocked(event.key)) return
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
