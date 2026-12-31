# Chunks

A server with players loads chunks around them from a `ChunkSource` and lets go of them behind them. A world without a
source is loaded everywhere, and that is what most tests and MPT use.

## The way of a chunk

1. `World` keeps what each player needs, and names after a tick what is missing: `Engine.take_orders`.
2. The threads of a `Loader` ask the source. Every player gets the same share of them, and the nearest chunks come first.
   What is wanted where no player looks (another dimension, `forceload`, a ticket) takes one more share.
3. `Engine.bring` hands over what is ready between two ticks, so a tick never waits. It goes into the recording with a hash.
4. When all neighbours are there, too, the chunk is ready. The network thread packs it once for all who see it, and each
   client gets as many as it says it can take.
5. When nobody is near, the world forgets it. One that is not as it came rests in memory until `pkg/save` has it on the disk.
   Without a folder, only its changed sections and what waits in it stay, and the rest comes from the source again. Many
   chunks change without a player, because leaves decay.

An entity that comes to a place that no player is near leaves the world at the end of its turn (`pkg/world/strays.blood`):
nothing finds it any more, and clients are told that it is gone. It rests for the chunk that it came to, in memory and with
the next save in the file of that chunk, and comes back with the chunk, after everybody else there. That chunk may never
have been made. Its record then says `papercut:strays`, and the mobs of the new chunk come beside those of the record.

The world for tests has every chunk, so commands reach all of them. It gets the distances of the vanilla server beside it
(`Engine.set_distances`), and then only what players, `forceload` and portals hold runs, from the tick on in which it would
there. If a chunk begins to load in tick E, its blocks grow from E + 1 on, its saved entities are there at the end of E + 1,
and everything runs from E + 2 on. E is the tick of the step that brought a player near, or one later where a command puts him
elsewhere in his dimension, apart from the chunk that he lands in. Who joins finds the chunks up to 3 away running already.
Without distances everything runs, whoever is near.

Until a chunk is there, its blocks read as air and cannot change. That happens only in the outermost ring, which no player
sees. `papercut status` counts the changes that got lost there.

## Sources

| Source    | Where                       | For                                                |
| --------- | --------------------------- | -------------------------------------------------- |
| `Nothing` | `pkg/world/source.blood`    | worlds that are loaded everywhere                  |
| `Flat`    | the same                    | `--dimension flat`, dimensions of packs            |
| `Opened`  | `pkg/terrain/source.blood`  | terrain of `pkg/worldgen`, for tools and replays   |
| `OfAll`   | `pkg/terrain/sources.blood` | the server: every dimension, each opened when used |
| `Kept`    | `pkg/save/store.blood`      | what the disk has, and for the rest another source |

A new one implements the service. The same seed and place always have to give the same chunk, whatever anybody asked before.
`SourceKind` goes into the recording, and a replay opens the source again and compares the hashes. So it needs the same data
packs, and nothing else. Chunks from the disk are in the recording themselves.

## Terrain on many threads

A decoration changes the 3 x 3 chunks around it, and depends on those before it. `Garden` keeps all chunks that are not
finished. A thread that needs one takes the next piece of work for it, or waits for the thread that has it. The order of
decoration comes from the positions alone, so players who come from another side get the same trees.

Unfinished chunks take most of the memory, so those that wait long are packed. What is far from all players is thrown away.
Whoever comes back to such a place begins a `Bed` of its own there, so the others go on with what they have.

## Light

The network thread keeps the light of all chunks that players see, and of those beside them: `Lights` in `pkg/light`. The
world does not know it, so a tick never waits for light. `LitArea` says which chunks came, went and changed.

Clients work out changes of light themselves, but not where they lack a chunk. There the server sends the new light.

`Exact` in the same package does it in the plainest way, from nothing. Whatever makes `Lights` faster has to give the same.
`just light-record` asks vanilla again for the scenes that both are tested with, and `mpt worldgen --layer light` compares
whole chunks.

## Measure

- `blood run --release measure.main streaming`: the ticks while players join, fly and jump, and the memory of a chunk.
- `blood run --release measure.main light minecraft:overworld`: the light of new chunks and of changes.
- `papercut memory` names the parts of a running server.
- `just world-check`: chunks of vanilla have to come to a real client through a real server.
