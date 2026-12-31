# Entities

`pkg/entity` moves mobs, items and falling blocks, lets mobs think and finds their way. It knows blocks only through its
trait `Terrain`, so its tests need no world. `World.herd`, `World.drops` and `World.falling` in `pkg/world` hold them
all, `pkg/world/mobs.blood` connects the two packages, and `pkg/net/mobs.blood` and `things.blood` tell players about
them.

## A new mob

A kind of mob is a file in a data pack that names its sounds and food and puts together parts, habits and goals. Start
from [cow.json](../packs/papercut/data/papercut/papercut/mob/cow.json), the fields are in [data-packs.md](data-packs.md).
Only what no kind does yet needs code:

- **Parts** are what only some kinds have, like wool. A field is one line in the struct of its part in
  `pkg/entity/parts.blood`. `@Saved(name: "Color")` is its name in saved worlds, and a field without it begins anew when
  the mob is loaded. A new part is a struct there, a variant of `Part` and a field of `Parts`. `pkg/net/parts.blood` says
  what clients see of it, the compiler asks for that. Its defaults have to be what clients assume.
- **Habits** are what a mob does by itself, like growing up. A new one is a file in `pkg/entity/habits/` with a struct for its
  numbers in JSON, a variant of `Habit`, and its arms in `habits.blood`. Now all of them act at the end of the turn. One that
  acts at another point of the tick, or at birth, needs a function like `Habit.end_turn` that is called there.
- **Goals** are what a mob decides. A new one is a file in `pkg/entity/goals/` with a struct for its numbers, `wants` (does it
  begin, does it go on) and `does` (start, act, stop), a variant of `Task`, and its arms in `goals.blood`. `Memo` is what
  it remembers, also while it does not run.

In JSON a part, a habit and a goal have the name of their variant in small letters: `FollowParent` is `follow_parent`.

Two rules keep a mob equal to vanilla:

- Each mob draws random numbers from one source of its own, in vanilla's order. A change of the order is a bug, even if
  nobody can see it. So a goal also has to draw a number that it then does not use.
- Ids decide who acts first and in which ticks a mob thinks. Players, mobs, items and even the orbs of experience that do
  not exist yet take theirs from one counter.

## Falling blocks

`pkg/entity/falling.blood` moves them, and `pkg/world/falling.blood` knows when a block starts to fall and what becomes
of it when it lands. The numbers of each block are in its family. A block looks below itself only when it is placed or
hears from a neighbour, so sand that hangs in the air of a generated world stays there until then, as in vanilla.

`World.water_on_way` is where water ends a fall, and `is_beside_water` where it hardens concrete powder.

## Players

Mobs and items are saved with their chunk, and players in files of their own, see `pkg/save`. A mob that comes back has a new
number and begins to think anew, as in vanilla.

## Recordings of vanilla

`pkg/driver/recorded` has mobs and items as they were on vanilla, with a seed and every value of every tick, and
`recorded/food` the same for hunger and health, and `recorded/falling` for falling blocks. The tests want them exactly
equal. A mob without a recording is not done. `PAPERCUT_RECORDED`, `PAPERCUT_RECORDED_FOOD` and
`PAPERCUT_RECORDED_FALLS` name folders with more recordings:

```bash
PAPERCUT_RECORDED=/path/to/folder blood test pkg/driver -k vanilla
```

What players see is compared by the MPT tests `cow`, `breeding`, `entities`, `falling`, `players` and `survival`.

## Speed

`blood run --release measure.main -- mobs 1000` measures a tick with that many cows: without a mind, on their own, and
behind players with wheat. Finding ways and pushing each other cost the most. `falling 32` measures a cube of 32 × 32 ×
32 blocks of sand that falls. A block that falls straight down through air takes a short way, `Scene.fall_freely`, which
has to give the same numbers as `move_body`. `drops packed resting 10000 80` lays 10,000 stacks down, 100 on
each block, and ticks 80 times; `measure.main` names the other cases.
