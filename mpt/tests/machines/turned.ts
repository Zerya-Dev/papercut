import { fileURLToPath } from "node:url"
import { type Context, test } from "mpt"
import { loadMachine } from "../../src/schematic/load.ts"

export type Blocks = Record<string, string>

type Triple = [number, number, number]

interface Stand {
  name: string
  quarters: number
  shift: Triple
}

const AROUND = ["east", "south", "west", "north"]

export const [EAST, SOUTH, WEST, NORTH] = AROUND.map((name, quarters): Stand => ({ name, quarters, shift: [0, 0, 0] })) as [Stand, Stand, Stand, Stand]

/** At another position, everything that a server keeps in a hash map comes in another order. */
export const ELSEWHERE: Stand = { name: "shifted", quarters: 0, shift: [-7, 5, 9] }

/** What a player does, in the positions of a machine that is built towards the east. */
export interface Hands {
  /** Flies there in as many ticks as it takes. Whole numbers are the middle of a block. */
  go(place: string): Promise<void>
  use(pos: string, face?: string): Promise<void>
  break(pos: string): Promise<void>
  hold(item: string): Promise<void>
  step(ticks: number): Promise<void>
}

const numbers = (text: string) => text.split(" ").map(Number) as Triple

function turn([x, y, z]: Triple, { quarters, shift }: Stand): Triple {
  for (let i = 0; i < quarters; i++) [x, z] = [z === 0 ? 0 : -z, x]
  return [x + shift[0], y + shift[1], z + shift[2]]
}

const turnWord = (word: string, quarters: number) => (AROUND.includes(word) ? AROUND[(AROUND.indexOf(word) + quarters) % 4]! : word)

/** Turns values such as `facing=east`, and names such as `east=up` of a wire. */
const turnState = (state: string, { quarters }: Stand) => state.replace(/\w+(?==)|(?<==)\w+/g, (word) => turnWord(word, quarters))

export function fromFile(path: string, at: Triple = [0, 0, 0], room?: "large"): Blocks {
  const { blocks } = loadMachine(fileURLToPath(new URL(path, import.meta.url)), at, room)
  return Object.fromEntries(blocks.map(({ pos, state }) => [pos.join(" "), state]))
}

const START: Triple = [-0.5, 2, -0.5]
/** Vanilla refuses a move of more than 10 blocks in one tick. */
const LONGEST_MOVE = 9

function wayTo(target: Triple, from: Triple): Triple[] {
  const parts = Math.ceil(Math.hypot(...target.map((value, axis) => value - from[axis]!)) / LONGEST_MOVE)
  return Array.from({ length: parts }, (_, index) => target.map((value, axis) => from[axis]! + ((value - from[axis]!) * (index + 1)) / parts) as Triple)
}

export interface Setting {
  stands?: Stand[]
  blocks: Blocks
  /** Too many changes to keep, so a hash of them is checked every ten ticks. The stands after the first always do this. */
  isLarge?: boolean
  /** For a machine that flies out of the usual room. */
  room?: "large"
}

const BETWEEN_CHECKS = 10
/** Vanilla needs minutes for thousands of ticks in a large room. */
const LONG_FLIGHT = 600_000

/** One test for each stand: the direction the machine faces, or a shifted position. */
export function machine(name: string, { stands = [EAST], blocks, isLarge = false, room }: Setting, use: (hands: Hands) => Promise<void>): void {
  for (const stand of stands) {
    const isHashed = isLarge || stand !== stands[0]
    test(stands.length === 1 ? name : `${name} (${stand.name})`, room ? { room, timeout: LONG_FLIGHT } : {}, async ({ scene, player, step: stepAll, check }: Context) => {
      let place = START
      let tick = 0
      const step = async (ticks: number) => {
        if (!isHashed) return void (await stepAll(ticks))
        for (let left = ticks; left > 0; ) {
          const next = Math.min(left, BETWEEN_CHECKS - (tick % BETWEEN_CHECKS))
          await stepAll(next)
          left -= next
          tick += next
          if (tick % BETWEEN_CHECKS === 0 || left === 0) check(`after ${tick} ticks`, player.digest())
        }
      }
      const at = (pos: string) => turn(numbers(pos), stand).join(" ")
      await scene.place(Object.fromEntries(Object.entries(blocks).map(([pos, state]) => [at(pos), turnState(state, stand)])))
      await use({
        go: async (to) => {
          const target = turn(numbers(to), stand).map((value, axis) => (axis === 1 ? value : value + 0.5)) as Triple
          for (const next of wayTo(target, place)) {
            // The machine may be in the way. The scenes were recorded with players that vanilla put back.
            await player.tryMoveTo(next.join(" "))
            await step(1)
          }
          place = target
        },
        use: (pos, face = "up") => player.use(at(pos), { face: turnWord(face, stand.quarters) as "up" }),
        break: (pos) => player.break(at(pos)),
        hold: (item) => player.hold(item),
        step,
      })
    })
  }
}
