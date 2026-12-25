import { writeFileSync } from "node:fs"
import { gunzipSync } from "node:zlib"
import { Failure } from "../failure.ts"
import { controlsOf, trialsOn } from "../schematic/controls.ts"
import { loadMachine } from "../schematic/load.ts"
import { DOOR } from "./door.ts"
import { type Extras, litematica, sponge, structure } from "./schematics.ts"

// A program of its own, so that a test can give it little memory: reads one file, or many that are damaged at random.
const [path, seed, rounds] = process.argv.slice(2) as [string, string?, string?]

function read(): string {
  try {
    const { blocks } = loadMachine(path)
    const trialOf = trialsOn(blocks)
    for (const control of controlsOf(blocks).slice(0, 10)) trialOf(control)
    return "fine"
  } catch (error) {
    if (error instanceof Failure && error.outcome === "setup-failed") return error.message
    throw error
  }
}

function random(state: number): (below: number) => number {
  return (below) => {
    state = (state + 0x6d2b79f5) | 0
    let mixed = Math.imul(state ^ (state >>> 15), state | 1)
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61)
    return ((mixed ^ (mixed >>> 14)) >>> 0) % below
  }
}

const LARGE = [-1, -2, 0x7fffffff, -0x80000000, 0x7ff80000, 0x7ff00000, 0x00ffffff, 0x0000ffff, 0x01000000, 30_000_000, 100_000]

function damage(whole: Buffer, below: (limit: number) => number): Buffer {
  const bytes = Buffer.from(whole)
  for (let count = 1 + below(4); count > 0; count--) {
    const at = below(bytes.length - 8)
    if (below(2)) bytes[at] = below(256)
    else bytes.writeInt32BE(below(4) ? LARGE[below(LARGE.length)]! : below(2 ** 32) | 0, at)
  }
  const cut = below(bytes.length)
  return below(8) ? bytes : Buffer.concat([bytes.subarray(0, cut), bytes.subarray(cut + below(20))])
}

/** CPU time in milliseconds, because a busy machine only makes the clock run on. */
function cpuMs(): number {
  const { user, system } = process.cpuUsage()
  return (user + system) / 1000
}

let message = ""
let slowest = 0
let fine = 0
if (rounds === undefined) message = read()
else {
  const extras: Extras = { stored: { "0 1 1": { id: "chest", values: { Items: [{ id: "stone" }] } } }, entities: ["cow"] }
  const formats = [sponge(2, DOOR, extras), sponge(3, DOOR, extras), litematica([DOOR, { "9 0 0": "stone" }], extras, "high"), structure(DOOR, extras), structure(DOOR, extras, true)]
  const below = random(Number(seed))
  for (const whole of formats.map((bytes) => gunzipSync(bytes))) {
    for (let round = 0; round < Number(rounds); round++) {
      writeFileSync(path, damage(whole, below))
      const start = cpuMs()
      if (read() === "fine") fine++
      slowest = Math.max(slowest, cpuMs() - start)
    }
  }
}
console.log(JSON.stringify({ message, fine, slowest, cpuMs: cpuMs(), megabytes: process.resourceUsage().maxRSS / 1024 }))
