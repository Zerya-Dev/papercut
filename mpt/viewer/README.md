# Scene viewer

Shows MPT runs in the browser: the scene in 3D, tick by tick, next to what each player did and saw. It can also run the
tests again, on any engine.

```bash
just mpt view            # the runs in .mpt, with run buttons
just mpt view <folder>   # run files from somewhere else
```

It prints an address on `127.0.0.1`, usually <http://127.0.0.1:26410/>. Only this machine can open it. New and growing run
files appear without a reload, and the address always leads back to the same run and tick.

To work on the viewer itself, without a server: `cd mpt/viewer && pnpm demo` shows made-up runs from `fixtures/`.

## Finding a test

- The list shows one server, Papercut at first, with one state for each test. The menu beside **Run all** takes another one.
  A test opens on that server, or on the first one that could run it.
- Failed tests come first, then those whose result is not the same as in the run before. All others stand by subject: the part
  of the name before the colon, or the file when there is none. Tests that differ only in the brackets at the end are one row.
  What the server cannot run comes after them, and then results whose test has another name by now.
- The search looks at names, subjects and files, and then at the blocks of the scene. The buttons below it show only one kind.
- **Compare** has a column for each server, and a list of the tests in which they disagree.
- The address holds the search, the kinds and the server, so a link shows the same list.
- The header has the commit that the viewer was started from, with a star when there are changes that are not committed. The
  run files do not say which code made them, so the overview only counts those that are older than this commit.

## Reading a run

- **Steps** are the course of the test: what it did, how much time passed, and one check for each tick in which something
  changed or should have. The first failed step is open. Choose a step to see that moment.
- In a long scene, such as the flight of a machine, the camera goes with what changes, also after you turned or zoomed.
  F shows the whole scene, and F again follows.
- The tape above has a picture for each change, what was done, and the checks as green and red points. Move over it to look,
  click to stay.
- **Signals** has one line for each block that changed. Red areas are not as expected, and the dashed line is what should
  have happened.
- **Fullscreen** fills the screen with the scene, and the camera flies as a spectator does. The timeline stays below.
- On the last tick of a run that is still being written, the page follows it.
- **Engines** puts the newest run of each engine side by side, **Source** shows the code of the test and marks the line of the step.
  It opens that line in VS Code, Zed, Sublime Text or a JetBrains editor when their command is installed. Set `MPT_EDITOR` to
  choose one. Otherwise it copies the path.
- **Network** has the packets of the test by tick, from a recording of the [packet proxy](../proxy). Choose a packet to see all
  of it and to go to its tick. Packets that vanilla sent differently are marked, as `just proxy compare` finds them. Keep-alive,
  time, chunks and movement are hidden and counted. Without a recording, one button runs the test once more behind the proxy.
- A test that runs right now fills in tick by tick. Runs that were made before the runner named lines have no marked line.
- A test that uses `check` records no blocks, so only its checks are compared.

## Keys

| Key | |
| --- | --- |
| Space | Play or pause |
| Left, Right | One tick back or forward |
| Shift + Left, Right | Previous or next change |
| Home, End | First or last tick |
| X | First difference |
| Up, Down | Previous or next step |
| C | Before or after the step |
| E | Actual or expected |
| J, K | Next or previous test |
| 1 to 7 | Changes, expected, signals, source, log, engines, network |
| R | Run this test again |
| W, A, S, D, +, -, F | Turn, zoom, show the whole scene, or follow the changes again |
| B, T | Textures or coloured shapes, light or dark |
| Up, Down, Home, End, Page keys | In the list of packets: another packet. Esc closes it |
| /, Esc, ? | Search, close the test, all keys |
| V | Fullscreen |

In full screen:

| Key | |
| --- | --- |
| Mouse, W, A, S, D, Space, Shift | Look, move, up and down |
| Wheel | Faster or slower |
| P or Enter | Play or pause |
| Left, Right, Up, Down | One tick back or forward, next or previous change |
| F | Go along with a machine that moves far, or stay |
| Tab | The mouse for the timeline. Click the scene to look around again |
| Esc or V | Back to the page |

## Textures

Minecraft's models and textures belong to Mojang. They are not in this repository and we do not host them.

The page starts with simple coloured shapes. If you press **Minecraft textures** and agree, the viewer's own process on your machine, not the
browser, downloads the client of that version (about 43 MB) from Mojang's servers. It keeps only the block models and
textures, in `${XDG_CACHE_HOME:-~/.cache}/mpt/client`. Delete that folder to undo it. If `.mc/src/assets` already has the
textures of that version, nothing is downloaded.

Do not commit or publish screenshots with textures.

## Not drawn as in the game

Entities, sloping water, open lids, skulls on walls, and blocks on their way while a piston moves them. Animated textures move with the ticks, not with the clock.

## Parts

- `server/`: the local server. `startViewer` in `server/start.ts` is what `mpt view` calls.
- `shared/runner.ts`: all that the viewer knows about running tests. `mpt/src/runner.ts` implements it.
- `shared/network.ts`: all that it knows about packets. `mpt/src/captures.ts` implements it with the recordings in `.mpt/captures`.
  They hold data of Mojang: they stay on this machine and never go into the results page.
- `src/model/`: from a run file to the world at a tick, without a browser. `src/scene/` draws it, `src/ui/` is the page.
- [deepslate](https://github.com/misode/deepslate) reads the block models. `src/scene/resources.ts`, `uv.ts` and `chest.ts`
  add what it lacks for the current version.
- `src/embed.ts` and `src/embed.css`: what the results page in `mpt/site` shares with this one.
