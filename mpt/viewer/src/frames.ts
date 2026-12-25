/** Input can come many times in a frame, and only what it asked for last is worth the work. */
export function oncePerFrame<T>(run: (last: T) => void) {
  let frame = 0
  let last: T
  const drop = () => {
    cancelAnimationFrame(frame)
    frame = 0
  }
  const flush = () => {
    if (frame === 0) return
    drop()
    run(last)
  }
  return {
    ask(value: T) {
      last = value
      frame ||= requestAnimationFrame(flush)
    },
    flush,
    drop,
  }
}

const PAINT_MS = 6
const REST_MS = 80

/** A piece of work. It returns false when it needs another frame to go on. */
export type Work = () => unknown

/** Does work that can wait: a few pieces per frame, and none while new work keeps coming. */
export class Idle {
  private frame = 0
  private timer: ReturnType<typeof setTimeout> | undefined

  /** Instead of what is left of the work before. */
  start(work: Work[], isUrgent: boolean) {
    cancelAnimationFrame(this.frame)
    clearTimeout(this.timer)
    if (work.length === 0) return
    const go = () => {
      const end = performance.now() + PAINT_MS
      do {
        if (work[0]!() === false) break
        work.shift()
      } while (work.length > 0 && performance.now() < end)
      if (work.length > 0) this.frame = requestAnimationFrame(go)
    }
    if (isUrgent) this.frame = requestAnimationFrame(go)
    else this.timer = setTimeout(go, REST_MS)
  }
}
