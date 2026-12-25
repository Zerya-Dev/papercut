import type { Action, RunFile } from "../protocol.ts"
import { formatPos } from "../blocks.ts"
import { roomFor, type RoomName } from "../room.ts"
import { DEFAULT_PLAYERS } from "../run.ts"

export type Blocks = Record<string, string>

export type Step =
  | { kind: "act"; player: string; action: Action }
  | { kind: "step"; ticks: number }
  /** `met` is false when the blocks did not come in time, so that all it did was to step `max` ticks. */
  | { kind: "until"; blocks: Blocks; max: number; met?: boolean }

/** Everything that was done, enough to do it again on any server or to write it down as a test. */
export interface Script {
  players: string[]
  room?: RoomName
  /** A schematic under the scene, by its path from the test file. Only a script that becomes a test has one. */
  load?: { file: string; at?: string }
  scene: Blocks
  steps: Step[]
}

export const emptyScript = (players: readonly string[] = DEFAULT_PLAYERS): Script => ({ players: [...players], scene: {}, steps: [] })

const toBlocks = (list: { pos: [number, number, number]; state: string }[]): Blocks =>
  Object.fromEntries(list.map(({ pos, state }) => [formatPos(pos), state]))

export function scriptOf(file: RunFile): Script {
  const script = emptyScript([])
  script.scene = toBlocks(file.scene)
  const blocks = Object.values(file.observed).flatMap((events) => events.flatMap((event) => (event.kind === "block" ? [event.pos] : [])))
  const room = roomFor([...file.scene.map(({ pos }) => pos), ...blocks])
  if (room) script.room = room
  for (const operation of file.operations) {
    if (operation.kind === "join") script.players.push(operation.player)
    if (operation.kind === "act") script.steps.push({ kind: "act", player: operation.player, action: operation.action })
    if (operation.kind !== "step") continue
    if (operation.until) {
      // The other server may be slower, and the difference is worth seeing.
      const max = Math.max(100, operation.ticks * 4)
      script.steps.push({ kind: "until", blocks: toBlocks(operation.until.blocks), max })
    } else script.steps.push({ kind: "step", ticks: operation.ticks })
  }
  return script
}

const quote = (value: unknown): string => JSON.stringify(value)
const isIdentifier = (name: string): boolean => /^[A-Za-z_]\w*$/.test(name)

/** The script as the text of a test. */
export function testSource(title: string, script: Script): string {
  const { players, room, load, scene, steps } = script
  const alone = players.length === 1 && players[0] === DEFAULT_PLAYERS[0]
  const nameOf = (player: string) => (alone ? "player" : isIdentifier(player) ? `players.${player}` : `players[${quote(player)}]`)

  const body: string[] = []
  if (load) body.push(`await scene.load(${quote(load.file)}${load.at === undefined ? "" : `, { at: ${quote(load.at)} }`})`)
  if (Object.keys(scene).length) {
    body.push("await scene.place({", ...Object.entries(scene).map(([pos, state]) => `  ${quote(pos)}: ${quote(state)},`), "})")
  }
  for (const step of joinSteps(steps)) {
    if (step.kind === "act") body.push(`await ${nameOf(step.player)}.${call(step.action)}`)
    else if (step.kind === "step") body.push(`await step(${step.ticks})`)
    else {
      const blocks = Object.entries(step.blocks).map(([pos, state]) => `${quote(pos)}: ${quote(state)}`)
      body.push(`await until({ ${blocks.join(", ")} }, { max: ${step.max} })`)
    }
  }

  const used = [
    ...(load || Object.keys(scene).length ? ["scene"] : []),
    ...(steps.some(({ kind }) => kind === "act") ? [alone ? "player" : "players"] : []),
    ...["step", "until"].filter((name) => body.some((line) => line.startsWith(`await ${name}(`))),
  ]
  const asked = [...(alone ? [] : [`players: [${players.map(quote).join(", ")}]`]), ...(room ? [`room: ${quote(room)}`] : [])]
  const options = asked.length ? `{ ${asked.join(", ")} }, ` : ""
  return [`test(${quote(title)}, ${options}async ({ ${used.join(", ")} }) => {`, ...body.map((line) => `  ${line}`), "})", ""].join("\n")
}

/** Steps in a row are one step, and waiting in vain was only a number of steps. */
export function joinSteps(steps: Step[]): Step[] {
  const joined: Step[] = []
  for (const step of steps) {
    const plain: Step = step.kind === "until" && step.met === false ? { kind: "step", ticks: step.max } : step
    const last = joined.at(-1)
    if (plain.kind === "step" && last?.kind === "step") joined[joined.length - 1] = { kind: "step", ticks: last.ticks + plain.ticks }
    else joined.push(plain)
  }
  return joined
}

function call(action: Action): string {
  switch (action.kind) {
    case "use": {
      const options = [
        ...(action.face === "up" ? [] : [`face: ${quote(action.face)}`]),
        ...(action.at ? [`at: ${quote(action.at.join(" "))}`] : []),
      ]
      return `use(${quote(formatPos(action.pos))}${options.length ? `, { ${options.join(", ")} }` : ""})`
    }
    case "break":
      return `break(${quote(formatPos(action.pos))}${action.phase ? `, ${quote(action.phase)}` : ""})`
    case "hold":
      return `hold(${quote(action.item)}${action.count === 1 ? "" : `, ${action.count}`})`
    case "select":
      return `select(${action.slot})`
    case "use-ahead":
      return `useAhead(${action.reach})`
    case "command":
      return `command(${quote(action.text)}${action.mayBeUnknown ? ", { mayBeUnknown: true }" : ""})`
    case "move": {
      const look = Object.entries({ yaw: action.yaw, pitch: action.pitch, ground: action.ground }).filter(([, value]) => value !== undefined)
      return `${action.mayBeRefused ? "tryMoveTo" : "moveTo"}(${quote(formatPos(action.to))}${look.length ? `, { ${look.map(([key, value]) => `${key}: ${value}`).join(", ")} }` : ""})`
    }
    default:
      return `act(${JSON.stringify(action)})`
  }
}
