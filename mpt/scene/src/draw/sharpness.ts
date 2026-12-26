const [SLOW_MS, STEP, LEAST] = [24, 0.75, 0.5]
const ENOUGH = 6

/** Draws fewer pixels while the camera moves, but only when the graphics card needs that to keep up. */
export class Sharpness {
  moving = 1
  private times: number[] = []

  took(milliseconds: number) {
    this.times.push(milliseconds)
    if (this.times.length < ENOUGH) return
    const middle = this.times.sort((a, b) => a - b)[ENOUGH / 2]!
    this.times = []
    if (middle > SLOW_MS) this.moving = Math.max(LEAST, this.moving * STEP)
  }

  forget() {
    this.moving = 1
    this.times = []
  }
}
