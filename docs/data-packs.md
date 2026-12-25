# Data packs

Minecraft's own data packs leave out what its code knows about blocks. Papercut adds four kinds of files for that,
below `data/<namespace>/papercut/`. `just build` writes the first three for all of vanilla, see [extractor.md](extractor.md).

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
| `speed_factor`, `jump_factor`, `fall_factor` | 1 | `fall_factor` is for fall damage |
| `bounce` | 0 | |
| `push` | `push_pull` | what a piston does: `push_pull`, `push`, `popped`, `immoveable` |
| `instrument` | `harp` | of a note block above |
| `random_offset` | `[]` | how far the block is moved at most, to the side and down, in blocks |
| `shape_needs_code` | false | the shape also depends on the world or on who asks |
| `random_ticks` | false | |
| `comparator_reads` | false | |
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
`[]` is empty. A box may reach out of the block. All fields are facts:

| fact | default | meaning |
| --- | --- | --- |
| `outline` | the full cube | what a player aims at |
| `collision` | `outline` | |
| `support` | `collision` | what other blocks can stand on |
| `occlusion` | `outline` | hides neighbours and stops light |
| `interaction` | `[]` | a further shape to aim at |
| `sturdy_full` | the sides that `support` covers completely | sides with full support |
| `sturdy_center`, `sturdy_rigid` | `sturdy_full` | sides with support in the middle, or at the rim |

The vanilla pack writes `closed_faces` and `sturdy_full` also where the rule gives the same, except for no side in
the first and all sides in the second.

Shapes leave out `random_offset`. For `shape_needs_code` they are the ones without a world and a viewer.

## `item/<name>.json`

Only for items that place a block.

| field | default | meaning |
| --- | --- | --- |
| `id` | | number in the client's item registry |
| `places` | | the block |
| `wall` | | the block that goes to a wall, or for a hanging sign the one at a side |
| `kind` | `plain` | `standing_or_wall`, `banner`, `player_head`, `hanging_sign`, `two_high`, `operator`, `on_fluid`, `scaffolding`, `bucket` |
