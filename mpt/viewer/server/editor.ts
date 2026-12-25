import { spawn } from "node:child_process"
import { accessSync, constants } from "node:fs"
import { basename, delimiter, join } from "node:path"

export interface Editor {
  name: string
  /** At the top when there is no such line number. */
  open(file: string, line: unknown): Promise<void>
}

const goto = (file: string, line: number) => ["--goto", `${file}:${line}`]
const jetbrains = (file: string, line: number) => ["--line", String(line), file]
const suffix = (file: string, line: number) => [`${file}:${line}`]

/** Only programs with a window of their own: one that needs the terminal would take it away from `mpt view`. */
const KNOWN: Record<string, { name: string; args: (file: string, line: number) => string[] }> = {
  code: { name: "VS Code", args: goto },
  codium: { name: "VSCodium", args: goto },
  cursor: { name: "Cursor", args: goto },
  zed: { name: "Zed", args: suffix },
  zeditor: { name: "Zed", args: suffix },
  subl: { name: "Sublime Text", args: suffix },
  webstorm: { name: "WebStorm", args: jetbrains },
  idea: { name: "IntelliJ IDEA", args: jetbrains },
  rider: { name: "Rider", args: jetbrains },
}

/** The editor in `MPT_EDITOR`, `VISUAL` or `EDITOR`, or one that is installed. */
export function findEditor(environment: NodeJS.ProcessEnv = process.env): Editor | undefined {
  const { MPT_EDITOR, VISUAL, EDITOR, PATH = "" } = environment
  const isInstalled = (command: string) => (command.includes("/") ? [command] : PATH.split(delimiter).map((folder) => join(folder, command))).some(isProgram)
  const command = [MPT_EDITOR, VISUAL, EDITOR, ...Object.keys(KNOWN)].find((each) => each && basename(each) in KNOWN && isInstalled(each))
  if (!command) return undefined
  const { name, args } = KNOWN[basename(command)]!
  return {
    name,
    open: (file, line) => new Promise((done, failed) => {
      const editor = spawn(command, args(file, Number.isSafeInteger(line) && Number(line) > 0 ? Number(line) : 1), { detached: true, stdio: "ignore", env: environment })
      editor.on("error", failed)
      editor.on("spawn", () => {
        editor.unref()
        done()
      })
    }),
  }
}

function isProgram(path: string): boolean {
  try {
    accessSync(path, constants.X_OK)
    return true
  } catch {
    return false
  }
}
