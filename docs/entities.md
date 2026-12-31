# Entities

`pkg/entity` moves mobs, items and falling blocks, lets mobs think and finds their way. It knows blocks only through its
trait `Terrain`, so its tests need no world. `World.herd`, `World.drops` and `World.falling` in `pkg/world` hold them
all, `pkg/world/mobs.blood` connects the two packages, and `pkg/net/mobs.blood` and `things.blood` tell players about
them.

## A new mob

A kind of mob is a file in a data pack that names its sounds and food and puts together parts, births, habits,
goals and uses. Start from [cow.json](../packs/papercut/data/papercut/papercut/mob/cow.json),
the fields are in [data-packs.md](data-packs.md). Size and attributes come from Minecraft.
Only what no kind does yet needs code:

- **Parts** are what only some kinds have, like wool. A field is one line in the struct of its part in
  `pkg/entity/parts.blood`. `@Saved(name: "Color")` is its name in saved worlds, and a field without it begins anew when
  the mob is loaded. A new part is a struct there, a variant of `Part` and a field of `Parts`. `pkg/net/parts.blood` says
  what clients see of it, the compiler asks for that. Its defaults have to be what clients assume.
- **Births** are the random draws when a mob comes into the world. A new one is a file in `pkg/entity/births/` with a struct for its
  numbers and `draw`, a variant of `Draw`, and its arms in `births.blood`. `Rules.bear` runs those of a kind for everybody: the generator,
  spawning, spawn eggs and `/summon`. It takes the source of whoever calls it, so every draw of vanilla has to be there, also one for
  something that Papercut has not got yet. `Birth.note` keeps what no part can hold, only for comparisons with vanilla. What a mob draws from its own source, it draws in `Entities.add`.
- **Habits** are what a mob does by itself, like growing up. A new one is a file in `pkg/entity/habits/` with a struct for its
  numbers in JSON, a variant of `Habit`, and its arms in `habits.blood`. They act at the end of the turn
  (`end_turn`), at its very start (`open_turn`, only if `Habit.opens_turn`), after a fall (`land`) or just before the mob thinks (`before_thinking`). One that acts at another point needs a function like those.
- **Goals** are what a mob decides. A new one is a file in `pkg/entity/goals/` with a struct for its numbers, `wants` (does it
  begin, does it go on) and `does` (start, act, stop), a variant of `Task`, and its arms in `goals.blood`. `Memo` is what
  it remembers, also while it does not run. In the file they stand in the order in which vanilla asks them, which is the order of their
  draws. Only recordings tell it, it is not that of the priorities.
- **Targets** are goals in a second list, `targets`, which is asked before the first one. `nearest` and `hurt_by_target` only set
  `Life.target`, see below.
- **Uses** are what an item in a hand or a dispenser does to a mob. A new one is a file in `pkg/entity/uses/`, a variant of `ItemUse`,
  and its arms in `uses.blood`.

A goal in `Act`, or a habit in `end_turn`, changes the world with a `Wish` in its `out`: a loot table falls down, a block breaks or becomes
another one. Its turn stops right there, `World.grant` in `pkg/world/births.blood` carries the wish out and knows the rules of the game, and
the turn goes on with `hears` of the same goal or habit, which learns whether it was done. So everything happens in vanilla's order. A new kind
of wish is a variant of `Errand` in `pkg/entity/wishes.blood` and its arm in `World.grant`.

`Scene.sky` is what the hour does to light and monsters, from `pkg/world/daylight.blood`. `Scene.light` works out the light of one cell when
somebody asks, because the world does not keep it.

In JSON all of them have the name of their variant in small letters: `FollowParent` is `follow_parent`.

Two rules keep a mob equal to vanilla:

- Each mob draws random numbers from one source of its own, in vanilla's order. A change of the order is a bug, even if
  nobody can see it. So a goal also has to draw a number that it then does not use.
- Ids decide who acts first and in which ticks a mob thinks. Players, mobs, items and even the orbs of experience that do
  not exist yet take theirs from one counter.

## Mobs that come and go by themselves

`Entities.populate` in `pkg/entity/populate.blood` does what vanilla does for one chunk and one category in a tick, and `World.run_chunks` in
`pkg/world/spawning.blood` decides which chunks and categories have their turn. The packs say who lives where: biomes in `Rules.habitats`,
and structures in `Rules.dens`. A chunk keeps the boxes of such structures in `Column.lairs`, saved as `papercut:lairs`; those of vanilla's files
are not known. Where a kind may stand is `appears` in its file, used by the generator too, and a rule that no field can say is a variant of
`Custom` in `customs.blood`. A sketch is drawn and born like any other, but stays outside and does not count.

- `season.blood` has what the clock and the rules mean for births. `Column.lived` are the ticks that players were near a chunk, vanilla's
  `InhabitedTime`, which makes monsters stronger.
- Spawner blocks are in `pkg/world/spawner.blood`. They run with the other block entities.
- Phantoms, patrols, cats, sieges and traders belong after `run_random_ticks` in `engine.blood`. None of them is there yet.
- Who goes away, and when, is near the end of a turn in `entities.blood`.
- `measure wild "X Y Z"` tells what it costs, with a player at midnight in a generated world.

## Mobs that fight

`Life.target` is the id of a player or a mob, 0 is nobody. An alarm sets it without a goal that runs: `hurt_by_target` leaves it
in `Mind.alarm`, and `Entities.alert` tells the others when the turn of the mob ends. `Thinker.prey` are the mobs near it that one of its
`nearest` could want, and `rivals` the one that it attacks and the one that hurt it. `Other` is what a goal sees of a player and of a mob alike. `Life.foe` is who hurt it, for 100 ticks.

`attack` runs to the target and hits it with `Errand.Strike`. `World.strike` in `pkg/world/strikes.blood` has everything that follows, for players
and mobs. A mob that fights in another way needs a goal like `goals/attack.blood`, and an errand if it does something new to the world.

A thrown player moves where his client says, but `Player.drift` follows vanilla's idea of his velocity, because it decides how he pushes mobs.

Missing, each with a TODO: `universal_anger`, the goal for spears (one hits like with any item), ways through villages, turtle eggs, and zombies
that a hurt one calls on hard. That one only draws its chance: the rest needs the rule for darkness of natural spawning.

## What mobs hold and wear

There is one model for players and mobs, by the eight places of `item.PLACE_NAMES`. An item says itself where it goes, what it adds there and
what its enchantments do. What a kind does differently is `equipment` in its file.

- `pkg/entity/attire.blood` notices once per tick what changed and moves the modifiers, `harm.blood` has the protection of armour and enchantments,
  and `Shelf.after_blow` in `pkg/item` what enchantments do after a blow. Players and mobs share all of it. Only the armour of players wears when they are hit.
- `Life.gear` in `gear.blood` is empty for a mob that has nothing, so that it costs nothing. A mob without `Gear` has the usual chances to drop
  something, and players see nothing on it.
- `Entities.put_on` is for everything that puts something on a mob while the world runs. Births, files and `/data` use `Entities.dress` or
  `Life.change_all`, which make no sound. What changed works from the next turn of the mob on.
- An `item.Stack` belongs to the variants of the world. So a birth, a file and another thread have `KeptGear`, and `World.clothe` turns it into stacks.
- A dying mob draws what it lets go in `Life.drop_gear`. That waits in `Gear.fallen` until the world has dropped the loot table.
- `World.hurt` is for everything that somebody or something does to a `Being`. Its `Culprit` says who is to blame and what hit: the first counts for
  difficulty, experience, the loot table and the news of a death, the second for the throw and for what its weapon does to armour.
- `World.strike` works for a `Being`, a player or a mob, and so do the slots of commands in `commands/slots.blood`.
- Enchantments of a birth come from `Rules.lucks`, because `pkg/entity` and the generator do not know the items of the packs otherwise.

## Who sits on whom

`Rides` in `pkg/entity/rides.blood` is the only place that knows it, by the numbers of entities, which players have too. `Entities.mount` and
`Entities.dismount` change it, or `World.get_on` and `World.get_off` for a player, whose client has to hear where he is.

- Whoever rides has no turn of his own in the list: he acts right after his vehicle, see `Entities.waiting`. A player on a mob is a wish of the
  mob, `Errand.Carry`. While nobody rides, all of this costs one question for each mob.
- While the first rider thinks, `Mind.course` is that of its vehicle, if both have a mind and its kind steers (`Entities.led_by`). So goals lead the
  vehicle without knowing it. Every other rider keeps a way of its own, although its seat keeps it where it is.
- Clients are told about mobs before players have their own turns. What a player does to a vehicle in his turn is therefore told in the next tick:
  `World.keep_late` keeps who sat there, and `pkg/net` asks `World.shown_riders`.
- What a kind says about it is `riding` in its file. Where somebody gets off is `landing.blood`.
- `Birth.riders`, `Spawn.riders` and `KeptMob.riders` hold a whole tower. `Entities.add_tower` gives out the numbers in vanilla's order.
- The client of a player who steers moves the vehicle. `World.accepts_drive` checks it, beside the check of his own way in `moves.blood`.
- A tower with one player in it is saved with him (`Belongings.ridden`), any other with its chunk.

## Falling blocks

`pkg/entity/falling.blood` moves them, and `pkg/world/falling.blood` knows when a block starts to fall and what becomes
of it when it lands. The numbers of each block are in its family. A block looks below itself only when it is placed or
hears from a neighbour, so sand that hangs in the air of a generated world stays there until then, as in vanilla.

`World.water_on_way` is where water ends a fall, and `is_beside_water` where it hardens concrete powder.

## TNT

`pkg/entity/tnt.blood` moves TNT that burns and counts its fuse. `pkg/world/tnt.blood` has every way to light it: `light_tnt` for a
block that goes, `prime` for a cell where none is any more. Falling blocks and TNT take turns by their numbers in `run_loose_blocks`,
and mobs, items and orbs act in between.

## Projectiles

A kind is a file in a data pack: its numbers, how it is thrown, and `hits`, the pieces that run in order when it hits. The fields are in
[data-packs.md](data-packs.md). A bow is a file in `launcher`. Code is only needed for a hit that no piece does yet: a struct in
`pkg/entity/projectile.blood`, a variant of `Impact`, and its arm in `pkg/world/projectile_hits.blood`.

- `pkg/entity/flight.blood` flies one tick and says what is in the way. It changes nothing else, and it has vanilla's digits.
- `pkg/world/projectiles.blood` gives turns, by number among falling blocks and TNT, and knows owners.
- `pkg/world/shots.blood` has all who shoot: hands, bows and dispensers.
- `pkg/world/shot_blocks.blood` is what blocks do when they are hit. `when_shot` in the block's family names it, so a projectile never
  asks which block it hit.

## Vehicles

What carries somebody without being alive. A kind is a file in a data pack, see [data-packs.md](data-packs.md). `Vehicles` is a list beside the
mobs in `Entities`, so whoever asks for a rider, a seat or a box finds both. A world without them pays nothing.

- `pkg/entity/vehicle.blood` has the kinds and what all vehicles share: seats, slots, loot, and `Wear`, the blows that they took.
- `pkg/entity/boat.blood` is what only boats do: the place where one is, friction, floating, paddles. `aboard.blood` is who gets in, out or is
  pushed.
- `pkg/entity/cart.blood` is what only carts do: rolling on rails and beside them, taking in who is in the way, pushing others. A rail is a `Track`
  of the ground: its shape, whether it drives or commands, and whether it has power.
- `pkg/world/carts.blood` and `fuel_and_fuse.blood` are what the world does with a cart after it rolled: rails that feel it, hoppers, fuel, TNT.
- `pkg/world/vehicles.blood` gives turns, by number among falling blocks. Boats are in the way of others: `World.add_hulls` puts their boxes
  behind those of moving blocks, and `solids_for` finds what stops one of them.
- `pkg/world/vehicle_blows.blood` breaks them, `vehicle_placing.blood` puts them down for hands and dispensers, and `holds.blood` opens them.
- Hoppers and droppers find a vehicle with slots where there is no container: `World.hold_around`.
- The server never moves a vehicle that a player steers. `World.drive` takes the way that his client sends, or puts it back.

## Explosions

`World.explode` in `pkg/world/blast.blood` takes a `Blast`: where, how strong, whether TNT, a mob or a block explodes, and who did it.
It knows nothing of TNT, so a new source only makes a `Blast`. `BlastCause` decides which rules count for the blocks.

- `rays.blood` finds the cells. Each ray draws one number, so the state of the world's random numbers afterwards does not depend on
  what stands around. `Blocks.shelter` holds what a ray pays, by state.
- `blown.blood` hurts and throws. `Scene.exposure` in `pkg/entity` counts how much of a body the center sees.
- `World.raze` takes the blocks, in the order of a Java `HashSet` (`hash_order.blood`) that is shuffled then. Every drop, and every
  slot of a container, draws its place even if nothing is there.

Many explosions in one tick share work, and all of it ends with `World.end_blasts`:

- `pkg/entity/crowd.blood`: TNT with the same place and velocity is thrown as one. Whatever else touches TNT during the turns has to
  call `PrimedTnts.leave` first, because until then its velocity in the list is an old one.
- `blast_cells.blood` keeps what rays pay in the cells around, and reads `World.changes` to see what is different since.
- `blast_heart.blood` knows which cells rays take first while there is only air, so they start behind these.

`World.short_ways` turns this off. `short_ways_tests.blood` compares random scenes with and without it, to the last digit.

What a moving piston does to anything is in `pkg/entity/push.blood`, and what honey does in `honey.blood`.

## Players

Mobs and items are saved with their chunk, and players in files of their own, see `pkg/save`. A mob that comes back has a new
number and begins to think anew, as in vanilla.

Which fields an entity has stands in one place, `pkg/world/entity_fields.blood` and `player_fields.blood`: saved worlds and
`/data get entity` both take them from there. A new field of a part is there by itself.

Spawn eggs are in `pkg/world/eggs.blood`: where the mob appears, and what the components and `entity_data` of the item put
over its birth.

## Recordings of vanilla

`pkg/driver/recorded` has mobs and items as they were on vanilla, with a seed and every value of every tick, and
`recorded/food` the same for hunger and health, and `recorded/falling` for falling blocks. The tests want them exactly
equal. A mob without a recording is not done.
`recorded/goals` has sheep, chickens, pigs and zombies with their goals. `PAPERCUT_RECORDED`, `PAPERCUT_RECORDED_FOOD` and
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
each block, and ticks 80 times; `tnt 1000` lets so much TNT
explode in one place, in water and in stone, and `tnt block` lights a block of 50 × 10 × 50 in one corner. `measure.main` names the other cases.
