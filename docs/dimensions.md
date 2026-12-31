# Dimensions

A server has several worlds, and most of what the code does concerns only one of them.

- `World` is one dimension: its chunks, its scheduled ticks, its entities and the players who are in it, its random source.
- `Game` is what they share: the time, the rules, the difficulty, the storages of commands, the messages to the clients. Every
  `World` reaches it as `w.game`.

There is one `Game`, and it stands in the world whose turn it is. So a rule takes one `mut w: World` as ever and needs no
second argument for the server.

To decide where a new field goes, ask what a player in the Nether notices when it changes in the overworld. If they notice it,
it belongs in `Game`.

## Which there are

`Blocks.dimensions` has all of them, in the order of their turns: overworld, Nether, End, then those of data packs by name. The
number of one in this list is its place, a `u8`, and stands for it everywhere inside the server. Files and packets have the id.

A dimension is data. `dimension_type` says its height, its light and its rules, and `dimension` which type it has and what makes
its chunks. A file of a pack goes before what the world on the disk says, and that before the preset of a normal world. They are
read when the server starts, and `/reload` leaves them as they are.

## Only what somebody uses

Between two ticks `engine.world` is the overworld, and the others wait in `Game.away`. One opens when somebody goes there, a
command changes or asks something there, or the disk has a player or forced chunks in it, and stays open until the server
stops. Its generator (`terrain.Sources`) opens with the first chunk that it has to make. As long as only the overworld is open, a tick goes through
nothing else, and no output says where it happened. After that `Output.Within` stands before what happens in another dimension.

## Crossing

`World.cross` takes an entity with all who ride it to a place in another dimension. Commands use it, and portals will. An entity
gets a new number and keeps its UUID, a player keeps his number. Where they arrive they move with the turn of that dimension.

## On the disk

One `Store` has a `Room` for each dimension, so a moment holds all of them at the same tick, and nobody is in two of them or in
none after a crash. The file of a player and the start place of the world name their dimension. Forced chunks are in the
`chunk_tickets.dat` of their dimension, where tickets of other types stay as they are.
