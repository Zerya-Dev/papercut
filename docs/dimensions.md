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

`World.cross` takes an entity with all who ride it to a place in another dimension. Commands and portals use it. An entity
gets a new number and keeps its UUID, a player keeps his number. Where they arrive they move with the turn of that dimension.
It keeps its speed on the axes of `keeps`: on all unless the caller says otherwise, after `/tp` on those written with `~`.

Players get off before their vehicle crosses, whoever sat down last first. They arrive beside it and sit down again, and mobs
after them. A client hears of the new vehicle and of whoever else is there once it has confirmed the place, or when something
moves (`Seat.waits_in`).

A portal is a block with the field `portal` in its family. Whoever touches one says so (`Event.AtPortal`), of whatever kind it
is, and `World.settle_knocks` has the one rule for all: rest, wait or go with the next tick. Riders only go with what they ride.
What a portal gives along (`Passing`: speed and rest) goes before `keeps`. The living and vehicles come out in the middle between
its sides, everything else keeps its place there.
`exits.blood` decides where they come out: at the nearest portal of the same block, at a new one, on the platform of the End or
at the spawn point.

A ticket (`tickets.blood`) keeps chunks loaded until a certain age of the world: 300 ticks around the portal that somebody
came out of, 40 ticks around a flying pearl whose owner plays. In a world with a source, a portal first gets a ticket for all
that it has to search, and whoever wants to go waits for it.

The credits of the End take a player out of every dimension. Until he asks to come back, `Game.absent` has him with what he owns.

## On the disk

One `Store` has a `Room` for each dimension, so a moment holds all of them at the same tick, and nobody is in two of them or in
none after a crash. The file of a player and the start place of the world name their dimension. Forced chunks and the tickets of
portals are in the `chunk_tickets.dat` of their dimension, where tickets of other types stay as they are. A flying pearl is in the
file of its owner while he plays, and in none of a chunk. How long somebody has stood in a portal is not saved.

## What is missing

- Portals of a loaded chunk are found, those in chunks that cannot be read are not.
- End gateways, beds and respawn anchors, and the mobs of the Nether and the End.
