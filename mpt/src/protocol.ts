// The shapes that MPT, drivers, the test player and the viewer agree on. The rules behind them are in ../docs/protocol.md.

export const PROTOCOL_VERSION = 1

/** World coordinates. */
export type Pos = [x: number, y: number, z: number]

/** `lever[face=floor,facing=north,powered=false]`: no `minecraft:` prefix, every property, sorted by name. */
export type BlockState = string

export type Face = "down" | "up" | "north" | "south" | "west" | "east"

// ---- Driver: one JSON object per line over TCP on 127.0.0.1. One request at a time, answered in order.

export type DriverRequest =
  | { id: number; method: "hello"; params: { protocol: number } }
  | { id: number; method: "reset"; params: { seed: string; dimensions?: true } }
  | { id: number; method: "scene"; params: { blocks: { pos: Pos; state: string }[]; dimension?: string } }
  | { id: number; method: "step"; params: { ticks: number; received: Record<string, number> } }
  // A driver may answer `unsupported` to the ones below.
  | { id: number; method: "spawn"; params: { type: string; pos: [number, number, number]; data?: string; seed?: string; dimension?: string } }
  | { id: number; method: "entities"; params: { dimension?: string } }
  | { id: number; method: "block"; params: { pos: Pos; dimension?: string } }
  | { id: number; method: "spawn_in_chunk"; params: SpawnInChunk }
  | { id: number; method: "world_random"; params: { seed?: string } }
  | { id: number; method: "set_rights"; params: { player: string; level: number } }
  | { id: number; method: "give"; params: { player: string; slot: string; item: string; count: number } }
  | { id: number; method: "connect"; params: Record<string, never> }
  | { id: number; method: "stop"; params: Record<string, never> }
  | { id: number; method: "run"; params: Record<string, never> }
  | { id: number; method: `${string}:${string}`; params: unknown }

export type DriverResponse = { id: number; result: unknown } | { id: number; error: { code: DriverErrorCode; message: string } }

export type DriverErrorCode = "unsupported" | "invalid" | "timeout" | "internal"

export interface Hello {
  protocol: number
  engine: string
  engineVersion: string
  minecraft: string
  /**
   * Known values: `exact-step`, `command-step`, `run`, `seeded-mobs`, `entities`, `spawn-in-chunk`, `world-random`,
   * `rights`, `dimensions`, `no-probe:sound` or another kind that this server never sends, and `no-item:water_bucket` or another item that it
   * does not know.
   */
  capabilities: string[]
  /** Engine-specific methods, for example `papercut:hash`. They never count towards the ranking. */
  extensions: string[]
}

export interface StepResult {
  /** The last finished tick. Ticks count from 0 at `reset`, and the first step ends tick 1. */
  tick: number
}

/** Written by the server to the path in `MPT_READY` once both ports accept connections. */
export interface Ready {
  game: number
  driver: number
  /** A file for the names of the tests, for a server that records what passes, see docs/protocol.md. */
  tests?: string
  /** The folder of the world's data packs, absolute. Without it, a test that adds a pack is unsupported. */
  datapacks?: string
}

/** One line of the file `tests` in `Ready`. */
export interface TestStart {
  /** Milliseconds since 1970. */
  at: number
  test: string
}

// ---- Test player: one process for many players, one JSON object per line on stdin and stdout.

export type PlayerRequest =
  /** `name` is who the player says they are, when that is not `player`. */
  | { id: number; method: "join"; params: { player: string; port: number; view?: number; name?: string } }
  | { id: number; method: "leave"; params: { player: string } }
  | { id: number; method: "act"; params: { player: string; action: Action } }
  | { id: number; method: "observe"; params: { player: string; tick: number } }
  | { id: number; method: "watch"; params: { player: string; blocks: Pos[] } }
  | { id: number; method: "watched"; params: { player: string } }
  // A test player may answer `unsupported` to the ones below.
  | { id: number; method: "status"; params: { port: number } }
  | { id: number; method: "player:welcome" | "player:received"; params: { player: string } }
  | { id: number; method: "player:column"; params: { player: string; chunk: [x: number, z: number] } }
  /** Packets as they are, in base64, each with its id. They may be broken. */
  | { id: number; method: "player:send"; params: { player: string; packets: string[] } }

export type PlayerResponse = DriverResponse

export type Key = "forward" | "backward" | "left" | "right" | "jump"

export type Action =
  /** `mayBeRefused` is for the runner: the test goes on when the server puts the player back. */
  | { kind: "move"; to: [number, number, number]; yaw?: number; pitch?: number; ground?: boolean; mayBeRefused?: true }
  | { kind: "use"; pos: Pos; face: Face; at?: [number, number, number] }
  /** Without a `phase` it is a start, which breaks the block in creative mode. */
  | { kind: "break"; pos: Pos; phase?: BreakPhase }
  /** Into the slot 0 of the hotbar, or this one, which is then the selected one. */
  | { kind: "hold"; item: string; count: number; slot?: number }
  /** `mayBeUnknown` is for the runner: the test goes on when the server does not know the command. */
  | { kind: "command"; text: string; mayBeUnknown?: true }
  // A test player may answer `unsupported` to the ones below.
  | { kind: "attack" | "interact"; entity: string }
  | { kind: "click"; window: string; slot: string; button: number; input: ClickInput }
  /** A button of the window itself, such as the next page of a lectern. */
  | { kind: "press"; window: string; button: number }
  /** Which item of the bundle in `slot` the next right click takes out, or -1. */
  | { kind: "choose"; window: string; slot: string; index: number }
  /** Closes or opens a slot of a crafter. */
  | { kind: "shut"; window: string; slot: number; shut: boolean }
  /** Types a name into an anvil. */
  | { kind: "rename"; name: string }
  /** Lays out the known recipe that makes this item, as a click in the recipe book does. */
  | { kind: "recipe"; window: string; item: string; all: boolean }
  | { kind: "close"; window: string }
  | { kind: "drop"; all: boolean }
  | { kind: "swing" }
  | { kind: "sneak" | "sprint"; on: boolean }
  /** Asks for a game mode, as the switcher that F3+F4 opens does. */
  | { kind: "switch-mode"; mode: GameMode }
  /** Opens a tab of the advancements screen, named by its root advancement. */
  | { kind: "advancement-tab"; tab: string }
  /** Starts or ends the flight of a player who may fly. */
  | { kind: "fly"; on: boolean }
  /** Where the client has brought the vehicle that the player steers. */
  | { kind: "drive"; to: [number, number, number]; yaw?: number; pitch?: number; ground?: boolean }
  /** Whether the client rows with the left and the right paddle of the boat that it steers. */
  | { kind: "paddle"; left: boolean; right: boolean }
  /** The movement keys that are held from now on. Sneaking and sprinting have their own actions. */
  | { kind: "keys"; held: Key[] }
  /** Types a line into the chat. */
  | { kind: "say"; text: string }
  /** Asks for the item of a block, as a click with the middle button does. */
  | { kind: "pick"; pos: Pos }
  /** The four lines of a sign, as the editor sends them when it closes. */
  | { kind: "write"; pos: Pos; lines: string[]; back?: true }
  /** Presses the button after death. */
  | { kind: "respawn" }
  /** Chooses a hotbar slot, 0 to 8. */
  | { kind: "select"; slot: number }
  /** One right click with the main hand at whatever is under the crosshair within `reach`, or into the air. */
  | { kind: "use-ahead"; reach: number }
  /** A right click into the air with the other hand. */
  | { kind: "use-offhand" }
  /** Lets go of the item in use, such as a drawn bow. */
  | { kind: "release" }

export type GameMode = "survival" | "creative" | "adventure" | "spectator"

export type BreakPhase = "start" | "stop" | "give-up"

/** `slot` in a click is a number of the window's own slots, or a name such as `hotbar.0`, or `outside` for beside the window. */
export type ClickInput = "pickup" | "quick_move" | "swap" | "clone" | "throw" | "quick_craft" | "pickup_all"

/** Answer to `join` and `act`: how many play packets this player has sent so far. It goes into `step.received`. */
export interface Acted {
  sent: number
  /** When, in microseconds. Only good for differences. */
  at?: number
}

/** Answer to `watched`: what happened since the previous one, on a server that runs by its own clock. */
export interface Watched {
  changes: number
  watched: { pos: Pos; state: BlockState; at: number }[]
}

/** Answer to `observe`: everything seen since the previous `observe`, up to the marker of the requested tick. */
export interface Observed extends Acted {
  events: Event[]
  /** What the player saw besides blocks and messages. A player that leaves this out cannot see such things. */
  probes?: Probe[]
  outOfSight?: LostSight
}

/**
 * The first position where this player may miss something from now on: a block changed at the edge of the chunks that
 * the player has, or, with `left`, a chunk with this block went away.
 */
export interface LostSight {
  tick: number
  pos: Pos
  left: boolean
}

/** Answer to `player:inventory`, in the numbering of vanilla's `Inventory`: hotbar 0-8, armor 36-39, offhand 40. */
export interface Items {
  selected: number
  /** Only the slots that hold something. */
  items: { slot: number; item: string; count: number }[]
}

/** Answer to `status`: what a client sees of a server in its list. */
export interface Status {
  minecraft: string
  protocol: number
  /** Whether the answer to the ping had its number. */
  pong: boolean
}

/** Answer to `player:welcome`: what the server said while the player came in. */
export interface Welcome {
  uuid: string
  /** Packets from this many bytes on are compressed. Absent when none are. */
  compression?: number
  knownPacks: string[]
  /** For each registry the number of entries and tags, with a hash of their names. */
  registries: Record<string, string>
  dimension: string
  gameMode: string
  pos: Place
  yaw: number
  pitch: number
}

/** Answer to `player:received`: which part of the world the player has. */
export interface Received {
  chunks: number
  center: [x: number, z: number]
  biomes: string[]
  /** What broke the rules of the protocol since the last `reset`, for example a chunk that was sent twice. */
  faults: string[]
}

export type Event =
  | { tick: number; kind: "block"; pos: Pos; state: BlockState }
  /** `keys` is the same message without the words of the game, see "Messages" in `mpt/docs/protocol.md`. */
  | { tick: number; kind: "message"; text: string; keys?: string }
  | { tick: number; kind: "disconnect"; reason: string }

/** `title` and `description` are translation keys. `flags` are those of `background`, `toast` and `hidden` that are set. */
export type Advancement = {
  id: string
  parent?: string
  display?: { title: string; description: string; icon: string; frame: "task" | "challenge" | "goal"; flags: string[]; background?: string; x: number }
  requirements: string[][]
  telemetry: boolean
}

/** Entities and windows have names such as `zombie`, `zombie#2`, `Tester` and `window`, never the server's numbers. */
export type Probe =
  | ({ tick: number; kind: "entity"; entity: string } & EntityChange)
  /** Exactly one of `pos` and `entity`: a place, or whatever makes the sound. */
  | { tick: number; kind: "sound"; sound: string; source: string; volume: number; pitch: number; pos?: Place; entity?: string }
  /**
   * What the client turns into sound and particles itself, by its name in the game, such as `particles_destroy_block`.
   * `explosion` is the `explode` packet, and only it has the fields after `data`. `cells` is how many cells it takes.
   */
  | { tick: number; kind: "effect"; effect: string; pos: Place; data?: number | string; power?: number; cells?: number; particle?: string; sound?: string; blockParticles?: string[] }
  | { tick: number; kind: "particles"; particle: string; pos: Place; count: number; spread: Place; speed: Place }
  /** How far `entity` has broken a block, from 0 to 9. Without a stage the cracks go away. */
  | { tick: number; kind: "cracks"; entity: string; pos: Pos; stage?: number }
  /** Only slots that changed. An empty slot has no `item`. */
  | { tick: number; kind: "inventory"; slot: string; item?: string; count?: number }
  | { tick: number; kind: "health"; health: number; food: number }
  /** How full the bar is, from 0 to 1, the level beside it, and the points of the player's whole life. */
  | { tick: number; kind: "experience"; bar: number; level: number; points: number }
  | { tick: number; kind: "gamemode"; mode: string }
  /** What the player was told they can do, each time they are told. */
  | { tick: number; kind: "abilities"; invulnerable: boolean; flying: boolean; mayfly: boolean; instabuild: boolean }
  /**
   * The server has sent advancements: `reset` when the client is to forget what it had, `toast` when it may show one for
   * what is now done. `added` are those that the client now knows, `progress` what it is told about their criteria. All
   * lists are sorted by id or name.
   */
  | { tick: number; kind: "advancements"; reset: boolean; toast: boolean; added: Advancement[]; removed: string[]; progress: Record<string, { done: string[]; left: string[] }> }
  /** The server chose the tab of the advancements screen, or none. */
  | { tick: number; kind: "advancement-tab"; tab: string | null }
  /**
   * The locator bar. `entity` is who it shows. `add` and `update` say where: the block `pos`, a `chunk` in world
   * coordinates, or only the `angle` towards it: a yaw in radians, 0 to the south and a quarter turn to the west. `remove` says nothing more.
   */
  | { tick: number; kind: "waypoint"; change: "add" | "remove" | "update"; entity: string; style?: string; color?: string; pos?: Pos; chunk?: [number, number]; angle?: number }
  /** The player was sent to the credits, and is nowhere until they respawn. */
  | { tick: number; kind: "credits" }
  /** The player has gone to another dimension. `packets` are the names of all that came in that tick, in their order. */
  | { tick: number; kind: "dimension"; dimension: string; packets: string[] }
  | { tick: number; kind: "window"; window: string; change: "open"; type: string; title: string }
  | { tick: number; kind: "window"; window: string; change: "slot"; slot: number; item?: string; count?: number }
  /** A number that the window shows, such as the page of a lectern or how far a furnace is. */
  | { tick: number; kind: "window"; window: string; change: "value"; index: number; value: number }
  | { tick: number; kind: "window"; window: string; change: "close" }
  /** A recipe by what it makes. A `ghost` is one that the player could not lay out. */
  | { tick: number; kind: "recipe"; change: "add"; item?: string; count?: number; announced: boolean }
  | { tick: number; kind: "recipe"; change: "remove" | "ghost"; item?: string; count?: number }
  /**
   * The server has handled a click, and its client no longer shows its own guess. `states` is what the player was told
   * by then about the clicked block and the one beside the clicked face.
   */
  | { tick: number; kind: "acknowledged"; action: "use" | "break" | "use-item"; pos?: Pos; states: BlockState[] }
  /** The server did not accept a `move` and put the player back to `pos`. */
  | { tick: number; kind: "refused"; to: Place; pos: Place }

export type Place = [x: number, y: number, z: number]

export type EntityChange =
  /** `block` is what a falling block is made of. Recordings from before 2026-12-26 do not have it. */
  | { change: "appear"; type: string; pos: Place; yaw: number; pitch: number; head?: number; velocity?: Place; block?: BlockState }
  /**
   * Only what changed. For the player itself, only when the server moved it. `steps` is the way since the last one, when
   * the server told it: places with the ticks from one to the next. The last of them is `pos`.
   */
  | { change: "move"; pos?: Place; yaw?: number; pitch?: number; head?: number; ground?: boolean; steps?: MoveStep[] }
  | { change: "velocity"; velocity: Place }
  /** Who sits on this entity now, the first first. */
  | { change: "passengers"; passengers: string[] }
  /** `add_entity_motion`: the client is to add this to the velocity of the entity. */
  | { change: "push"; impulse: Place }
  /** The server did not take a `drive`, and put the vehicle here. */
  | { change: "put-back"; pos: Place; yaw: number; pitch: number }
  /**
   * Only what changed. Without a word about it, an entity is grown up, has full air and no frost, and its variant and health
   * are not known.
   */
  | { change: "state" } & EntityState
  /** The slot `item` is what a dropped item or a frame holds. */
  | { change: "equip"; slot: string; item?: string; count?: number }
  | { change: "hurt"; by?: string; damage: string }
  | { change: "pose"; pose: string }
  | { change: "flags"; flags: string[] }
  | { change: "swing" }
  /** By its name in the game, such as `death`. */
  | { change: "event"; event: string }
  | { change: "taken"; by: string; count: number }
  | { change: "disappear" }

/** Told as far as the client learns it. `level`, `profession` and, as `variant`, the biome are of villagers. */
export interface EntityState {
  health?: number
  baby?: boolean
  /** Also the colour of a sheep. */
  variant?: string
  size?: number
  sheared?: boolean
  /** A mob shows that it is about to hit: a zombie raises its arms. */
  aggressive?: boolean
  sitting?: boolean
  markings?: string
  profession?: string
  level?: number
  air?: number
  frost?: number
  /** Of a ridden pig: how many ticks the boost takes that the carrot on a stick has given it. */
  boost?: number
  /** Of a boat: whether this paddle is rowing. */
  left_paddle?: boolean
  right_paddle?: boolean
  /** What an experience orb is worth. */
  points?: number
  /** The ticks until primed TNT explodes. */
  fuse?: number
  /** Which way a creeper swells: 1 or -1. */
  swelling?: number
  /** A creeper that lightning or a command has charged. */
  charged?: boolean
  /** A creeper that somebody has lit. */
  lit?: boolean
}

export interface MoveStep {
  ticks: number
  pos: Place
}

// ---- Capability `entities`

export type SpawnCategory =
  | "monster" | "creature" | "ambient" | "axolotls" | "underground_water_creature" | "water_creature" | "water_ambient"

export interface SpawnInChunk {
  chunk: [x: number, z: number]
  category: SpawnCategory
  seed: string
  times: number
  keep: boolean
}

export interface SpawnedInChunk {
  /** In the order in which they are added. `time` counts from 0, `pos` is from the origin of the tests. */
  mobs: {
    time: number
    kind: string
    pos: string
    yaw: number
    is_baby: boolean
    /** Saved fields as vanilla's text of NBT, left out without any. */
    equipment?: string
    drop_chances?: string
    can_pick_up_loot?: boolean
    /** The place in this list of the one that it rides, or -1 for one that was there before. */
    vehicle?: number
  }[]
  /** The state of the world's source after the last time. */
  random: string
}

/** What a server knows about one entity between two ticks. What it cannot tell is left out. */
export interface InnerEntity {
  id: number
  type: string
  pos: Place
  velocity?: Place
  yaw?: number
  pitch?: number
  head?: number
  body?: number
  ground?: boolean
  /** The number of the entity that it sits on. */
  vehicle?: number
  /** The way it has fallen. */
  fall?: number
  /** Its ticks until now. */
  age?: number
  /** The ticks until primed TNT explodes. */
  fuse?: number
  /** How far a creeper has swelled: its ticks towards the explosion. */
  swell?: number
  health?: number
  hurtTime?: number
  cooldown?: number
  deathTime?: number
  idle?: number
  /** Below 0: a calf, that many ticks from grown up. Above 0: a parent that has to wait. */
  growth?: number
  /** How many ticks it still looks for a partner. */
  love?: number
  /** What it is doing, the most important first: `stroll`, `panic`, `tempt` ... */
  goals?: string[]
  /** How it looks for someone to fight: `hurt_by_target`, `player`, `villager`, `iron_golem`, `turtle`. */
  targets?: string[]
  /** The number of the entity that it fights, or 0. */
  target?: number
  /** A zombie holds its arms up. */
  aggressive?: boolean
  /** The cells of its way, and the index of the one it walks to. */
  path?: { nodes: Pos[]; next: number } | null
  /** The state of its random numbers in decimal. */
  random?: string
}

// ---- Run file: what a run leaves behind. The viewer and the tools read it.

/** `unconfirmed` is a run that matches, or made, a draft: what the reference did in a single run. It is never green. */
export type Outcome = "pass" | "fail" | "unsupported" | "setup-failed" | "error" | "flaky" | "recorded" | "explored" | "unconfirmed"

export interface RunFile {
  format: 1
  test: { file: string; name: string }
  engine: Hello
  /** The name in the runner's list of engines, which can hold several builds of one server. Without it, `engine.engine`. */
  engineName?: string
  /** When the run ended, in ISO 8601. Files from before this field have no date. */
  date?: string
  outcome: Outcome
  /** One line for a person or an agent, present unless the outcome is `pass`, `recorded` or `explored`. */
  reason?: string
  /** Positions below are relative to this corner of the scene. */
  origin: Pos
  scene: { pos: Pos; state: BlockState }[]
  /** What was really done, in order. `tick` is the last finished tick at that moment. */
  operations: Operation[]
  observed: Record<string, Event[]>
  /** Absent when the test player cannot see such things. */
  probes?: Record<string, Probe[]>
  /** How often the test was repeated. Everything but the checks is then from the first time. */
  repeat?: number
  /** In a repeated test, `value` is the list of all values. */
  checks: { tick: number; name: string; value: unknown; source?: Source }[]
  lastTick: number
  /** What a person should know about the scene, for example what a schematic had besides blocks. */
  notes?: string[]
  /** Present when an expected result exists. */
  comparison?: {
    equal: boolean
    first?: Difference
    expected: Record<string, Event[]>
    expectedChecks?: { name: string; value: unknown }[]
    distributions?: Distribution[]
    draft?: true
  }
}

/** One check of a repeated test. The two samples differ when `p` is below `limit`. */
export interface Distribution {
  name: string
  expected: number[]
  actual: number[]
  p: number
  limit: number
}

/** Where a test asked for something. Lines and columns count from 1. */
export interface Source {
  /** Written like `test.file`, and always that file: for a call in a helper elsewhere, the line that called the helper. */
  file: string
  line: number
  column: number
}

export type Operation = { source?: Source } & (
  | { tick: number; kind: "act"; player: string; action: Action }
  /** With `until`, the runner stepped one tick at a time until the player saw these blocks, `ticks` times in total. */
  | { tick: number; kind: "step"; ticks: number; until?: { player: string; blocks: { pos: Pos; state: string }[] } }
  | { tick: number; kind: "join" | "leave"; player: string }
  | { tick: number; kind: "spawn"; type: string; pos: Place; data?: string; seed?: string; dimension?: string }
  | { tick: number; kind: "give"; player: string; slot: string; item: string; count: number }
  | ({ tick: number; kind: "spawn-in-chunk" } & SpawnInChunk)
  | { tick: number; kind: "world-random"; seed?: string }
  | { tick: number; kind: "rights"; player: string; level: number }
  /** The server was stopped and started again with the same world. Everyone has left. */
  | { tick: number; kind: "restart" }
  /** The same in two parts, so that the test could look into the world in between. A killed server could not save. */
  | { tick: number; kind: "stop"; killed?: true }
  | { tick: number; kind: "start" }
  /** A data pack appeared in the folder of the world, in place of one with the same name. Nothing has read it yet. */
  | { tick: number; kind: "pack"; name: string; files: Record<string, string> }
)

/** One piece of a run file while the test still runs. Whoever does not know a kind ignores it. */
export type RunStep =
  /** The test starts from nothing, also when it runs several times. The expected values are there if a result exists. */
  | { kind: "begin"; engine: Hello; players: string[]; expected?: Record<string, Event[]>; expectedChecks?: { name: string; value: unknown }[] }
  /** It starts now, so `ticks` is still 0 for an operation with `until`. `index` counts in `operations`. */
  | { kind: "operation"; index: number; operation: Operation }
  | { kind: "scene"; scene: RunFile["scene"] }
  /** This tick is over, and these are its events. All ticks of one `step` arrive together. */
  | { kind: "tick"; tick: number; observed: Record<string, Event[]>; probes?: Record<string, Probe[]> }
  | { kind: "check"; index: number; check: RunFile["checks"][number]; equal?: boolean }

export interface Difference {
  tick: number
  where: string
  expected: unknown
  actual: unknown
  /** `actual` in the words of the player's language, if it holds keys of messages. */
  reads?: string
}
