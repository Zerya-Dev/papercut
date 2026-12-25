import { bench, ring } from "mpt"

bench("bench: idle server", { players: 10, size: { test: {}, bench: {} } }, async ({ measure, step }) => {
  await measure(() => step(20))
})

interface Field {
  layers: number
  columns: number
  rows: number
}

const COLUMN = 14
const LAYER = 4

/** One floor of torch clocks on both sides of each column. A lever at -2 y -3 stops and starts all of them. */
function clocks(y: number, columns: number, rows: number): Record<string, string> {
  const blocks: Record<string, string> = {}
  const put = (x: number, z: number, state: string): void => {
    blocks[`${x} ${y} ${z}`] = state
    blocks[`${x} ${y - 1} ${z}`] = "stone"
  }
  const first = -2 - COLUMN * Math.floor((columns - 1) / 2)
  const last = first + COLUMN * (columns - 1)
  for (let x = first; x <= last; x++) {
    const fromLever = Math.abs(x + 2)
    if (fromLever % COLUMN === COLUMN / 2) put(x, -2, `repeater[facing=${x > -2 ? "west" : "east"}]`)
    else {
      const sides = { east: x < last, north: x === -2, south: fromLever % COLUMN === 0, west: x > first }
      put(x, -2, `redstone_wire[${Object.entries(sides).filter(([, on]) => on).map(([side]) => `${side}=side`).join(",")}]`)
    }
  }
  put(-2, -3, "lever[face=floor]")
  for (let x = first; x <= last; x += COLUMN) {
    put(x, -1, "redstone_wire[north=side,south=side]")
    for (let row = 0; row < rows; row++) {
      const z = row * 4
      put(x, z, `redstone_wire[east=side,north=side,west=side${row < rows - 1 ? ",south=side" : ""}]`)
      put(x + 1, z, "repeater[facing=west]")
      put(x - 1, z, "repeater[facing=east]")
      Object.assign(blocks, ring(x + 2, y, z), ring(x - 2, y, z, true))
      if (row === rows - 1) break
      put(x, z + 1, "redstone_wire[north=side,south=side]")
      put(x, z + 2, "repeater[facing=north]")
      put(x, z + 3, "redstone_wire[north=side,south=side]")
    }
  }
  return blocks
}

const LARGE: Field = { layers: 4, columns: 4, rows: 7 }

bench("bench: field of redstone clocks", { players: 10, size: { test: { layers: 1, columns: 2, rows: 2 }, bench: LARGE } }, async ({ scene, players, size, step, measure }) => {
  for (let layer = 0; layer < size.layers; layer++) await scene.place(clocks(1 - layer * LAYER, size.columns, size.rows))
  for (let layer = 1; layer < size.layers; layer++) {
    for (let depth = 1; depth <= layer; depth++) {
      await players[layer]!.moveTo(`-0.5 ${2 - depth * LAYER} -0.5`)
      await step(2)
    }
  }
  for (const _ of ["on", "off"]) {
    for (let layer = 0; layer < size.layers; layer++) await players[layer]!.use(`-2 ${1 - layer * LAYER} -3`)
    await step(40)
  }
  await measure(() => step(20))
})

bench("bench: players clicking and placing blocks", { players: 20, size: { test: { rounds: 1 }, bench: { rounds: 2 } } }, async ({ scene, players, size, step, measure }) => {
  // The first player stays in the middle, within reach of the levers that every bench has.
  const places = players.map((_, index) => ({ x: [0, -3, 3, -6, 6][index % 5]!, z: Math.floor(index / 5) * 2 }))
  for (const { x, z } of places) await scene.place({ [`${x} 0 ${z}`]: "stone", [`${x} 1 ${z}`]: "lever[face=floor]", [`${x + 1} 0 ${z}`]: "stone" })
  // The stone at 1 2 -1 blocks the first move of the third player. The server moves them back, and the second move gets there.
  for (const part of [0.5, 1]) {
    for (const [index, { x, z }] of places.entries()) await players[index]!.tryMoveTo(`${(x + 0.5) * part} 2 ${(z + 0.5) * part}`)
    await step(2)
  }
  for (const player of players) await player.hold("stone")
  const everyone = async (act: (index: number) => Promise<void>): Promise<void> => {
    for (const index of players.keys()) await act(index)
  }
  await measure(async () => {
    for (let round = 0; round < size.rounds; round++) {
      await everyone((index) => players[index]!.use(`${places[index]!.x} 1 ${places[index]!.z}`))
      await everyone((index) => players[index]!.use(`${places[index]!.x + 1} 0 ${places[index]!.z}`))
      await step(5)
      await everyone((index) => players[index]!.break(`${places[index]!.x + 1} 1 ${places[index]!.z}`))
      await step(5)
    }
  })
})
