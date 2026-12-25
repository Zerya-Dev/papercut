# 0005 — Commands have one definition

Date: 2026-12-25 · Status: accepted

## Vision

Whoever adds a command writes down what it looks like and what it does, and nothing else. Reading, errors with their places,
the client's colours and completion, and rights follow from that, so none of them can be forgotten or differ. What Papercut
does not have says so by name.

## Decision

- **The usage is the definition.** `@Syntax(usage: "setblock <pos> <block> [<mode>]", level: 2)` stands above a struct or an
  enum whose fields have the types of the arguments. A deriver of our own turns it into the reader and into the tree.
- **A command is a value.** Reading gives `SetBlock { pos, block, mode }`, and `run` gets it. A function of a data pack is a
  list of such values, so it runs without its text.
- **`lacks` is a part of the usage.** A test compares every node with vanilla's report. What is neither there nor in `lacks`
  fails.
- **A source, not a player.** Commands run for a `Source`, which `/execute` changes. It goes breadth first, as vanilla does:
  all conditions are decided before the first command runs, also those of an `execute` that another one runs.
- **Vanilla's words and places in every error.** They are recorded in `mpt/tests/commands.test.ts`. What only Papercut would
  say is one sentence: "Papercut has no ... yet".
- **Commands stay inputs of a tick.** The recording holds their text, and functions are a part of the packs it knows.
- **The network only translates the tree.** `pkg/world` knows no packets, `pkg/net` no commands.

[commands.md](../commands.md) shows how to add one.

## Compared

Three ways as small programs, before anything was built. Only the first one was tried on all of `/setblock`, `/tp` and
`/execute`, the second on `/setblock` and the third on one form of `/tp`, because each showed its problem there:

| | reads like the documentation | ready form for functions | problem |
| --- | --- | --- | --- |
| usage above a type (chosen) | yes | the type itself | needs a deriver of our own |
| one function that reads, or writes the tree when it gets no text | no, it is code | none | writing the tree needs made-up values |
| only types, the words follow from the names of variants | no | the type itself | every word between two arguments needs a type |

## Rejected

- **A macro for the whole command with its code inside:** errors in the code point into the macro.
- **Skipping commands of a function that Papercut lacks:** the rest would run and look right.
- **Asking the client to complete everything:** clients know their own blocks, but not our functions.

## Consequences

- `Blocks` cannot hold commands, because the traits of commands name `Blocks`. So the engine has `Functions` beside it, and
  whoever reloads has to pass both.
- The deriver runs whenever the package compiles.
- Entities other than players join the selectors in `World.select`, and nowhere else.

## Open

- Still missing: block data, as in `/setblock ~ ~ ~ chest{Items:[...]}`; functions with arguments, as in `/function pack:name {x:1}`;
  `/return`; and `/execute` with `store`, `summon`, `on` and `if function`.
- A console and command blocks. `Source` allows both: without an entity, and with nobody who gets the answers.
