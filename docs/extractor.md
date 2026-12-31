# The extractor

`pkg/extractor` does the work behind `just setup`, `just mc-diff`, `just mc-eula`, `just guard` and `just doctor`. It
runs the JDK, git and curl, because Blood's own TLS is not audited yet.

## Cache

Each version is built once in `${XDG_CACHE_HOME:-~/.cache}/papercut/mc/<version>/`, and `.mc` links to it:

- `src/`: decompiled Java, plus the `data/` and `assets/` folders from the jar
- `generated/reports/`: packets, registries, blocks with state ids, commands
- `generated/data/`: the vanilla data pack as JSON
- `server.jar`, `libraries/`: the real server jar and its libraries, for example for `javap`
- `generator.log`, `decompile.log`: Vineflower lists the few methods it could not decompile here

A cold build takes under a minute, needs Java 25 and downloads about 66 MB. An agent sandbox may block the
downloads or the cache folder. In that case run `just setup` once outside it; later runs only create the link.

`just setup --without-source` leaves out the decompiled Java, for CI: it downloads less, and everything but reading the
source and `just mc-diff` works. Its folder is `<version>-without-source/`.

To rebuild a version, for example after a Vineflower update, delete its folder and run `just setup`.

## Facts from the code

Mojang's data generator does not write everything that a server must know. `just build` and `just run` ask the game for
the rest and put it in `.papercut/minecraft/`. This folder is a data pack:

- `data/minecraft/papercut/`: all blocks, their shapes, all items, the names of all entities, the facts of all mobs, the colors of effects
  and the climates of biomes, see [data-packs.md](data-packs.md)
- `data/minecraft/structure/`: copies of Mojang's templates of structures, so that nobody has to open its source for them
- `data/minecraft/<other folders>`: links to Mojang's files in the cache. Never write or delete through them
- `pack.mcmeta`

The server also reads `synced_registries.json` beside the pack: the registries that clients get, in order.

`stamp` holds the version, the hash of `pkg/extractor` and the hash of each file. When one of them does not match, the
next build extracts again.

For a new fact, add a line to `BlockFacts` or `BlockShapes` in `pkg/extractor/java/dev/papercut/extractor/pack/`. For a
new kind of file in the pack, add a class there, and list it in `Main`.

## Update Minecraft

1. `just mc-diff <old> <new>` shows changed packets, registries, blocks and source files. It builds missing versions.
2. Change `.minecraft-version`, the only place with the version, and run `just setup`.

Versions before 26.1 are obfuscated and are refused.

## EULA

`just setup` runs only the data generator, which does not ask for the EULA. Running a Minecraft server does.

The owner accepts it with `just mc-eula` in an interactive terminal. There is no flag or variable for it, and agents
must not run it. The acceptance is stored in `${XDG_CACHE_HOME:-~/.cache}/papercut/mc/eula-accepted.json`:

```json
{ "accepted_at": "<ISO 8601 date>", "eula_url": "https://aka.ms/MinecraftEULA" }
```

Any tool that starts a Minecraft server must first run `just mc-eula-check` and stop if it fails. It exits with 0
when the file is valid, and otherwise with 1 and the command the owner must run.
