# Entities

`pkg/entity` moves mobs, lets them think and finds their way. It knows blocks only through its trait `Terrain`, so its
tests need no world. `World.herd` in `pkg/world` holds all mobs, and `pkg/world/mobs.blood` connects the two. Kinds of
mobs come from [data packs](data-packs.md).

- Mobs act one after another by rising id, after the blocks of a tick. Players push them after that.
- Each mob has one source of random numbers, seeded from the seed of the world and its id. It is the 48-bit generator of
  Java, and everything is drawn in vanilla's order. That is why a change of the order is a bug, even if nobody can see it.
- Players and mobs take their ids from one counter. Half of the mobs think in even ticks and half in odd ones, by age and
  id, so the first number is a multiple of 1024.
- All mobs act in every tick, also with no player near: the world says yes to every place in `Terrain.is_active` so far.
  They stay in memory, and none are saved yet.
- The world does not know its light, so mobs take every place for fully lit (15).
- A player has a velocity on the server too, but only for how he pushes mobs. His own game says where he is.

## What players are told

`pkg/net/mobs.blood` looks at each mob once per tick and sends its place every third tick, or at once after a hit, a push
or a jump. A bounce in between becomes a corner of the next way. Events such as a hit or a sound go out at once.

## Compared with vanilla

`pkg/driver/recorded` has cows that vanilla moved, each with a seed and a value for every tick. The test there wants them
exactly equal. `PAPERCUT_RECORDED` names a folder with more of them.

Missing: calves and breeding, drops and experience, currents of water, fire and lava, ladders, the damage of
tools, particles of a landing, and pistons that push mobs.

Known to differ: a mob presses longer than in vanilla against something shut before it gives up. With its middle over an
edge or beside a post it begins its way in another cell. What it sees exactly through the corner between two blocks, or
along the side of one, can differ too.

## Speed

`blood run --release measure.main -- mobs 1000` measures a tick with that many cows: without a mind, on their own, and
behind players with wheat. Finding ways and pushing each other cost the most.
