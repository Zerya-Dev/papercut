# Servers that MPT did not write

Each file here describes one server, and its name is the name of the engine. MPT starts that server unchanged and tests
it through its console. No driver or plugin is needed, but only a server with a [plugin](#a-plugin-as-driver) can run
all tests:

```sh
just mpt test -e paper -e pumpkin
```

## Add your server

Copy the file that is closest to yours and change it.

| Field | Meaning |
| --- | --- |
| `about` | What it is, for people |
| `version`, `minecraft` | The build, and the Minecraft version it speaks |
| `internal` | `true` for a server that MPT needs for itself. The viewer does not compare servers with it |
| `eula` | Whether starting it runs Mojang's server. MPT then checks first that the owner of the machine accepted the EULA |
| `downloads` | Files to download once: `url`, `to`, `sha256` (or `sha1`), `executable` and `bytes`, the size that the viewer tells. A checksum is required |
| `prepare` | A command that runs once in the folder with the downloads |
| `start` | The command that starts the server. It runs in a new, empty work folder |
| `benchStart` | The same for `mpt bench`, if `start` was chosen to be ready soon and not to be fast later |
| `files` | Files to write into the work folder first. A list is joined to lines |
| `emptyWorld` | `true` writes an empty flat world in vanilla's format, if your server has no setting for one |
| `ready` | A pattern for the log line that says that players can join |
| `commands` | `place`, `clear` and `gameTime`, if yours differ from vanilla's |
| `commandsRunBeside` | `true` if commands of players run beside the tick. MPT then sends them one by one and waits for the answer to each |
| `plugin` | A plugin that drives this server, see [below](#a-plugin-as-driver) |

`{port}` is the port to listen on, `{files}` the folder with the downloads and `{mc}` the folder `.mc`. Downloads are kept
in `~/.cache/papercut/servers`, or in `$MPT_CACHE`.

The server must

- read commands from standard input and answer them on standard output,
- know `tick freeze`, `tick step`, `tick rate`, `time query gametime`, `setblock ... strict`, `fill ... strict`, `tellraw`
  and `random reset`,
- know `summon` and `item replace` for tests with mobs and items, and `stop` for tests with a restart,
- let players in without an account, encryption or compression,
- start with an empty flat world and seed 0.

At the start MPT tries `tick` and `time query`, and stops with an error if one of them does not work.

## A plugin as driver

A plugin that can hold the server's tick removes the limits of the console without changing the server, so all tests
count. MPT builds it before the first start and copies it into the folder `plugins` of the server. Pumpkin has one:
[`../pumpkin`](../pumpkin). It needs Rust, and `rustup` installs the right version by itself.

`plugin` has the fields `folder`, `build` (a command, `{plugin}` is the folder), `file` (what the build makes) and
`commit`, see [Pinned builds](#pinned-builds). The plugin connects to port `MPT_PLUGIN` on this machine and answers each
line of JSON with `{}` or `{"error"}`:

| Request | Meaning |
| --- | --- |
| `{"do": "run", "commands", "player"}` | Runs commands now, as the console or as `player` |
| `{"do": "tick", "ticks", "packets", "first", "frozen"}` | Lets `ticks` pass. The first one must handle the `packets` that players have sent. With `first`, every player gets the marker `mpt:tick` after each tick, numbered from there |
| `{"do": "open"}` | From now on the server ticks by its own clock, so that it can stop |

What is special about such a server:

- **One processor.** MPT binds it to one with `taskset`. Pumpkin handles players on as many threads as it has
  processors, so two who act in the same tick would have no fixed order. A test therefore says nothing about mistakes
  that only happen between threads, and nothing about speed. `mpt bench` does not use the plugin or bind anything.
- **View distance.** It is 6 chunks, set in `files`. The tests with a large room need 12 and are `unsupported`.
- **Order inside a tick.** Pumpkin sends the changes of one tick in no fixed order. MPT does not compare that order.
- **License.** The plugin is a program of its own under MPT's license. It uses only Pumpkin's plugin API (MIT or
  Apache 2.0) and no code of the server, which is GPL.

## Pinned builds

`downloads` names a server by its checksum, and `plugin.commit` names the commit it was built from. Both stand in the
same file because they change together: a plugin fits only the server that it was built against.

Pumpkin has only nightly builds, and their address always holds the newest one. If that is no longer the pinned one, MPT
says so and does not run it. Who has downloaded the pinned build before can go on. To move to the new one:

1. Set `version` and `sha256` in `pumpkin.json`, and `commit` to the commit of the tag `nightly`.
2. Set the same commit as `rev` in `../pumpkin/Cargo.toml`, and run `cargo update -p pumpkin-plugin-api` there.
3. Run the tests. If the plugin does not compile, the plugin API has changed.

## Tests that a server does not support

An engine may name a file with the tests that it is known not to support, in its field `unsupported`. Papercut's is
`papercut.unsupported.txt`. These tests do not turn `mpt test` red, and they still count as `unsupported`, not as a pass.
Everything else does turn it red: an unsupported test that is not on the list, and a test on the list that is supported
now. Remove that one from the list.

A line `fails: <file> > <test>` names a known failure: while the test fails, the run stays green, and the test still counts
and shows as a `fail`. When it passes, becomes unsupported or does not exist, the run is red until the line is changed.

Each line is `<file> > <test>`. Files are named from `mpt/tests`, and those of another folder with the folder in front, such
as `saving/world.test.ts > world: keeps its seed`. A run looks only at the entries of its own folder.

## Servers that record what they do

An engine in `MPT_ENGINES` may say how to question a recording of its server, in its field `recording`. Then `mpt why`
plays a failing test once more on a fresh server, keeps the recording beside the run file and prints the answers:

```json
"recording": {
  "file": "{workdir}/server.rec",
  "questions": [["./my-server", "history", "{world}", "--until", "{tick}", "{recording}"]],
  "more": [["./my-server", "inputs", "{recording}"]]
}
```

`Recording` in `../src/engines.ts` lists what may stand in braces. Without this field `mpt why` leaves that part out.

## How it works without a plugin

The game is frozen and moves with `tick step 1`. MPT stands between the players and the server, holds what the players
send until the tick it belongs to, and knows that it was handled when a command sent after it comes back. A tick is over
when a block far above the scene, changed after the tick, has reached every player.

A server may run the commands of players beside its tick, as Pumpkin does, and a later one can overtake an earlier one.
Under load one of about 100 took effect some ticks late, which looked like a slow block. With `commandsRunBeside` a command counts as handled
when its own answer has come, so a command without an answer ends the run as an error on such a server.

No verdict depends on waiting for some time. If an answer does not come, the run ends as an error, not as a result.

## What it cannot tell without a plugin

A frozen server is not the same as a server with a driver: commands run between ticks. So a test counts here only if plain
vanilla, driven in this same way, gives exactly the result that was recorded with the driver. `just mpt-calibrate` finds
that out and writes it to `../tests/without-driver.json`. All other tests are `unsupported`, never `pass`:

- Changes that a server sends one tick late, such as those of pistons, arrive too early.
- A command and a click in the same tick have no fixed order.
- After a restart some ticks pass before the game is frozen again.
- Players tick while the game is frozen, sometimes between two of their packets. A player who turns and places an
  observer in the same tick then places it by the old or by the new direction. Every second run of the calibration puts
  a player tick between all packets, so a test that depends on this always shows up.

Run it again after recording a test, for example `just mpt-calibrate windows` for one file. A test that was not
calibrated is `unsupported` too.

Between two tests MPT clears the space around the scene, waits 200 ticks, and resets time, weather, difficulty, random
numbers and the players. It does not restore game rules, scoreboards, data packs, or blocks further away than 32.
