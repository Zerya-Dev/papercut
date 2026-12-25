import { spawn } from "node:child_process"
import { existsSync, globSync, mkdirSync, openSync, rmSync } from "node:fs"
import { basename, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { parseArgs } from "node:util"
import type { Face, Pos } from "../protocol.ts"
import { formatPos, normalizeState, parsePlace, parsePoint, parsePos } from "../blocks.ts"
import { findEngine } from "../engines.ts"
import { Failure } from "../failure.ts"
import { projectOf, readRun } from "../files.ts"
import { DEFAULT_TESTS } from "../paths.ts"
import { place } from "../reporter.ts"
import { DEFAULT_PLAYERS } from "../run.ts"
import { EXTENSIONS, loadMachine } from "../schematic/load.ts"
import { type Answer, type DaemonOptions, type Message, serve } from "./daemon.ts"
import { ask, infoPath, liveFolder, logPath, socketPath } from "./place.ts"
import { type Played, saveTest } from "./save.ts"
import { type Blocks, scriptOf } from "./script.ts"

const HELP = `mpt live: scenes typed one operation at a time, against servers that stay up

  mpt live start [-e engine]... [--players Alex,Sam] [--idle minutes] [--foreground]
      Default: papercut, player Tester, 30 minutes. With "-e vanilla -e papercut" everything happens on
      both and each answer says where they first differ. In a sandbox that ends programs together with the
      command that started them, run it with --foreground as a background task.
  mpt live stop | status | list

  mpt live place 0,0,0=stone "0,1,0=lever[face=floor]"    also after actions: they are played again
  mpt live use 0,1,0 [--face up] [--at 0.5,1,0.1]
  mpt live break 0,1,0      mpt live hold stone [count]
  mpt live command "time set day"     mpt live move 0.5,1,0.5 [--yaw 0] [--pitch 0]
  mpt live step [ticks]               mpt live until "1,0,0=redstone_lamp[lit=true]" [--max 100]
  mpt live look [x,y,z [x,y,z]]       blocks as the player sees them
  mpt live show                       everything that happened, tick by tick
  mpt live undo [count] | reset | restart [-e engine]     restart uses the program as it is built now
  mpt live save <file> [--title text] writes <file>.test.ts, or adds a test to it
  mpt live load <run file>            plays a run that a test left behind
  mpt live load <schematic> [--at 0,0,0]
                                      adds the blocks of a .schem, .litematic or structure .nbt to the scene

  -s, --session <name>   for several sessions in one worktree (default: default)
  --as <player>          who acts or looks; a new name joins the world

Positions are relative to the scene. An answer shows what changed since the last command.`

const FACES = ["down", "up", "north", "south", "west", "east"]
const DAEMON = fileURLToPath(new URL("daemon.ts", import.meta.url))

type Values = ReturnType<typeof parse>["values"]

function parse(args: string[]) {
  return parseArgs({
    args,
    allowPositionals: true,
    options: {
      engine: { type: "string", short: "e", multiple: true },
      session: { type: "string", short: "s", default: "default" },
      players: { type: "string" },
      idle: { type: "string", default: "30" },
      foreground: { type: "boolean" },
      as: { type: "string" },
      face: { type: "string", default: "up" },
      at: { type: "string" },
      yaw: { type: "string" },
      pitch: { type: "string" },
      max: { type: "string", default: "100" },
      title: { type: "string" },
      dir: { type: "string" },
      help: { type: "boolean", short: "h" },
    },
  })
}

/** Hides "-1,0,0" from the option parser, which would take it for an option. */
const NEGATIVE = "\u0000"

export async function live(args: string[]): Promise<number> {
  const { values, positionals } = parse(args.map((arg) => (/^-\d/.test(arg) ? NEGATIVE + arg : arg)))
  const [command, ...targets] = positionals.map((text) => text.replace(NEGATIVE, ""))
  if (values.help || !command) {
    console.log(HELP)
    return values.help ? 0 : 2
  }
  const { session } = values
  if (!/^[\w-]{1,40}$/.test(session)) throw new Failure("error", `not a session name: "${session}"`)
  const project = projectOf(process.cwd())
  if (command === "start") return start(values, project)
  if (command === "list") return list(project)

  const send = async (message: Message): Promise<string> => {
    const answer = await reach(project, session, message)
    if (!answer.ok) throw new Failure("error", answer.text)
    return answer.text
  }
  if (command === "save") {
    const target = one(targets, "a file name").replace(/\.test\.ts$/, "")
    const { dir, title = basename(target).replaceAll(/[-_]+/g, " ") } = values
    const path = resolve(dir ?? DEFAULT_TESTS, `${target}.test.ts`)
    const saved = saveTest(path, title, JSON.parse(await send({ op: "script" })) as Played)
    console.log(`${saved}, record it with: mpt record ${basename(path)} -t "${title}"${dir ? ` --dir ${dir}` : ""}`)
    return 0
  }
  console.log(await send(messageFor(command, targets, values)))
  return 0
}

function messageFor(command: string, targets: string[], values: Values): Message {
  const player = values.as === undefined ? {} : { player: playerName(values.as) }
  switch (command) {
    case "place":
      return { op: "place", blocks: blocksIn(targets) }
    case "use": {
      if (!FACES.includes(values.face)) throw new Failure("error", `not a face: "${values.face}", known: ${FACES.join(", ")}`)
      const at = values.at === undefined ? {} : { at: parsePoint(spaced(values.at)) }
      return { op: "act", ...player, action: { kind: "use", pos: posIn(one(targets, "a position")), face: values.face as Face, ...at } }
    }
    case "break":
      return { op: "act", ...player, action: { kind: "break", pos: posIn(one(targets, "a position")) } }
    case "hold": {
      const [item, count = "1"] = targets
      if (!item) throw new Failure("error", "hold needs an item")
      return { op: "act", ...player, action: { kind: "hold", item: item.replace(/^minecraft:/, ""), count: whole(count) } }
    }
    case "command":
      return { op: "act", ...player, action: { kind: "command", text: one(targets, "one quoted command").replace(/^\//, "") } }
    case "move": {
      const look = { ...(values.yaw && { yaw: number(values.yaw) }), ...(values.pitch && { pitch: number(values.pitch) }) }
      return { op: "act", ...player, action: { kind: "move", to: parsePlace(spaced(one(targets, "a place"))), ...look } }
    }
    case "step":
      return { op: "step", ticks: whole(targets[0] ?? "1") }
    case "until":
      return { op: "until", blocks: blocksIn(targets), max: whole(values.max) }
    case "look":
      return { op: "look", ...player, corners: targets.map(posIn) }
    case "undo":
      return { op: "undo", count: whole(targets[0] ?? "1") }
    case "restart":
      return { op: "restart", ...(values.engine && { engine: one(values.engine, "one engine at a time, or none for all") }) }
    case "load": {
      const file = one(targets, "a run file or a schematic")
      if (!EXTENSIONS.test(file)) return { op: "load", script: scriptOf(readRun(file)) }
      const { blocks, notes } = loadMachine(resolve(file), values.at === undefined ? undefined : posIn(values.at))
      for (const note of notes) console.log(`note: ${note}`)
      return { op: "place", blocks: Object.fromEntries(blocks.map(({ pos, state }) => [formatPos(pos), state])) }
    }
    case "reset":
    case "show":
    case "status":
    case "stop":
      return { op: command }
    default:
      throw new Failure("error", `unknown command "live ${command}", see mpt live --help`)
  }
}

async function start(values: Values, project: string): Promise<number> {
  const engines = [...new Set(values.engine ?? ["papercut"])]
  for (const engine of engines) findEngine(engine)
  const options: DaemonOptions = {
    name: values.session,
    project,
    engines,
    players: values.players?.split(",").map(playerName) ?? DEFAULT_PLAYERS,
    idle: number(values.idle) * 60_000,
  }
  if (values.foreground) {
    await serve(options, console.log)
    return 0
  }

  mkdirSync(liveFolder(project), { recursive: true, mode: 0o700 })
  const log = openSync(logPath(project, options.name), "a")
  const daemon = spawn(process.execPath, [DAEMON, JSON.stringify(options)], {
    cwd: project,
    detached: true,
    stdio: ["ignore", log, log, "ipc"],
  })
  const answer = await new Promise<Answer>((resolve) => {
    daemon.once("message", (message) => resolve(message as Answer))
    daemon.once("exit", (code) => resolve({ ok: false, text: `it exited with ${code}, see ${place(logPath(project, options.name))}` }))
  })
  daemon.unref()
  if (daemon.connected) daemon.disconnect()
  if (!answer.ok) throw new Failure("error", `cannot start the session: ${answer.text}`)
  console.log(`session "${options.name}" is running. It stops after ${values.idle} minutes without a command\n${answer.text}`)
  return 0
}

async function reach(project: string, name: string, message: Message): Promise<Answer> {
  try {
    return (await ask(socketPath(project, name), message))!
  } catch (error) {
    const { code } = error as NodeJS.ErrnoException
    if (code !== "ENOENT" && code !== "ECONNREFUSED") throw error
    const died = existsSync(infoPath(project, name))
    // A session ends without this file, and one that starts right now may only not listen yet.
    if (message.op === "stop") rmSync(infoPath(project, name), { force: true })
    const why = died ? "was killed. If a sandbox ends it together with the command, start it with --foreground as a background task" : "is not running"
    throw new Failure("error", `session "${name}" ${why}. Start one with: mpt live start`)
  }
}

async function list(project: string): Promise<number> {
  const names = globSync("*.json", { cwd: liveFolder(project) }).map((file) => basename(file, ".json"))
  if (!names.length) console.log("no session in this worktree")
  for (const name of names.toSorted()) {
    const text = await reach(project, name, { op: "status" }).then((answer) => answer.text, (error: Error) => error.message)
    console.log(`${name}\n${text.replace(/^/gm, "  ")}`)
  }
  return 0
}

function blocksIn(targets: string[]): Blocks {
  if (!targets.length) throw new Failure("error", "name the blocks: 0,0,0=stone")
  return Object.fromEntries(
    targets.map((target) => {
      const split = target.indexOf("=")
      if (split < 0) throw new Failure("error", `not a block with a position: "${target}", write 0,0,0=stone`)
      return [posIn(target.slice(0, split)).join(" "), normalizeState(target.slice(split + 1))]
    }),
  )
}

const spaced = (text: string): string => text.trim().replaceAll(/\s*,\s*/g, " ")
const posIn = (text: string): Pos => parsePos(spaced(text))

function playerName(text: string): string {
  if (!/^\w{3,16}$/.test(text)) throw new Failure("error", `not a player name: "${text}"`)
  return text
}

function number(text: string): number {
  const value = Number(text)
  if (text.trim() === "" || !Number.isFinite(value)) throw new Failure("error", `not a number: "${text}"`)
  return value
}

function whole(text: string): number {
  const value = number(text)
  if (!Number.isInteger(value) || value < 1) throw new Failure("error", `not a whole number from 1 up: "${text}"`)
  return value
}

function one(targets: string[], what: string): string {
  if (targets.length !== 1) throw new Failure("error", `this command needs ${what}, see mpt live --help`)
  return targets[0]!
}
