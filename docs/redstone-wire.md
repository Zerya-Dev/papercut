# Redstone wire

`pkg/world/wire.blood` follows power step by step in vanilla's order: a wire that changes tells 42 places, and what
these do comes before everything that waits. When power goes away, a wire in a field so changes three or four times.

## What wires know

`Net` in `pkg/world/net.blood` keeps for each wire that hears power news what lies around it: `NetCell`. It is a hash
table that grows with these wires. A server without any has an empty one.

- A block that comes, goes or changes its shape makes all entries of its chunk worthless, and those of the next chunk if
  it is at most four blocks away. For that, 256 tiles have a version. Chunks 16 apart share a tile.
- A lever, torch, repeater, comparator or observer that only turns makes wires at most two blocks away look up again what
  power they get from others than wires. The rest of what they know stays.

## Quiet nets

`World.switch_quietly` in `pkg/world/quiet.blood` works out the last power of each wire and changes it once. It runs
when a wire hears power news, has another power than it should, and nobody can notice the steps between:

- Each wire that changes is calm: a change of only its power leaves the shapes around it alone, also those of
  observers. This is the same condition as for the steps, which leave out shape news then.
- What hears power within two blocks of a changing wire is a wire too. Or it is a repeater, comparator or torch that has
  already followed its input, and whose input no changing wire can reach. That one does nothing, however often it hears.
- Each wire that would hear is held, and its chunk and those around it are loaded.
- Power only grows or only falls: no wire that would hear has to go the other way.
- The chain of updates stays below its limit, also with fifteen steps for each wire.

Otherwise nothing has changed yet, and the steps begin. The wires that would have changed remember it, so the same
net does not try again and again. With a lamp in reach they remember until a block changes, else until the next tick.

### Why the result is the same

The news of a wire runs before everything that waits, and so does all that follows from it. So the steps between the
first change and the last are one closed piece, and nothing else runs in it. Under the conditions above only wires react
there, and only with their power. What remains to show is that each order ends the same.

A wire should have the power `F` = the strongest of its other sources and of its joined wires less one. More power around
it never makes `F` smaller. Say that power grows: every wire that hears has at most what it should have. A step gives one
wire its `F`. After it that is still true for all of them, so no wire ever loses power, and none gets more than the
smallest solution above the start. The steps end when every wire that heard fits, which is a solution, so it is that one.
Which wires hear follows from which ones change, and that set only grows too. The same holds the other way round when
power falls.

So the order of the work is free. `spread_gain` takes the strongest wire first. `spread_loss` first finds all that lose
the last one who gave them their power, and then fills them from what is left. A wire ends at another power exactly when
it changed in the steps, because no step goes back. So players hear of the same blocks.

### What is different

- Within a tick, players hear of the changed wires in another order. Each is told once, with its last power, as before.
- `World.last_changes` has one change for each wire. Saving and light only look at the block that is there in the end.
- `papercut profile` counts less work, because there is less. `papercut trace` switches quiet nets off while it repeats a
  recording, so it shows each change with its reason in vanilla's order.
- The limit of a chain counts the changes that happen, seven for each. Only a chain of about a million updates could see
  that, and the steps do not count exactly like vanilla there either.

A net that drives a lamp, a piston or a repeater is not quiet: these would hear in another order. A single one would not
matter, but such nets are small in most machines, and their steps are cheap.

`quiet_tests.blood` builds the same random nets twice, one always step by step, and compares them after every tick.
