# Entities

`pkg/entity` moves mobs, items and falling blocks, lets mobs think and finds their way. It knows blocks only through its
trait `Terrain`, so its tests need no world. `World.herd`, `World.drops` and `World.falling` in `pkg/world` hold them
all, `pkg/world/mobs.blood` connects the two packages, and `pkg/net/mobs.blood` and `things.blood` tell players about
them.

## A new mob

A kind of mob is a file in a data pack: its size, attributes, sounds, food, young and goals. Start from
[cow.json](../packs/papercut/data/papercut/papercut/mob/cow.json), the fields are in [data-packs.md](data-packs.md).

A goal that does not exist yet needs code: a variant of `Task` and its file in `kinds.blood`, and an arm in `can_start`,
`goes_on`, `start` and `act` in `mind.blood`. Goals of company with others of the kind are in `young.blood`.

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
