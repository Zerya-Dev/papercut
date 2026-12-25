import type { Context, Player } from "../run.ts"
import { test } from "../test.ts"

export interface BenchOptions<Size> {
  /** How many players are in the world. */
  players?: number
  /** A small scene to compare with vanilla tick by tick, and a large one to measure. */
  size: { test: Size; bench: Size }
}

/** What a player can do while a server runs by its own clock. Entities, windows and items need single steps. */
export type BenchPlayer = Pick<Player, "name" | "use" | "break" | "hold" | "command" | "moveTo" | "tryMoveTo" | "block" | "messages">

export interface BenchContext<Size> extends Pick<Context, "step"> {
  scene: Pick<Context["scene"], "place">
  size: Size
  players: BenchPlayer[]
  /** Plays a round once when tested, and again and again while a server is measured. A round is about a second long. */
  measure(round: () => Promise<void>): Promise<void>
}

export type BenchBody<Size> = (context: BenchContext<Size>) => Promise<void>

export interface Bench {
  name: string
  players: string[]
  size: unknown
  body: BenchBody<never>
}

const shared = globalThis as { mptBenches?: Bench[] }

/** Loads files for their benches. Their tests do not register while this runs. */
export async function collectBenches(load: () => Promise<unknown>): Promise<Bench[]> {
  const benches: Bench[] = (shared.mptBenches = [])
  try {
    await load()
    return benches
  } finally {
    delete shared.mptBenches
  }
}

export const playerNames = (count: number): string[] => ["Tester", ...Array.from({ length: count - 1 }, (_, index) => `Player${index + 2}`)]

// The beat is a ring of a torch and four repeaters: one of them changes every second tick, on every server. That tells
// from outside how many ticks there were and when. The lever beside it is there to be clicked.
const RING: [offset: string, state: string][] = [
  ["0 0 0", "stone"],
  ["1 0 0", "redstone_wall_torch[facing=east,lit=false]"],
  ["2 0 0", "repeater[facing=west]"],
  ["3 0 0", "repeater[facing=west]"],
  ["4 0 0", "redstone_wire[south=side,west=side]"],
  ["4 0 1", "redstone_wire[north=side,south=side]"],
  ["4 0 2", "redstone_wire[north=side,west=side]"],
  ["3 0 2", "repeater[facing=east]"],
  ["2 0 2", "redstone_wire[east=side,west=side]"],
  ["1 0 2", "redstone_wire[east=side,west=side]"],
  ["0 0 2", "redstone_wire[east=side,north=side]"],
  ["0 0 1", "repeater[facing=south]"],
]
const TICKING = ["1 0 0", "2 0 0", "3 0 0", "3 0 2", "0 0 1"]
export const TICKS_PER_BEAT = 2

/** A torch clock that starts when the block in its corner loses power. `mirror` turns it to the west. */
export function ring(x: number, y: number, z: number, mirror = false): Record<string, string> {
  const flip = (state: string) => state.replace(/east|west/g, (side) => (mirror ? { east: "west", west: "east" }[side]! : side))
  return Object.fromEntries(RING.flatMap(([offset, state]) => {
    const [dx, dy, dz] = offset.split(" ").map(Number) as [number, number, number]
    const at = [x + (mirror ? -dx : dx), y + dy, z + dz]
    return [[at.join(" "), flip(state)], [[at[0], y - 1, at[2]].join(" "), "stone"]]
  }))
}

const BEAT = [1, 3, -3] as const
export const BEAT_LEVER = "1 4 -3"
export const PROBE_LEVER = "-2 3 -3"
export const BEATS = TICKING.map((offset) => offset.split(" ").map((part, axis) => Number(part) + BEAT[axis]!).join(" "))
export const INSTRUMENTS: Record<string, string> = {
  ...ring(...BEAT),
  [BEAT_LEVER]: "lever[face=floor,powered=false]",
  "-2 2 -3": "stone",
  [PROBE_LEVER]: "lever[face=floor]",
}

/** On and off again: the torch of a ring lights up only after its block has lost power. */
export async function startBeat(player: BenchPlayer, step: (ticks: number) => Promise<void>): Promise<void> {
  await player.use(BEAT_LEVER)
  await step(4)
  await player.use(BEAT_LEVER)
}

/** A scene to measure. It is a test as well: speed counts only for a server that does the same as vanilla in it. */
export function bench<Size>(name: string, { players = 1, size }: BenchOptions<Size>, body: BenchBody<Size>): void {
  const names = playerNames(players)
  if (shared.mptBenches) {
    shared.mptBenches.push({ name, players: names, size: size.bench, body })
    return
  }
  test(name, { players: names, timeout: 120_000 }, async ({ scene, step, players: all, player }) => {
    await scene.place(INSTRUMENTS)
    await body({
      scene,
      step,
      size: size.test,
      players: names.map((name) => all[name]!),
      measure: async (round) => {
        await startBeat(player, step)
        await player.use(PROBE_LEVER)
        await round()
      },
    })
  })
}
