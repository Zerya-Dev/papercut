import { resolve } from "node:path"
import { parseArgs } from "node:util"
import { DEFAULT_TESTS } from "../paths.ts"
import { followAsText } from "./lines.ts"
import { followOnScreen } from "./screen.ts"
import { openViewer } from "./viewer.ts"
import { Watch } from "./watch.ts"

const HELP = `mpt watch: save a file, and what it concerns runs by itself

  mpt watch [file...] [-e engine]... [-t name] [--view]
      A saved test or expected result runs its file. A saved source file of the engine builds the engine, starts it
      again and runs everything: the changed tests first, then those that failed last time, then the rest.
      Default engine: papercut. Vanilla never starts unless you name it.
  mpt watch --once-changed
      Play everything, wait for the next change, play what it concerns and end: 0 when nothing is broken, 1 otherwise.

  file is a part of a path, -t a part of the test name as plain text.
  --view        Open the viewer in this process, where every round shows up. In a terminal the key v does the same.
  --plain       Lines instead of the live screen, which is also what you get without a terminal.
  --dir <folder>            Where to look for *.test.ts (default: mpt/tests).

Without a terminal every line is a change: a test that is not what it was before, a broken build, and one line of
counts for each round.
An engine from MPT_ENGINES says how to build it and what to watch: "build": ["make"], "watch": ["src/**/*.c"].`

export async function watch(args: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      engine: { type: "string", short: "e", multiple: true },
      name: { type: "string", short: "t" },
      "once-changed": { type: "boolean" },
      view: { type: "boolean" },
      plain: { type: "boolean" },
      dir: { type: "string" },
      help: { type: "boolean", short: "h" },
    },
  })
  if (values.help) {
    console.log(HELP)
    return 0
  }
  const from = resolve(values.dir ?? DEFAULT_TESTS)
  const once = values["once-changed"] ?? false
  const watch = new Watch({ engines: values.engine ?? ["papercut"], from, files: positionals, name: values.name })
  const { promise: ended, resolve: end } = Promise.withResolvers<number>()
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.once(signal, () => end(130))

  let viewer: Promise<{ url: string; close(): Promise<void> }> | undefined
  const view = async () => (await (viewer ??= openViewer(watch, from))).url
  const isLive = process.stdout.isTTY && process.stdin.isTTY && !values.plain && !once
  const release = isLive ? followOnScreen(watch, { view, quit: () => end(0) }) : followAsText(watch, once ? end : undefined)
  try {
    if (values.view) {
      const url = await view()
      if (!isLive) console.log(`viewer: ${url}`)
    }
    await watch.start()
    return await ended
  } finally {
    release()
    await (await viewer?.catch(() => undefined))?.close()
    await watch.close()
  }
}
