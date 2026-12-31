# Data packs

Minecraft's own data packs leave out what its code knows about blocks and biomes. Papercut adds eight kinds of
files for that, below `data/<namespace>/papercut/`. `just build` writes the first three, the names and the climates for
vanilla, see [extractor.md](extractor.md).

`"extracted_from_minecraft"` marks generated files. It means nothing to the server, and other packs do not need it.

## Facts

A fact is one value for all states of a block, or an object with one value per variant, as in a blockstate file:

```json
"light_emission": { "lit=true": 15, "lit=false": 0 }
```

The names list only the properties that matter, in the block's order, and every combination of their values is there.
A value itself is never an object. A fact that has its default for every state is left out.

Sides are listed in the order down, up, north, south, west, east.

## `block/<name>.json`

| field | meaning |
| --- | --- |
| `id`, `first_state` | the client's numbers, only for blocks that it knows |
| `properties` | each property with its values. In the states of a block the last property changes fastest |
| `default_state` | one value per property |
| `shape` | a file in `block_shape`, `minecraft:cube` if left out |
| `family` | a file in `block_family`, see below |
| `looks_like` | a fact: the state of Minecraft that clients see instead, like `minecraft:oak_log[axis=x]` |

| fact | default | meaning |
| --- | --- | --- |
| `air` | false | |
| `fluid` | `""` | for example `minecraft:water`. A level below 8, or falling, makes it `minecraft:flowing_water` |
| `fluid_level`, `fluid_falling` | 8, false | level 1 to 8 |
| `sound_set` | `""` | a file in `block_sound_set` |
| `map_color` | 0 | number of the colour on maps |
| `hardness` | 0 | -1 is unbreakable |
| `blast_resistance` | 0 | |
| `needs_tool` | false | drops nothing without the right tool |
| `loot_table` | `<namespace>:blocks/<name>` | `""` for none |
| `block_entity` | `""` | type of the block entity |
| `burns_from_lava` | false | |
| `catch_chance`, `burn_chance` | 0 | for fire next to it |
| `friction` | 0.6 | |
| `speed_factor`, `jump_factor`, `fall_factor` | 1 | `fall_factor` is the part of the height that counts for a fall |
| `bounce` | 0 | |
| `push` | `push_pull` | what a piston does: `push_pull`, `push`, `popped`, `immoveable` |
| `instrument` | `harp` | of a note block above |
| `random_offset` | `[]` | how far the block is moved at most, to the side and down, in blocks |
| `shape_needs_code` | false | the shape also depends on the world or on who asks |
| `random_ticks` | false | |
| `comparator_reads` | false | the server only looks at `comparator` of the family and of the data |
| `gives_signal` | false | is a redstone source by nature |
| `light_emission` | 0 | |
| `occludes` | true | may hide its neighbours and stop light |
| `skylight_passes` | false | |
| `light_uses_shape` | false | light looks at the occlusion shape, side by side |

The default of these is a rule:

| fact | default | meaning |
| --- | --- | --- |
| `light_dampening` | 15 if opaque, else 0 if `skylight_passes`, else 1 | |
| `closed_faces` | the sides that the occlusion shape covers, if `occludes` and `light_uses_shape`; else `[]` | sides that let no light through |
| `conductor` | the collision shape is the full cube | carries redstone |
| `legacy_solid` | the collision shape is the full cube | an old flag that signs, banners and fluids ask for |
| `spawnable` | `sturdy_full` has `up`, and `light_emission` is below 14 | true, false, or a list of the entity types that may spawn on it |
| `path_land`, `path_air` | the collision shape is not the full cube | mobs find a way through it |
| `path_water` | the fluid is water | the same for swimming |

These always follow, so there is no field for them:

- opaque: `occludes`, and the occlusion shape is the full cube
- replaceable: the block is in the tag `minecraft:replaceable`
- large collision shape: a box reaches out of the block

The extractor stops if one of them, or the rule for `closed_faces` or `sturdy_full`, is wrong for a state of vanilla.

## `block_shape/<name>.json`

Blocks with the same shapes share a file. A shape is a list of boxes `[x1,y1,z1,x2,y2,z2]` in sixteenths of a block.
`[]` is empty, and 64 boxes are the most. A box may reach out of the block. All packs together can have 65,536
different shapes. All fields are facts:

| fact | default | meaning |
| --- | --- | --- |
| `outline` | the full cube | what a player aims at |
| `collision` | `outline` | |
| `support` | `collision` | what other blocks can stand on |
| `occlusion` | `outline` | hides neighbours and stops light |
| `interaction` | `[]` | a further shape to aim at |
| `sturdy_full` | the sides that `support` covers completely | sides with full support |
| `sturdy_center`, `sturdy_rigid` | `sturdy_full` | sides with support in the middle, or at the rim |
| `follows_offset` | false | the shapes move with `random_offset`, always in all states |

The vanilla pack writes `closed_faces` and `sturdy_full` also where the rule gives the same, except for no side in
the first and all sides in the second.

Shapes leave out `random_offset`. For `shape_needs_code` they are the ones without a world and a viewer.

## `item/<name>.json`

Every item has one. The fields of blocks are only there if the item places one.

| field | default | meaning |
| --- | --- | --- |
| `id` | | number in the client's item registry |
| `title` | `item.<namespace>.<name>` | the key of its name in the client's language file |
| `rarity` | `common` | `uncommon`, `rare` or `epic`, for the color of its name |
| `stack` | 64 | how many lie in one slot |
| `durability` | | how much use it takes before it breaks |
| `tool` | | how fast it digs which blocks, and which drop something for it, as in the game's `minecraft:tool` |
| `wear_by_hit` | 0 | how much a hit wears it |
| `worn_on` | | the slot for armor |
| `food`, `consumable` | | how much it feeds, and how long one eats it, as in the game's components of these names. What `on_consume_effects` says is missing |
| `resists` | | the tag with the kinds of damage that do nothing to it while it lies around |
| `leaves` | | the item that stays after a meal, like a bowl |
| `places` | | the block |
| `wall` | | the block that goes to a wall, or for a hanging sign the one at a side |
| `kind` | `plain` | `standing_or_wall`, `banner`, `player_head`, `hanging_sign`, `two_high`, `operator`, `on_fluid`, `scaffolding`, `bucket` |

## `names/entity_type.json` and `names/mob_effect.json`

`values` lists the names of all kinds of entities and of all effects, so that commands can tell when one is wrong.

## `diving_gear/<name>.json`

What gives Water Breathing to whoever wears it with the eyes above water. Ours are in `packs/papercut/`.

| field | default | meaning |
| --- | --- | --- |
| `item` | | its name |
| `ticks` | 0 | how long the effect lasts after diving |

## `block_family/<name>.json`

What the blocks do. The code has a list of behaviours, and a family gives one of them to blocks, with its numbers.
Our own families are in `packs/papercut/`.

| field | default | meaning |
| --- | --- | --- |
| `behavior` | | see `behavior_named` in `pkg/world/families.blood` |
| `blocks` | `[]` | names, or patterns with one `*` like `*_door` |
| `delay` | 0 | ticks until a button goes off, a lamp goes dark, a repeater passes on, a detector rail looks again |
| `needs_power` | false | a hand does not open it |
| `sticky` | false | the piston takes its block back |
| `glue` | `""` | `slime` or `honey`: takes blocks along when a piston moves it |
| `surface` | `""` | `slime` slows who stands on it, `honey` holds who slides down its sides, on `powder` only falling blocks stand, `bubbles` carry up, or down with `drag=true` |
| `fall_damage` | 1 | the part of the damage that a fall on it does |
| `slows` | `[1, 1]` | what is left of the next move of someone in it, to the sides and up or down |
| `touch` | `""` | what it does to whoever touches it: `fire`, `campfire`, `lava`, `snow` (freezes and puts out), `water` (puts out), `portal` (see `portal`). Only when `lit` is not `false` |
| `touch_damage` | 0 | how much touching it hurts |
| `touch_heights` | `[16, 16, 16]` | how high `touch` counts, in sixteenths, for `level` 1 to 3 |
| `floor_damage` | 0 | how much standing on it hurts |
| `cools` | false | it is used up when it puts somebody out: a level goes, and at the last one it becomes the default of `partner`; without a `partner` it is gone |
| `filled_by` | `""` | for a cauldron: the full bucket that fills it to `level` 3, and that an empty one becomes then |
| `turns` | `""` | how it faces when a player places it, see below |
| `support` | | what holds it, see below |
| `breaks_after` | 0 | ticks between losing its support and breaking |
| `falls_after` | 0 | ticks until it falls when nothing is below it |
| `shatters` | false | it breaks where it lands |
| `fall_hurts` | `[0, 0]` | the damage for each block that it fell, and the most |
| `tip_hurts` | `[0, 1]` | for a fall onto a standing tip: blocks that are added to the height, and the part of the damage |
| `wears_into` | | what a hard fall can make of it, `""` for nothing. Without this field no fall wears it |
| `land_event`, `break_event` | 0 | the number of the event that clients play when it lands, or when it breaks instead |
| `any_side` | false | looks at its support again when any neighbour changes, not only when the support does |
| `stays` | false | asks for support only when it is placed |
| `water` | `""` | `full`: `waterlogged` in falling water too, `any`: in flowing water too, `only`: fits nowhere but in full water, `never`: fits into no fluid, `none`: never `waterlogged` |
| `keeps_dry` | false | no fluid flows into it, and a bucket changes it only for creative players, if it can be `waterlogged` |
| `dries` | false | random ticks dry it when no water is near, and then turn it into `partner`; it needs `moisture` |
| `placed` | `""` | what differs from the default state when an item places it, like `age=4` |
| `partner` | `""` | the block it turns into: the body of a tip, the stem below a leaf, dirt for farmland, the frame of a portal. A `*` is what the pattern in `blocks` stands for |
| `fruit` | `""` | what grows at the end of an attached stem |
| `adds` | false | the same item goes into the same cell, for example a second candle |
| `click` | `""` | what a click does if nothing else handles it: `nothing` (and nothing is placed), `nothing in front`, `next PROPERTY`, `eat PROPERTY`, `plant` (into a pot), `sign` (opens the editor or takes dye), `disc`, `pot`, `books`, `shelf`, `lectern` and `campfire` (take the held item or give one back), `eye` (see `eye`), or the block state that it becomes |
| `portal` | | where it leads: `leads_to` and, from there, `leads_back_to` are dimensions. `arrives` is `portal` (the nearest one of the same block, or a new one with a frame of `partner`) or `platform` (one of `partner` beside the middle, and the spawn point on the way back) |
| `eye` | | for a block with the property `eye`: the `item` that sets it, and the block that it `opens` when twelve of them in a ring look inwards |
| `comparator` | | a fact: the strength that a comparator gives behind the block, instead of its power. `"cart"` asks the cart on it how full it is |
| `picked` | `[]` | components and properties that the item has when a player picks the block, `*` for all components |
| `left_in_creative` | `[]` | the same for a block that breaks in creative mode. Without any of it nothing falls out |
| `when_shot` | `""` | what it does when a projectile hits it: `ring`, `tilt`, `signal`, `break`, `light` (a burning one lights it) or `press` (only one that sticks) |
| `lacks` | `""` | what is missing until it does the same as in vanilla. Players may place it, MPT refuses it in scenes |

A `"family"` in the file of the block itself decides first, then a family that names the block, then the one with the
longest pattern that fits. Two that are equally good are a mistake. A block without a family is there with its facts, but
nobody can place it.

`turns` says how the block faces:

| value | direction |
| --- | --- |
| `along_face` | `axis` along the clicked face |
| `from_face`, `into_face` | out of the clicked face, or into it |
| `as_player`, `to_player`, `clockwise_of_player` | by the body of the player |
| `steps_as_player`, `steps_to_player` | the same as `rotation` in 16 steps |
| `as_look`, `to_look` | by the look, also up and down |
| `from_holder`, `into_holder` | away from the first side that holds it, or towards it |
| `from_face_against_own` | out of the clicked face, but against the same block that points here |
| `from_block` | away from the first side where nothing else could be placed |

`support` names one side and what is enough there. `except` lists blocks that never hold it:

```json
"support": { "below": ["center", "#minecraft:dirt", "minecraft:clay"], "except": ["#minecraft:ice"] }
```

Sides are `below`, `above`, and by the facing of the block `front` and `behind`. Besides blocks and tags there are `full`,
`center` and `rigid` (the sturdy sides from above), `legacy_solid`, `floor` (the collision shape is full there), `top` (it
is not empty there), `water` (a source) and `anything` (no air).

## `block_data/<name>.json`

What blocks keep beside their state, like the text of a sign. `block_entity` in the file of a block names the kind, and our
own files are in `packs/papercut/data/papercut/papercut/block_data/`.

| field | default | meaning |
| --- | --- | --- |
| `block_entity` | the name of the file | the kind |
| `id` | | number in the client's registry of block entities |
| `slots` | 0 | how many stacks it holds, in `Items` or in its only field of the kind `item` |
| `comparator` | `""` | what a comparator reads in it: `slots` (how full they are), `used slots`, `from behind` (which ones, only behind the block), `last slot`, `successes`, `song`, `page`, or `cart` (the slots of a vehicle on it) |
| `untold_slots` | `[]` | slots that `/item` changes without telling comparators, as in vanilla |
| `works` | `""` | what it does by itself: `hopper`, `furnace`, `blast_furnace`, `smoker`, `campfire`, `crafter` or `spawner` |
| `hoppers` | `""` | what hoppers and droppers can do with its slots: `all`, `no_boxes` (all, but no shulker boxes go in), `furnace`, `brewing`, `crafter`, `discs`, `books`, or nothing |
| `dispenses` | `""` | the list in `dispense_behavior` that counts for every item. Without it each item has its own |
| `spills` | `around` | where the stacks fall when the block breaks: `around`, `on_top`, `in_front` or `nowhere` |
| `components` | | which component of an item becomes which field and back, like `{"custom_name": "CustomName"}`. `slots` and `loot` are fields of their own form |
| `for_operators` | false | `block_entity_data` of an item counts only for operators in creative mode |
| `new` | `{}` | the data of a new block, written as in commands |
| `missing` | `new` | fields that are something else when data comes without them |
| `with_stack` | `[]` | fields that are only there while the only stack is, like the page of a book |
| `kinds` | | the kind of a field, if `new` has none or does not show it: a type of NBT, `message`, `item`, `sign_text`, `counts` (numbers by ids), `uuid`, `place` (three numbers), `slots` (numbers of slots), `beacon_effect`, `vault` or `any`. Bytes are 0 or 1 |
| `unread` | `[]` | fields that show something and cannot be brought |
| `is_container` | true | whether `/item` finds its slots |
| `sent` | `[]` | the fields that clients see, or `all` |
| `resolves_books` | false | names and scores in a written book are worked out when it is put in |

The server only stores what differs from a new block. A field that nobody named here goes away when a command brings it and
stays when it comes from a saved world.

## `window/<name>.json`

What opens when a player clicks a block.

| field | default | meaning |
| --- | --- | --- |
| `type`, `title` | | the client's names for the window and its title. The block's own name replaces the title |
| `double_type`, `double_title` | | the same for a double chest |
| `stacks` | `block` | whose items it shows: `block`, `lectern` (its only one), `ender_chest` (the player's own), `vehicle` or `table` (they lie there while the window is open) |
| `slots` | 0 | how many a `table` has. For a `block` its data says it. A `table` without `lacks` and `makes` is a crafting table |
| `makes` | `""` | what is made on a `table`: `stonecutter`, `smithing` or `grindstone` |
| `keeps_boxes_out` | false | shulker boxes do not go in |
| `values` | `[]` | the numbers that the client draws, like a flame: each is a number or the name of a field of the block. On a `table` it is `chosen` (the button of a stonecutter) or `refused` (1 if nothing can be made of a full smithing table) |
| `room` | `""` | what must be free to open it: `above` for a chest, `lid` for a shulker box |
| `lid` | `""` | its sounds without `.open` and `.close`. A block with a lid shows clients how many look into it |
| `gives_power` | false | one level for each player who looks into it |
| `lacks` | `""` | what is still missing. The items are shown, a click only says "Papercut has no ... yet" |
| `blocks` | | blocks that open it, `*` stands for any text |

## `mob/<name>.json`

A kind of mob, for example [sheep.json](../packs/papercut/data/papercut/papercut/mob/sheep.json). `entity` is its name in
Minecraft without `minecraft:`. What Minecraft knows about the kind stands in `entity/<name>.json`, with that name: its size,
attributes, spawn egg and so on. Those fields lie under the ones of `mob/`, whichever pack they are in, and of `attributes`
and `young` each part counts for itself. A kind can also have everything in `mob/`.

| field | meaning |
| --- | --- |
| `sounds` | `volume`, `step_volume`; `category` (`neutral` or `hostile`); `small_fall`, `big_fall`, `swim` and `splash`, if they are not the usual ones. Without `sound_variants` also `hurt`, `death`, `ambient` (without it the kind is silent) and `step` (without it the block below is heard) |
| `variants`, `sound_variants` | `registry` with a file for each look or voice, for example `cow_variant`, and the `usual` one. Need the part `variant` |
| `young.modifiers` | what changes the attributes of a young one that stays young: `attribute`, `id`, `amount` and `operation` |
| `ambient_interval` | ticks until it can be heard again |
| `experience`, `experience_of_young` | the least and the most for an adult; a number for a young one, which only then leaves loot too |
| `experience_of_mount` | the number for one that a jockey rode (`IsChickenJockey`) |
| `food` | items or tags that make it fall in love or grow. Needs the part `growth` |
| `appears` | where a new one looks for a place: `on` a block of the tag, with `least_light`, so far `from_sea` or up to `below_sea` above it; `there` has another `on` for some `biomes`; it `likes` a block; one in `absent_one_in` stays away. For spawning during the game also `custom`, a rule of its own like `dark` or `slime`, with `home` for biomes with an exception; `liking` (`bright`, `dim` or `anything`), which also decides where it strolls; `most` of them at once in a chunk; and `most_light`, `never_on`, `within`, `under`, `over_water`, `on_firm`, `stays_on`, `one_in`, `is_peaceful`, `from_afar` and `room`, which `pkg/entity/arrival.blood` explains |
| `unharmed_by` | what others would not begin in: `heat`, `wither_rose`, `berry_bush`, `cactus`, `powder_snow` |
| `braves_falls` | it jumps down as deep as its health allows while it has a target |
| `trophies` | the loot table that a charged one rolls about the first whom its explosion kills. Needs the part `creeper` |
| `is_sketch` | the server does not have this kind, see below |
| `equipment` | what is special about its [eight places](entities.md#what-mobs-hold-and-wear) `mainhand`, `offhand`, `feet`, `legs`, `chest`, `head`, `body` and `saddle`: `only_grown` (places that young ones cannot use), `by_hand` (a player fills them with a click), `from_dispensers` (dispensers fill them also if it does not pick up things), `sounds` (what it sounds like in place of the item, by the sound of the item), `refuses` (items or tags that it never picks up), `young_rider_refuses` (the same for a young one that rides) and `prefers` (better in its hand than all others) |
| `riding` | who sits on it and how it sits itself, see below |
| `path_costs` | by kinds of ground from `pkg/entity/step.blood`; below 0 the mob never goes there |

`parts` lists what it has beyond other mobs: `growth` (it can be young), `love`, `variant`, `wool`, `eggs`, `steering` (a rider
can make it rush, see `riding`), `creeper` (it can explode and be charged) and `zombie` (young for good, doors, and how long it has been under water).

`riding` has no counterpart in the facts of Minecraft, so its numbers are measured, with all the digits that vanilla has:

| field | default | meaning |
| --- | --- | --- |
| `seats` | the top of its box | where riders sit, one for each in their order and the last one for all others: `up` from its feet, and `back` |
| `seats_of_young` | `seats` | the same on a young one |
| `own_point`, `own_point_of_young` | 0 | how far above its own feet it touches the seat of somebody else |
| `puts_down_beside` | false | who gets off comes to stand beside it, and not on its top |
| `turns_riders` | false | the bodies of its riders turn with it |
| `steered_with` | | a player steers it with a saddle and this `item` in a hand. Using it wears it by `wear`, makes the mob rush for `rush_least` ticks and up to `rush_spread` - 1 more, and `leaves` another item once it is worn out |

`births` are the draws when a mob comes into the world, in the order of vanilla: `basics` (how far it follows, its better hand),
`look`, `voice`, `wool` (colors by biome), `young`, and for monsters `picks_up`, `zombie`, `gear`, `hand` (one of two things in
it), `hold` (one thing, always or with luck), `pieces` (armour, each by itself), `enchants`, `pumpkin` and `strength`. `number`
and `coat` draw a field that no part has yet, `coat` by the biome. A few belong to one kind or its kin: `steed`, `load`, `horns`,
`mouthful`, `rider`, `mount`, `passenger`, `caravan`, `boon`, `bulk`, `leader`, `bones`, `piglin`, `school` and `treat`. A number that ends in `by_strain` is multiplied by how hard the game is at that place, from 0 to 1.

`habits` are what it does by itself, in this order: `swell` (counts up to the explosion and back at the very start of its turn, with a `sound`
as it begins, needs `creeper`), `grow_up` (needs `growth`), `calm_down` (love goes by, needs `love`),
`fall_slowly` (`share` is how much of its speed downwards it keeps in each tick), `lay_eggs` (rolls `loot_table` every `least`
to `least + spread` ticks, needs `eggs`), `burn_by_day` (only for kinds in the tag `burn_in_daylight`; what is on its head
protects it and wears), `tire_by_day` (in bright light it counts `ticks` more as idle) and `pick_up` (takes better things that lie beside it, if
`CanPickUpLoot` says so; every kind of Minecraft has it).

`goals` are what it can want, up to 32. The lowest `priority` wins when two need the same: the legs, the head or a jump. The
goals are `float`, `panic`, `breed` (needs `growth` and `love`), `tempt` (with `items`), `follow_parent` (needs `growth`),
`eat`, `stroll`, `look_at_player` (with `range`) and `look_around`. Those that walk have a `speed`, 1 if it is missing. `eat` takes the
`plants` at its feet or the `turf` below, which becomes `leaves`; it begins in one of `one_in` passes over the goals, or `one_in_when_young`.
Monsters have `attack` (raises its arms `arms_after` ticks, `spreads_fire` when it burns, and only comes close if it is `harmless`), `swell` (stands and
swells from `near` until the target is `far`, needs `creeper`), `break_door` (only on hard, needs `zombie`) and
`trample_turtle_egg` (does nothing yet). Put goals into vanilla's order, because each draws random numbers.

`targets` are goals too, up to 32, with a `priority` of their own. `nearest` looks for `kinds` in one of `one_in` passes; without `must_see` it
finds them behind walls, and with `young_on_land` only young ones out of water. `hurt_by_target` goes for whoever hurt it,
even unseen or far away, unless `spares` has the kind, and calls the kinds in `alerts`.

`uses` are what an item does to it: `shear` (with `loot_table`) and `dye`, each with `items` and a `sound`, and `ignite`,
where `sounds` has other sounds for some of the `items`; dispensers cannot do that one.

```json
{
  "parts": ["wool"],
  "births": [{ "birth": "basics" }],
  "habits": [{ "habit": "fall_slowly", "share": 0.6 }],
  "goals": [{ "goal": "stroll", "priority": 5, "speed": 1.0 }],
  "uses": [{ "use": "dye", "items": ["#minecraft:sheep_wool_dyes"], "sound": "minecraft:item.dye.use" }]
}
```

New ones need code, see [entities.md](entities.md).

A file with `"is_sketch": true` is a kind that new chunks have in Minecraft and Papercut has not: nobody can summon or meet it, but the
generator looks for its places and draws its birth, because all mobs after it depend on that. It only needs `parts`, `appears` and
`births`. Take the line out and add the rest, and the server has the kind. One without any file counts as a sketch with `basics`.

## `projectile/<name>.json`

A kind of projectile, see [entities.md](entities.md).

| field | default | meaning |
| --- | --- | --- |
| `entity` | | the name without `minecraft:` |
| `width`, `height`, `eye_height` | | in blocks |
| `tracking_range`, `update_interval` | | in chunks and in ticks |
| `item` | | what it is made of, and what clients see |
| `other_items` | `[]` | more items that make one, like the coloured eggs |
| `throw` | | only for items that a hand throws: `speed`, `spread` and `sound`. `by_player` hurts in the name of the thrower |
| `flight` | | `gravity`, `drag`, `drag_in_water`. With `moves_first` it moves before drag and gravity, as arrows do |
| `signal_ticks` | 8 | how long a target gives a signal after it |
| `hits` | `[]` | what happens when it hits, in this order |

| piece of `hits` | fields |
| --- | --- |
| `strike` | hurts by its speed: `harm`, a kind of damage, `damage` per block and tick, `sound` |
| `hurt` | hurts by a fixed number: `harm`, `damage`, and `against` with other numbers for kinds of mobs |
| `stick` | stays in a block: `life` in ticks, `shake`, `sound` |
| `hatch` | brings young of `mob`: one time in `one_in`, and then `many` instead of one in `many_in` |
| `teleport` | takes its owner there: `harm`, `damage`, `sound`, and with `guest_chance` a `guest` |
| `burst` | shows its pieces and is gone |

## `vehicle/<name>.json`

Kinds of vehicles that differ only in their name, see [entities.md](entities.md).

| field | default | meaning |
| --- | --- | --- |
| `entities` | | their names without `minecraft:`. The items that place them, and that they break into, have the same ones |
| `width`, `height`, `eye_height` | | in blocks |
| `tracking_range`, `update_interval` | | in chunks and ticks: who sees it, and how often clients hear of its way |
| `seats` | | `count`, and in blocks: `up` above its place, `alone` ahead of it for one rider, `two` for each of two, `animals_ahead` more for animals. `look` is how many degrees a player turns his head to each side |
| `slots`, `window` | 0, none | how many stacks fit into it, and the full name of the file of the window that shows them |
| `boat` | | it floats: the sounds of its paddles `in_water` and `on_land` |
| `cart` | | it rolls on rails, and is in nobody's way. Every part can be left out: |
| `cart.takes_in` | false | who is in its way sits down in it |
| `cart.slows_when_full` | false | the fuller it is, the sooner it stops |
| `cart.collects` | false | it takes from containers above it and what lies around, unless an activator rail stops it |
| `cart.display_offset` | 6 | how high in it the block that it shows is, in sixteenths. Clients know the same number |
| `cart.furnace` | | `fuels` (items or tags), the `ticks` that one burns, and the `most` that fit in |
| `cart.explosive` | | the `power` of its explosion, the `fuse` that an activator rail gives it, and the `sound` of lighting it |

A vehicle has either `boat` or `cart`.

## `launcher/<name>.json`

An item that is drawn and let go: `item`, `ammunition` (a tag), `usual` (what flies when a creative player has none), `speed`, `spread`,
`ticks` until it is drawn, `least` (the pull below which nothing flies) and `sound`.

## `entity/<name>.json`

What all mobs of a kind share, one file for each living entity type except the player. `just build` writes them for
vanilla, and the server lays them under the files of `mob/`. A field without a value is left out.

| field | meaning |
| --- | --- |
| `entity` | the name without `minecraft:` |
| `category` | the spawn category, as in the biome files |
| `width`, `height`, `eye_height` | of an adult, in blocks |
| `young` | the same three for a young one, if the kind has a size of its own for it |
| `tracking_range`, `update_interval` | in chunks and in ticks |
| `attributes` | the base value of every attribute that the kind has, by name |
| `fire_immune` | only if true |
| `spawn_placement` | `type` and `heightmap` |
| `spawn_egg` | the item that makes one |

## `biome_list/<name>.json`

Which climate each biome likes, for a dimension whose `biome_source` is `minecraft:multi_noise`. It has the one field
`biomes`, in the form that `biome_source` has for a list of its own:

```json
{
  "biomes": [
    {
      "biome": "minecraft:plains",
      "parameters": {
        "temperature": [-0.4, 0.2], "humidity": 0.0, "continentalness": [0.0, 1.0], "erosion": 0.0, "depth": 0.0,
        "weirdness": [-1.0, 1.0], "offset": 0.0
      }
    }
  ]
}
```

A parameter is a number or a range. When two biomes fit equally well, the order of the list can decide. The `preset` in
`worldgen/multi_noise_biome_source_parameter_list/<name>.json` names the file: `minecraft:overworld` and
`minecraft:nether` are vanilla's, and `mine:islands` is `data/mine/papercut/biome_list/islands.json`.

## `crafting/<name>.json`

What no file of Minecraft says about its recipes. `leaves` names the item that stays in the crafting field when another one
is used up, like the bucket of water. `dyes` has two colors for each value of the component `dye`: `cloth` for leather and
`spark` for fireworks. Recipes themselves are Minecraft's files in `recipe/`. As in Minecraft, one with a mistake refuses
the whole load, and the log names the file and the field.

## `advancement/<name>.json`

Minecraft's own files. All of them load, are shown and can be granted with `/advancement`. They are earned in play if
Papercut knows the trigger **and** every condition of a criterion. If it does not, the criterion waits for nothing.

| Trigger | Conditions |
| --- | --- |
| `tick` | none |
| `inventory_changed` | `items`, `slots` |
| `recipe_unlocked` | `recipes` |
| `changed_dimension` | `from`, `to` |
| `location` | `player`, only with `biomes` |
| `enter_block` | `blocks` |
| `consume_item` | `item` |

A trigger is an entry in `TRIGGERS` of `pkg/item/advancements.blood`, its conditions in `AdvancementReader.waits`, and one
call of `World.heed` where the thing happens. Criteria are found by trigger and subject, such as the item, so that no change
of a slot looks at all of them.

What a player has achieved is in `players/advancements/<uuid>.json` of the world, as in Minecraft.

**Known gap:** all other triggers are missing. Those that Minecraft's own files ask for:

- making and using: `recipe_crafted`, `placed_block`, `item_used_on_block`, `using_item`, `item_durability_changed`, `enchanted_item`,
  `brewed_potion`, `construct_beacon`, `filled_bucket`, `crafter_recipe_crafted`, `player_generates_container_loot`,
  `player_sheared_equipment`
- fighting: `player_killed_entity`, `entity_killed_player`, `player_hurt_entity`, `entity_hurt_player`, `killed_by_arrow`,
  `channeled_lightning`, `lightning_strike`, `target_hit`, `shot_crossbow`, `spear_mobs`, `kill_mob_near_sculk_catalyst`
- moving: `location` with structures or equipment, `nether_travel`, `levitation`, `fall_from_height`,
  `fall_after_explosion`, `slide_down_block`, `started_riding`, `ride_entity_in_lava`, `slept_in_bed`, `avoid_vibration`
- creatures: `bred_animals`, `tame_animal`, `summoned_entity`, `villager_trade`, `cured_zombie_villager`,
  `player_interacted_with_entity`, `thrown_item_picked_up_by_entity`, `thrown_item_picked_up_by_player`,
  `allay_drop_item_on_block`, `bee_nest_destroyed`, `fishing_rod_hooked`, `effects_changed`, `used_totem`,
  `hero_of_the_village`

## Features and structures

Files below `worldgen/` have Minecraft's own format. A type that the generator does not have yet is left out and named once.
Not there yet: what lies in containers, the mobs of spawners, and the entities of templates that are no mobs.
See [world-generation.md](world-generation.md).

## Several packs

From the lowest: vanilla's pack, `packs/papercut`, and then the folders and zip files in `datapacks/` of the world, sorted
by name (`just run --world FOLDER`, `world` if left out). For Mojang's own files the highest pack wins, as in
Minecraft. For the kinds above each **field** comes from the highest pack that has it, so this file is enough to let
glowstone shine less:

```json
{ "light_emission": 7 }
```

Clients take the entries of vanilla's registries (biomes, dimension types, enchantments and so on) from their own copy.
For those that another pack adds or changes the server sends the content, without what only a server needs.
**Known gap:** the server does not check these entries before it sends them. With a wrong or missing field in a biome or an
enchantment nobody can join, and after a `/reload` everybody loses the connection, until the file is repaired and the packs
are loaded again. The log only names files that are no JSON, have a null in a list, or are too large to send.

A block that Minecraft does not have needs `looks_like` and has no `first_state`. For now it only comes into the world by
`/setblock`, because clients have no item for it:

```json
{ "family": "papercut:plain", "looks_like": "minecraft:diamond_block", "light_emission": 15 }
```

`/reload` reads all packs again while the game goes on, also packs that are new in the folder. The new blocks come in
between two ticks. With a mistake in any file everything stays as it was, and so it does when a pack in use is still there
but cannot be read, such as a broken zip or `pack.mcmeta`. A pack that was not in use and cannot be read is left out. The
player who asked is told which pack it is and why.

Blocks keep their state numbers: one whose pack is gone stays in the world, does nothing and cannot be placed until the pack
is back, and one that gets other properties needs a restart. Players in the game get new tags at once. Chunks that a client
already has keep their old height maps when only the tag `blocks_motion_in_heightmap` or the fluid of a block changes. For
new biomes and other registries they see a short loading screen and are back in the same place, with what was in their
hotbar.

Vanilla's pack is thousands of files, so the first start writes what every start reads into `.papercut/vanilla.ready`. It
belongs to one extract and is written again after the next one. Other packs are always read as they are.

Commands about a recording need the packs of its world: `papercut diff FILE --world FOLDER`. A running server names its own.
**Known limit:** a recording holds the files that a `/reload` changed, but not the packs from its start. Once those are
edited, it cannot be repeated.

A mistake stops the loading, with the pack, the file and the field:
`file/mine: data/minecraft/papercut/block/glowstone.json: light_emission: its value is wrong`.
