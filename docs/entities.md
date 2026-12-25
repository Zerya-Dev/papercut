# Entities

`pkg/entity` moves mobs and items, lets mobs think and finds their way. It knows blocks only through its trait `Terrain`,
so its tests need no world. `World.herd` and `World.drops` in `pkg/world` hold them all, `pkg/world/mobs.blood` connects
the two packages, and `pkg/net/mobs.blood` tells players about them.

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

## Players

Players are not saved yet: whoever leaves loses what they carry, and comes back as somebody new.

## Recordings of vanilla

`pkg/driver/recorded` has mobs and items as they were on vanilla, with a seed and every value of every tick, and
`recorded/food` the same for hunger and health. The tests want them exactly equal. A mob without a recording is not done.
`PAPERCUT_RECORDED` and `PAPERCUT_RECORDED_FOOD` name folders with more recordings:

```bash
PAPERCUT_RECORDED=/path/to/folder blood test pkg/driver -k vanilla
```

What players see is compared by the MPT tests `cow`, `breeding`, `entities`, `players` and `survival`.

## Speed

`blood run --release measure.main -- mobs 1000` measures a tick with that many cows: without a mind, on their own, and
behind players with wheat. Finding ways and pushing each other cost the most.
