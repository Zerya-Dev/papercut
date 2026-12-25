import type { Pos } from "../../../src/protocol.ts"
import type { SceneActions } from "../actions.ts"
import type { Camera } from "../scene/camera.ts"
import { FLIGHT_KEYS, glide, heading, nextSpeed, START_SPEED } from "../model/flight.ts"
import type { Store } from "../state.ts"
import { h, render } from "./dom.ts"
import type { SceneView } from "./scene.ts"
import { icon } from "./words.ts"

const TURN = 0.0022
/** Some browsers report a jump of the mouse when they catch it. */
const WIDEST_MOVE = 300
const LONGEST_FRAME = 0.1

interface Flown {
  /** Where the mouse steers. */
  element: HTMLElement
  camera: Camera
  redraw(): void
}

export interface Flight {
  toggle(): void
  leave(): void
  showHint(): void
  /** The camera catches up with this way by itself. */
  drift(way: Pos): void
}

interface FlightOptions {
  isReady(): boolean
  /** What else the keys do, by the code of the key. */
  keys: Record<string, () => void>
  hints(): string[]
  started?(): void
}

/** The scene on the whole screen with a camera that flies as a spectator does. `stage` is what stays in view. */
export function fly(scene: Flown, stage: HTMLElement, options: FlightOptions): Flight {
  const { camera } = scene
  const hint = h("p", { class: "fly-hint", hidden: true })
  const button = h("button", { class: "fly", title: "Full screen (V)", "aria-label": "Full screen", onclick: () => toggle() }, icon("fullscreen"))
  const held = new Set<string>()
  let clock = 0
  let last = 0
  let speed = START_SPEED
  let velocity: Pos = [0, 0, 0]
  /** What the camera still has to catch up with. */
  let behind: Pos = [0, 0, 0]
  /** The person lets the mouse go to use what is around the scene. */
  let isMouseFree = false
  let isMouseHeld = false

  const showHint = () => render(hint, [
    "W A S D, Space and Shift to fly", `wheel for speed: ${speed.toFixed(0)}`, ...options.hints(),
    isMouseFree ? "click to look around" : "Tab to use the mouse", "Esc to leave",
  ].map((text) => h("span", {}, text)))

  const beat = (now: number) => {
    const seconds = Math.min((now - last) / 1000, LONGEST_FRAME)
    last = now
    velocity = glide(velocity, heading(held, camera.yaw).map((way) => way * speed) as Pos, seconds)
    const caughtUp = behind.map((way) => way * (1 - Math.exp(-8 * seconds))) as Pos
    behind = behind.map((way, axis) => way - caughtUp[axis]!) as Pos
    const way = velocity.map((each, axis) => each * seconds + caughtUp[axis]!) as Pos
    if (Math.hypot(...way) > 1e-4) {
      camera.move(way)
      scene.redraw()
    }
    clock = requestAnimationFrame(beat)
  }

  const lockMouse = async () => {
    isMouseFree = false
    showHint()
    // Without the lock, for example right after the last one, dragging still turns the camera.
    await Promise.resolve(scene.element.requestPointerLock()).catch(() => {})
    if (!camera.isFlying) document.exitPointerLock()
  }

  const keys: Record<string, () => void> = {
    Escape: () => leave(),
    KeyV: () => leave(),
    ...options.keys,
    Tab: () => {
      if (isMouseFree) return void lockMouse()
      isMouseFree = true
      document.exitPointerLock()
      showHint()
    },
  }

  /** Before all other keys of the page, because R would run the test and W would turn the scene. */
  const onKey = (event: KeyboardEvent) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return
    event.stopPropagation()
    if (event.type === "keyup") return void held.delete(event.code)
    if (!FLIGHT_KEYS.has(event.code) && !keys[event.code]) return
    event.preventDefault()
    if (FLIGHT_KEYS.has(event.code)) held.add(event.code)
    else keys[event.code]!()
  }
  const onMove = (event: PointerEvent) => {
    const isLooking = document.pointerLockElement === scene.element || (event.buttons === 1 && scene.element.contains(event.target as Node))
    if (!isLooking || Math.abs(event.movementX) > WIDEST_MOVE || Math.abs(event.movementY) > WIDEST_MOVE) return
    camera.look(-event.movementX * TURN, event.movementY * TURN)
    scene.redraw()
  }
  const onWheel = (event: WheelEvent) => {
    event.preventDefault()
    speed = nextSpeed(speed, -Math.sign(event.deltaY))
    showHint()
  }
  const onClick = (event: MouseEvent) => {
    if ((event.target as Element).closest("button, header")) return
    if (document.pointerLockElement !== scene.element) void lockMouse()
  }
  const onLock = () => {
    const wasHeld = isMouseHeld
    isMouseHeld = document.pointerLockElement === scene.element
    if (wasHeld && !isMouseHeld && !isMouseFree) leave()
  }
  const onScreen = () => {
    if (!document.fullscreenElement) leave()
  }
  const letGo = () => held.clear()

  const listen = (how: "addEventListener" | "removeEventListener") => {
    window[how]("keydown", onKey as EventListener, true)
    window[how]("keyup", onKey as EventListener, true)
    window[how]("blur", letGo)
    document[how]("pointermove", onMove as EventListener)
    document[how]("pointerlockchange", onLock)
    document[how]("fullscreenchange", onScreen)
    scene.element[how]("wheel", onWheel as EventListener, { passive: false })
    scene.element[how]("click", onClick as EventListener)
  }

  async function start() {
    if (camera.isFlying || !options.isReady()) return
    camera.takeOff()
    velocity = behind = [0, 0, 0]
    isMouseFree = isMouseHeld = false
    options.started?.()
    showHint()
    stage.classList.add("flying")
    hint.hidden = false
    listen("addEventListener")
    last = performance.now()
    clock = requestAnimationFrame(beat)
    // A browser that refuses still shows the scene in the whole window. The change of the screen would take the mouse away.
    await stage.requestFullscreen({ navigationUI: "hide" }).catch(() => {})
    if (!camera.isFlying) return void (document.fullscreenElement && document.exitFullscreen())
    await lockMouse()
  }

  function leave() {
    if (!camera.isFlying) return
    cancelAnimationFrame(clock)
    listen("removeEventListener")
    letGo()
    camera.land()
    stage.classList.remove("flying")
    hint.hidden = true
    if (document.pointerLockElement) document.exitPointerLock()
    if (document.fullscreenElement) void document.exitFullscreen()
    scene.redraw()
  }

  const toggle = () => (camera.isFlying ? leave() : void start())

  scene.element.append(button, hint)
  return { toggle, leave, showHint, drift: (way) => (behind = behind.map((each, axis) => each + way[axis]!) as Pos) }
}

/** Flying through the scenes of a test in `surface`, with the timeline below. */
export function flight(store: Store, actions: SceneActions, scene: SceneView, surface: HTMLElement, stage: HTMLElement): Flight {
  let isFollowing = false
  let followed: Pos | undefined
  const play = () => actions.play(!store.state.playing)
  const flying = fly({ element: surface, camera: scene.camera, redraw: scene.redraw }, stage, {
    isReady: () => store.state.opened !== undefined && !stage.classList.contains("no-scene"),
    started: () => (isFollowing = false),
    hints: () => ["P to play", "arrows for ticks and changes", ...(scene.middle(store.state.tick) ? [`F to ${isFollowing ? "stay here" : "follow the machine"}`] : [])],
    keys: {
      KeyP: play,
      Enter: play,
      ArrowLeft: () => actions.seek(store.state.tick - 1),
      ArrowRight: () => actions.seek(store.state.tick + 1),
      ArrowUp: () => actions.jump(1),
      ArrowDown: () => actions.jump(-1),
      Home: () => actions.seek(0),
      End: () => actions.seek(store.state.opened?.lastTick ?? 0),
      KeyF() {
        const middle = scene.middle(store.state.tick)
        if (!middle) return
        isFollowing = !isFollowing
        followed = middle
        flying.showHint()
      },
    },
  })
  store.listen(({ opened, tick }, changed) => {
    if (!scene.camera.isFlying) return
    if (!opened) return flying.leave()
    if (!isFollowing || !changed("tick")) return
    const middle = scene.middle(tick)
    if (middle && followed) flying.drift(middle.map((value, axis) => value - followed![axis]!) as Pos)
    followed = middle
  })
  return flying
}
