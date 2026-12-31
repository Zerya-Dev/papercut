# Commands

One definition says how a command is read, what clients know about it, who may use it and what is still missing. It is in
`pkg/world/commands/`, and [0005](decisions/0005-commands.md) says why it is built like this.

## A new command

This is all of `/rotate`, in `pkg/world/commands/rotate.blood`, without its last variant:

```blood
@derive(Eq, Show, Syntax)
@Syntax(usage: "rotate <target>", level: 2, lacks: "facing entity")
enum Rotate {
    @Syntax(usage: "<rotation>") To { target: OneEntity, rotation: Rotation }
    @Syntax(usage: "facing <facingLocation>") Facing { target: OneEntity, facingLocation: Position }
}

impl Command for Rotate {
    fn run(c: Rotate, mut w: World, blocks: Blocks, source: Source) -> i64 fails { Failure, Missing } {
        let (target, aim) = match c {
            .To { target, rotation } => (target.found(mut w, source)?, rotation.aim(source)),
            .Facing { target, facingLocation } => (target.found(mut w, source)?, Aim.Towards { spot: facingLocation.seen_from(source) }),
        }
        if w.player_of(target.entity).is_none() { fail Missing { what: "/rotate for mobs" } }
        w.put_at(blocks, source, target.entity, target.feet(), aim)
        w.answer(blocks, source, "commands.rotate.success", [w.name_of(blocks, target.entity)])
        1
    }
}
```

1. **Ask vanilla.** Its usage is in the [wiki](https://minecraft.wiki/w/Commands), its tree in
   `jq .children.rotate .mc/generated/reports/commands.json`. For what it answers, add a scene to
   `mpt/tests/commands.test.ts` and run `just mpt explore mpt/tests/commands.test.ts -t rotate -e vanilla`.
2. **Write the definition.** Fields have the names of the arguments in the tree, their types say how they are read.
3. **Write `run`.** It gets finished values. `fail Failure { key }` with a key of the client's language file is what vanilla
   shows in red, `fail Missing { what }` says "Papercut has no ... yet". It returns the number that `/execute store` would get.
   In an answer, use `number_word` where vanilla sends a number: MPT compares that too.
4. **Give it a place** in `AnyCommand` in `list.blood`: `Rotate(Rotate)`. A command that is not there does not exist, and
   `just ci` refuses it.
5. **Compare.** `blood test world -k "clients learn"` fails until the tree is the one of vanilla and everything that you
   left out is in `lacks`. Then explore the scene with `-e papercut` too, and record it with `just mpt record`.

The compiler refuses a field that the usage forgets, a name that is no field, two usages for the same text, and an argument
that may be left out without a default.

## The usage

| written | means |
| --- | --- |
| `word` | stands there as it is |
| `<field>` | the field of this name |
| `<field>...` | one or more, into a `Vec` |
| `[word <field>]` | may be left out, only at the end. The field has a default or is an `Option` |
| `...` | something else has to follow |

The usage of an enum stands in front of those of its variants. A variant without fields needs none: `Destroy` is `destroy`.
`also` is another name of the command. `level` is for the whole command, 0 for everybody, or for what one variant adds. `lacks` lists what
vanilla has and Papercut does not: whole usages for a struct, what follows its own usage for an enum.

## Arguments

| type | reads | in `run` |
| --- | --- | --- |
| `BlockPlace`, `Position` | `1 ~2 ~`, `^ ^ ^1` | `.seen_from(source)` |
| `Rotation` | `90 ~` | `.seen_from(source)`, `.aim(source)` |
| `GivenBlock`, `BlockFilter` | `lever[face=wall]`, also `#planks` | `put_given`, `.fits` |
| `Entities`, `OneEntity`, `Players`, `OnePlayer` | a name, a UUID, `@e[...]` | `.found(mut w, source)` fails if there is nobody |
| `GivenItem`, `AtLeastOne` | `stone`, `64` | |
| `Ticks`, `Mode`, `Anchor`, `GivenFunction`, `EntityKind` | `5s`, `creative`, `eyes`, `#tick`, `cow` | |
| `GivenAttribute`, `GivenEffect`, `GivenEnchantment` | `armor`, `haste`, `sharpness` | |
| `DataPlace`, `DataPath` | `block 1 2 3`, `Items[0].id` | `.found(mut w, source)`, `.path` |
| `GivenCompound`, `GivenValue` | `{a:1b}`, `[1,2]` | `.data`, `.value` |

An own type implements `Syntax`: `grow` names the argument for the client (`Argument` in `tree.blood`, and its options in
`pkg/net/commands.blood`), and `read` takes it from the `Line`. `fail Confusion { key, words, at }` marks the place. For an
argument that clients cannot complete, use `tree.asking` and call `line.offer(at, text)` for everything that fits. An enum of
plain words needs only `@derive(Syntax)`.

## Who runs it

`Source` has a place, a look, an entity or none, a level, and who gets the answers. Use it and never the player who typed:
`/execute` and functions change it. `w.own_player(source)?` is for commands that need a player.

`w.answer` says what a command did, `w.inform` answers a question. The other players of `ops.json` hear of the first in gray, so
a question that uses `answer` disturbs them. `gamerule send_command_feedback false` silences both; what fails is always said.
If the command may take away or move its own source, get `w.caller` before that and use `w.answer_as`.

## Levels

`level` is the one that vanilla asks for. Who has which one stands in `ops.json` beside the server, by UUID as in vanilla:

```json
[{ "uuid": "36532b5e-c442-3dbb-a24c-c7e55d0f979a", "name": "Alex", "level": 4 }]
```

Without the file everybody has level 4 as long as the server listens only on this computer, and level 0 otherwise. The server
says so when it starts, and reads the file only then. Two limits:

- **Whoever comes through a program on the same machine counts as local**: a proxy, a tunnel, a forwarded port. Such a server
  needs the file; an empty list `[]` is enough.
- **Papercut does not ask Mojang who a player is.** The UUID follows from the name that the client gives, as with
  `online-mode=false`. So the file of a vanilla server that asks Mojang has other UUIDs and matches nobody. And on a server
  that others can reach `ops.json` proves nothing: anybody can take the name of an operator.
