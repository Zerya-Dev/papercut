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

- The page is about one server, Papercut until you choose another one beside **Run all**. That menu also says what a server
  needs before it can run.
- **Compare** puts a second server beside it, on the whole page: a column in the list, a second scene, a second row of
  pictures, and **Run** runs both, or in its menu one of them or only what failed there. More servers can have a column too. The same button ends it. The page remembers it, and a
  link holds it.
- A test opens on the server of the page, or on another one when that cannot run it.
- A test that has not run yet has a **Run** button in the place of its scene, and the scene opens there by itself. A group in the
  list has one in its row, which also opens its first test when none is open. In the head of a test it is **Run again**.
- What failed comes first, then those whose result is not the same as in the run before. All others stand by subject: the part
  of the name before the colon, or the file when there is none. Tests that differ only in the brackets at the end are one row.
  What the server cannot run comes after them, and then results whose test has another name by now.
- The search looks at names, subjects and files, and then at the blocks of the scene. The buttons below it show only one kind.
- The address holds the search and the kinds, so a link shows the same list.
- The run files do not say which code made them, so results from before the commit of the viewer are paler. The dialog behind
  **?** names that commit, and the header warns when the runs are beside other code.

## Reading a run

- What vanilla did when the test was recorded decides whether a run passes. It is in the `.expected` file beside the test.
  Blocks that are not the same have a red frame, and the steps say what was expected.
- While you compare, two scenes show the same tick from the same side. Both have a menu with the servers, and with
  **vanilla (recorded)** for what is in that file. Below each name stand the result and its reason, and a step that only one
  server failed has its name. If one did not pass, the test opens at its first failure.
- **Steps** are the course of the test: what it did, how much time passed, and one check for each tick in which something
  changed or should have. The first failed step is open. Choose a step to see that moment.
- In a long scene, such as the flight of a machine, the camera goes with what changes, also after you turned or zoomed.
  F shows the whole scene, and F again follows.
- When the graphics card is too slow for a large scene, it is less sharp while the camera moves.
- Falling blocks and items look as they are, and mobs do when Minecraft's client is there. Everything else is a box of its size with its name. A server sends few places of an entity.
  The way between them is computed as the game does it, and **Changes** says which places those are. While a run plays, entities
  also move between the ticks.
- The tape above has a picture for each change, what was done, and the checks as green and red points. Move over it to look,
  click to stay. The wheel zooms, and dragging the numbers or the bar below moves to another part of a long run. **Signals**
  shows the same part.
- The lines between the areas move with the mouse or the arrow keys. A double click or Enter gives the usual size back.
- **Signals** has one line for each block that changed. While you compare, a dashed one is for the right server, and they are
  not the same in the red areas.
- The button in the corner of the scene fills the screen with the scenes, and the camera flies as a spectator does. The timeline stays below.
- On the last tick of a run that is still being written, the page follows it.
- **Servers**, there while you compare, has the newest run of each server in a table. **Source** shows the code of the test and marks the line of the step.
  It opens that line in VS Code, Zed, Sublime Text or a JetBrains editor when their command is installed. Set `MPT_EDITOR` to
  choose one. Otherwise it copies the path.
- **Network** has the packets of the test by tick, from a recording of the [packet proxy](../proxy). Choose a packet to see all
  of it and to go to its tick. Packets that vanilla sent differently are marked, as `just proxy compare` finds them. Keep-alive,
  time, chunks and movement are hidden and counted. Without a recording, one button runs the test once more behind the proxy.
  Vanilla runs after it, only when it has no recording in the same version, and the packets show before that.
- After **Run**, the page shows each part of the preparation with its time, such as a build or a download, and then the test
  as it fills in tick by tick. **Output** has all that the programs said. When no test ran, one sentence says why.
- Runs that were made before the runner named lines have no marked line.
- A test that uses `check` records no blocks, so only its checks are compared.

## Benchmarks

**Benchmarks** measures the servers that are ticked there with a [quick benchmark](../docs/bench.md), the same as `just mpt-bench`, and
shows every run in `.mpt/bench`, also one that goes on in a terminal.

- It begins with one scene and 2 rounds, which takes a few minutes and shows the numbers. From 8 rounds on, it also says which
  server is better. The time for the present choice stands beside the button.
- Each round fills in the numbers. Every point is one round, and all servers in a row have the same scale from zero.
- For each number, one server is better, the other one is, or no difference is visible. There is no total. The page says
  when a run or a scene does not count, for example because other programs were busy.
- Tests and benchmarks never run at the same time: a benchmark waits for the tests, and tests cannot start before it ends.
- **Stop** is beside the progress, also in the tests. A stopped run keeps its rounds, and one button goes on with the next one.
  A run without a whole round leaves the list. What runs in a terminal is stopped there with Ctrl+C.
- A full benchmark takes hours, so the page only shows its command.

## Keys

| Key | |
| --- | --- |
| Space | Play or pause |
| Left, Right | One tick back or forward |
| Shift + Left, Right | Previous or next change |
| Home, End | First or last tick |
| X | First difference |
| Up, Down | Previous or next step |
| C | Compare with another server, or stop |
| J, K | Next or previous test |
| 1 to 6 | Changes, signals, source, log, servers, network |
| R | Run this test again |
| W, A, S, D, +, -, F | Turn, zoom, show the whole scene, or follow the changes again |
| B, T | Minecraft textures or simple shapes, light or dark |
| [, ], {, }, 0 | Move or zoom the timeline, or show the whole run |
| Up, Down, Home, End, Page keys | In the list of packets: another packet. Esc closes it |
| /, Esc, ? | Search, close the test, all keys |
| V | Full screen |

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

The page starts with simple coloured shapes. If you choose **Minecraft textures** and agree, your browser downloads the client
of that version (about 43 MB) from Mojang's servers and keeps it. Clear the data of the page to undo it. If `.mc/src/assets` already
has the pictures of that version, blocks and items need no download, and **Show mobs** asks for the client.

Mobs look and move as in the game because the page runs the game's own code for their shapes, in an interpreter of its own.
It only takes a client with the SHA-1 from Mojang's list of versions.

Do not commit or publish screenshots with textures.

## Not drawn as in the game

The test player, flames on what burns, what mobs wear and hold, sloping water, open lids, skulls on walls, and blocks on their way while a piston
moves them. An entity that is pushed between two recorded places, by a piston or bubbles, is up to a block beside its real place there. Animated textures move with the ticks, not with the clock.

## Parts

- `server/`: the local server. `startViewer` in `server/start.ts` is what `mpt view` calls.
- `shared/runner.ts`: all that the viewer knows about running tests. `mpt/src/runner.ts` implements it.
- `shared/bench.ts`: all that it knows about benchmarks. `mpt/src/bench/runner.ts` implements it.
- `shared/network.ts`: all that it knows about packets. `mpt/src/captures.ts` implements it with the recordings in `.mpt/captures`.
  They hold data of Mojang: they stay on this machine and never go into the results page.
- `src/model/`: from a run file to what the page shows, without a browser. `src/ui/` is the page.
- `mpt/scene`: a package of its own that draws. `src/time/` knows what is where at any time of a recording, without a browser, and
  `src/draw/` draws it. `src/client.ts` opens Minecraft's client for the shapes of mobs. It knows no test, page or server, and reads no clock.
- [deepslate](https://github.com/misode/deepslate) reads the block models. `resources.ts`, `uv.ts` and `chest.ts` in
  `mpt/scene/src/draw/` add what it lacks for the current version.
- `src/embed.ts` and `src/embed.css`: what the results page in `mpt/site` shares with this one.
