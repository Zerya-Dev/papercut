// Written by hand from knowledge of the game, not recorded: good for looking at the viewer, not for judging a server.
import type { BlockState, Event, Hello, Operation, Pos, RunFile } from "../../src/protocol.ts"

type Block = { pos: Pos; state: BlockState }
type Timed = [tick: number, pos: Pos, state: BlockState]

const PLAYER = "Tester"

const engine = (name: string, capabilities = ["exact-step"]): Hello => ({
  protocol: 1,
  engine: name,
  engineVersion: "fixture",
  minecraft: "26.4.1",
  capabilities,
  extensions: [],
})

const act = (tick: number, action: Extract<Operation, { kind: "act" }>["action"]): Operation => ({ tick, kind: "act", player: PLAYER, action })
const step = (tick: number, ticks: number): Operation => ({ tick, kind: "step", ticks })

/** The scene arrives in tick 1, already with the changes of that tick. */
function seen(scene: Block[], changes: Timed[]): Event[] {
  const first = new Set(changes.filter(([tick]) => tick === 1).map(([, pos]) => pos.join(" ")))
  const arrived = scene.filter(({ pos }) => !first.has(pos.join(" "))).map(({ pos, state }): Timed => [1, pos, state])
  return [...arrived, ...changes].sort(([a], [b]) => a - b).map(([tick, pos, state]) => ({ tick, kind: "block", pos, state }))
}

const between = (from: Pos, to: Pos, state: BlockState): Block[] => {
  const blocks: Block[] = []
  for (let x = from[0]; x <= to[0]; x++)
    for (let y = from[1]; y <= to[1]; y++) for (let z = from[2]; z <= to[2]; z++) blocks.push({ pos: [x, y, z], state })
  return blocks
}

/** Later blocks replace earlier ones at the same position. */
const layout = (...blocks: Block[][]): Block[] => [...new Map(blocks.flat().map((block) => [block.pos.join(" "), block])).values()]

// ---- A lever and a lamp

const lever = (powered: boolean) => `lever[face=floor,facing=north,powered=${powered}]`
const lamp = (lit: boolean) => `redstone_lamp[lit=${lit}]`

const lampScene: Block[] = [
  { pos: [0, 0, 0], state: "stone" },
  { pos: [0, 1, 0], state: lever(false) },
  { pos: [1, 0, 0], state: lamp(false) },
]

/** A lamp goes dark four ticks after it lost power. */
const lampSeen = (darkAt: number) =>
  seen(lampScene, [
    [1, [0, 1, 0], lever(true)],
    [1, [1, 0, 0], lamp(true)],
    [6, [0, 1, 0], lever(false)],
    [darkAt, [1, 0, 0], lamp(false)],
  ])

const lampBase = {
  format: 1,
  test: { file: "redstone.test.ts", name: "lever powers a lamp" },
  origin: [64, 64, 0],
  scene: lampScene,
  operations: [
    act(0, { kind: "use", pos: [0, 1, 0], face: "up" }),
    step(0, 5),
    act(5, { kind: "use", pos: [0, 1, 0], face: "up" }),
    step(5, 10),
  ],
  checks: [],
  lastTick: 15,
} satisfies Partial<RunFile>

const lampRuns: RunFile[] = [
  { ...lampBase, engine: engine("vanilla"), outcome: "recorded", observed: { [PLAYER]: lampSeen(10) } },
  {
    ...lampBase,
    engine: engine("papercut"),
    outcome: "fail",
    reason: "tick 6, 1 0 0: expected no change, got redstone_lamp[lit=false]",
    observed: { [PLAYER]: lampSeen(6) },
    comparison: {
      equal: false,
      first: { tick: 6, where: "1 0 0", expected: lamp(true), actual: lamp(false) },
      expected: { [PLAYER]: lampSeen(10) },
    },
  },
  {
    ...lampBase,
    engine: engine("demo-engine"),
    outcome: "pass",
    observed: { [PLAYER]: lampSeen(10) },
    comparison: { equal: true, expected: { [PLAYER]: lampSeen(10) } },
  },
]

// ---- A line of repeaters that opens an iron door

const wire = (power: number, sides: Partial<Record<"east" | "north" | "south" | "west", "side">>) => {
  const { east = "none", north = "none", south = "none", west = "none" } = sides
  return `redstone_wire[east=${east},north=${north},power=${power},south=${south},west=${west}]`
}
const straight = (power: number) => wire(power, { east: "side", west: "side" })
const repeater = (powered: boolean) => `repeater[delay=2,facing=west,locked=false,powered=${powered}]`
const door = (half: "lower" | "upper", open: boolean) =>
  `iron_door[facing=east,half=${half},hinge=left,open=${open},powered=${open}]`
const piston = (extended: boolean) => `sticky_piston[extended=${extended},facing=east]`

const REPEATERS = [4, 6, 8, 10, 12]
const DELAY = 4

const vaultScene = layout(
  between([0, 0, 0], [18, 0, 10], "smooth_stone"),
  between([14, 1, 0], [14, 3, 10], "deepslate_bricks"),
  between([18, 1, 0], [18, 3, 10], "deepslate_bricks"),
  between([15, 1, 0], [17, 3, 0], "deepslate_bricks"),
  between([15, 1, 10], [17, 3, 10], "deepslate_bricks"),
  between([14, 2, 2], [14, 2, 2], "tinted_glass"),
  between([14, 2, 8], [14, 2, 8], "tinted_glass"),
  between([16, 1, 3], [17, 1, 4], "gold_block"),
  between([17, 2, 3], [17, 2, 3], "gold_block"),
  [
    { pos: [17, 1, 7], state: "chest[facing=west,type=single,waterlogged=false]" },
    { pos: [16, 3, 5], state: "lantern[hanging=false,waterlogged=false]" },
    { pos: [16, 2, 5], state: "deepslate_brick_wall[east=none,north=none,south=none,up=true,waterlogged=false,west=none]" },
    { pos: [0, 1, 5], state: lever(false) },
    { pos: [1, 1, 5], state: straight(0) },
    { pos: [2, 1, 5], state: straight(0) },
    { pos: [3, 1, 5], state: wire(0, { east: "side", south: "side", west: "side" }) },
    { pos: [3, 1, 6], state: wire(0, { north: "side", south: "side" }) },
    { pos: [3, 1, 7], state: wire(0, { north: "side", south: "side" }) },
    { pos: [3, 1, 8], state: piston(false) },
    { pos: [4, 1, 8], state: "slime_block" },
    { pos: [14, 1, 5], state: door("lower", false) },
    { pos: [14, 2, 5], state: door("upper", false) },
  ],
  REPEATERS.flatMap((x): Block[] => [
    { pos: [x, 1, 5], state: repeater(false) },
    { pos: [x + 1, 1, 5], state: straight(0) },
    { pos: [x + 1, 0, 5], state: lamp(false) },
  ]),
)

const PRESSED = 6
const RELEASED = 41

/** `skew` makes the third repeater faster than it should be, and everything after it early. */
function vaultSeen(skew: number): Event[] {
  const switched = (tick: number, on: boolean): Timed[] => {
    const power = (value: number) => (on ? value : 0)
    const arrival = (index: number) => tick + DELAY * (index + 1) - (index >= 2 ? skew : 0)
    return [
      [tick, [0, 1, 5], lever(on)],
      [tick, [1, 1, 5], straight(power(15))],
      [tick, [2, 1, 5], straight(power(14))],
      [tick, [3, 1, 5], wire(power(13), { east: "side", south: "side", west: "side" })],
      [tick, [3, 1, 6], wire(power(12), { north: "side", south: "side" })],
      [tick, [3, 1, 7], wire(power(11), { north: "side", south: "side" })],
      [tick, [3, 1, 8], piston(on)],
      ...(on
        ? ([
            [tick + 2, [4, 1, 8], "piston_head[facing=east,short=false,type=sticky]"],
            [tick + 2, [5, 1, 8], "slime_block"],
          ] satisfies Timed[])
        : ([
            [tick + 2, [4, 1, 8], "slime_block"],
            [tick + 2, [5, 1, 8], "air"],
          ] satisfies Timed[])),
      ...REPEATERS.flatMap((x, index): Timed[] => [
        [arrival(index), [x, 1, 5], repeater(on)],
        [arrival(index), [x + 1, 1, 5], straight(power(15))],
        [arrival(index) + (on ? 0 : 4), [x + 1, 0, 5], lamp(on)],
      ]),
      [arrival(REPEATERS.length - 1), [14, 1, 5], door("lower", on)],
      [arrival(REPEATERS.length - 1), [14, 2, 5], door("upper", on)],
    ]
  }
  return seen(vaultScene, [...switched(PRESSED, true), ...switched(RELEASED, false)])
}

const vaultRun = (name: string, skew: number): RunFile => {
  const opened = PRESSED + DELAY * REPEATERS.length - skew
  const wait = opened - 5
  return {
    format: 1,
    test: { file: "redstone.test.ts", name: "a line of repeaters opens the vault" },
    engine: engine(name),
    outcome: "pass",
    origin: [128, 64, 0],
    scene: vaultScene,
    operations: [
      step(0, 5),
      act(5, { kind: "use", pos: [0, 1, 5], face: "up" }),
      { tick: 5, kind: "step", ticks: wait, until: { player: PLAYER, blocks: [{ pos: [14, 1, 5], state: "iron_door[open=true]" }] } },
      step(5 + wait, 35 - wait),
      act(40, { kind: "use", pos: [0, 1, 5], face: "up" }),
      step(40, 30),
    ],
    observed: { [PLAYER]: vaultSeen(skew) },
    checks: [{ tick: opened, name: "ticks until the door opens", value: wait }],
    lastTick: 70,
  }
}

const vaultExpected = { expected: { [PLAYER]: vaultSeen(0) }, expectedChecks: [{ name: "ticks until the door opens", value: 21 }] }

const vaultRuns: RunFile[] = [
  { ...vaultRun("vanilla", 0), outcome: "recorded" },
  { ...vaultRun("papercut", 0), comparison: { equal: true, ...vaultExpected } },
  {
    ...vaultRun("demo-engine", 2),
    outcome: "fail",
    reason: "tick 16, 8 1 5: expected no change, got repeater[powered=true]",
    comparison: {
      equal: false,
      first: { tick: 16, where: "8 1 5", expected: repeater(false), actual: repeater(true) },
      ...vaultExpected,
    },
  },
]

// ---- Water, without an expected result

const SIZE = 11
const CENTER = 5
const waterScene = layout(
  between([0, 0, 0], [SIZE - 1, 0, SIZE - 1], "stone"),
  between([0, 1, 0], [SIZE - 1, 1, 0], "stone_bricks"),
  between([0, 1, SIZE - 1], [SIZE - 1, 1, SIZE - 1], "stone_bricks"),
  between([0, 1, 0], [0, 1, SIZE - 1], "stone_bricks"),
  between([SIZE - 1, 1, 0], [SIZE - 1, 1, SIZE - 1], "stone_bricks"),
  [{ pos: [3, 1, 3], state: "oak_fence[east=false,north=false,south=false,waterlogged=false,west=false]" }],
)

const waterChanges: Timed[] = between([1, 1, 1], [SIZE - 2, 1, SIZE - 2], "water").flatMap(({ pos }): Timed[] => {
  const distance = Math.abs(pos[0] - CENTER) + Math.abs(pos[2] - CENTER)
  const fence = pos[0] === 3 && pos[2] === 3
  return distance > 7 || fence ? [] : [[1 + distance * 5, pos, `water[level=${distance}]`]]
})

const waterRuns: RunFile[] = [
  {
    format: 1,
    test: { file: "water.test.ts", name: "water spreads over a floor" },
    engine: engine("vanilla"),
    outcome: "explored",
    origin: [192, 64, 0],
    scene: waterScene,
    operations: [
      act(0, { kind: "hold", item: "water_bucket", count: 1 }),
      act(0, { kind: "use", pos: [CENTER, 0, CENTER], face: "up" }),
      step(0, 30),
    ],
    observed: { [PLAYER]: seen(waterScene, waterChanges.filter(([tick]) => tick <= 30)) },
    checks: [],
    lastTick: 30,
  },
]

// ---- Blocks that are drawn in different ways

const SHELF: BlockState[][] = [
  [
    "chest[facing=south,type=single,waterlogged=false]",
    "red_bed[facing=north,occupied=false,part=foot]",
    "oak_sign[rotation=0,waterlogged=false]",
    "oak_hanging_sign[attached=false,rotation=3,waterlogged=false]",
    "blue_shulker_box[facing=up]",
    "white_banner[rotation=0]",
    "creeper_head[powered=false,rotation=0]",
    "decorated_pot[cracked=false,facing=north,waterlogged=false]",
  ],
  [
    "cherry_leaves[distance=1,persistent=true,waterlogged=false]",
    "grass_block[snowy=false]",
    "red_stained_glass",
    "oak_stairs[facing=east,half=bottom,shape=straight,waterlogged=true]",
    "icicle[attached=false,thickness=tip,vertical_direction=up,waterlogged=false]",
    "campfire[facing=north,lit=true,signal_fire=false,waterlogged=false]",
    "powered_rail[powered=true,shape=east_west,waterlogged=false]",
    "skeleton_wall_skull[facing=south,powered=false]",
  ],
]

const chest = (pos: Pos, facing: string, type: string, name = "chest"): Block => ({ pos, state: `${name}[facing=${facing},type=${type},waterlogged=false]` })
const stairs = (pos: Pos, facing: string, half: string, shape: string): Block => ({ pos, state: `oak_stairs[facing=${facing},half=${half},shape=${shape},waterlogged=false]` })

/** Double chests, stairs whose grain must go on in the planks next to them, and textures that move. */
const SHELF_BLOCKS: Block[] = [
  chest([0, 1, 6], "south", "right"), chest([1, 1, 6], "south", "left"),
  chest([3, 1, 6], "north", "left", "trapped_chest"), chest([4, 1, 6], "north", "right", "trapped_chest"),
  chest([6, 1, 6], "east", "left", "copper_chest"), chest([6, 1, 7], "east", "right", "copper_chest"),
  chest([8, 1, 7], "west", "left", "waxed_oxidized_copper_chest"), chest([8, 1, 6], "west", "right", "waxed_oxidized_copper_chest"),
  { pos: [10, 1, 6], state: "magma_block" },
  { pos: [12, 1, 6], state: "sea_lantern" },
  { pos: [14, 1, 6], state: "campfire[facing=north,lit=true,signal_fire=false,waterlogged=false]" },
  ...["north", "east", "south", "west"].flatMap((facing, index) => [
    stairs([index * 4, 1, 9], facing, "bottom", "straight"),
    { pos: [index * 4 + 1, 1, 9] as Pos, state: "oak_planks" },
    stairs([index * 4 + 2, 1, 9], facing, "top", "outer_left"),
  ]),
]

const shelfScene = layout(
  between([0, 0, 0], [15, 0, 10], "polished_andesite"),
  SHELF_BLOCKS,
  SHELF.flatMap((row, z) => row.map((state, x): Block => ({ pos: [x * 2, 1, 1 + z * 2], state }))),
  [{ pos: [2, 1, 0], state: "red_bed[facing=north,occupied=false,part=head]" }],
)

const shelfRuns: RunFile[] = [
  {
    format: 1,
    test: { file: "blocks.test.ts", name: "a shelf of blocks with unusual models" },
    engine: engine("vanilla"),
    outcome: "explored",
    origin: [0, 64, 64],
    scene: shelfScene,
    operations: [act(0, { kind: "command", text: "say Look at the models" }), step(0, 3)],
    observed: { [PLAYER]: [...seen(shelfScene, []), { tick: 1, kind: "message", text: "[Tester] Look at the models" }] },
    checks: [],
    lastTick: 3,
  },
]

// ---- A test that an engine cannot run

const chestRuns: RunFile[] = [
  {
    format: 1,
    test: { file: "blocks.test.ts", name: "a chest keeps its items after a restart" },
    engine: engine("papercut"),
    outcome: "unsupported",
    reason: "papercut has no `restart` capability",
    origin: [0, 64, 128],
    scene: [{ pos: [0, 0, 0], state: "chest[facing=north,type=single,waterlogged=false]" }],
    operations: [],
    observed: {},
    checks: [],
    lastTick: 0,
  },
]

export const fixtureRuns: RunFile[] = [lampRuns, vaultRuns, waterRuns, shelfRuns, chestRuns].flat()

export function fixtureRun(engineName: string, test: { file: string; name: string }): RunFile {
  const same = fixtureRuns.filter((run) => run.test.file === test.file && run.test.name === test.name)
  const found = same.find((run) => run.engine.engine === engineName)
  if (found) return found
  return {
    format: 1,
    test,
    engine: engine(engineName, []),
    outcome: "unsupported",
    reason: `the fixtures hold no run of this test on ${engineName}`,
    origin: [0, 64, 0],
    scene: same[0]?.scene ?? [],
    operations: [],
    observed: {},
    checks: [],
    lastTick: 0,
  }
}

export const runId = (run: RunFile): string =>
  `${run.engine.engine}/${run.test.file.replace(/\.test\.ts$/, "")}/${run.test.name.replaceAll(/\W+/g, "-")}.json`
