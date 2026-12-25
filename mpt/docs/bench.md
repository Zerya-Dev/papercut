# How MPT measures servers

`just mpt-bench -e vanilla -e papercut` compares servers from outside. It never asks a server how fast it is.

A benchmark is a test with a part that is played again and again:

```ts
bench("bench: idle server", { players: 10, size: { test: {}, bench: {} } }, async ({ measure, step }) => {
  await measure(() => step(20))
})
```

`mpt record` and `mpt test` play it once, small, in exact ticks. `mpt bench` plays it large, against the unchanged
server with its own clock. It cannot use commands, because not every server has them.

## Correct first

Before anything is measured, each server plays the scene as a test. At full size, it must also change as many blocks
per tick as vanilla. The numbers of a server that fails are shown with the reason, but do not take part.

## What is measured

- **Ticks per second and late ticks:** every scene has a small ring of a torch and four repeaters where one block
  changes every second tick. The times at which a player sees these changes tell how the ticks came.
- **CPU per tick and memory:** of the server with all its children, from the system. Per tick, because a server that
  falls behind would otherwise look cheap. Shared pages count for each process.
- **Click to answer:** from the moment a player clicks until the same player sees the block change. The clicks are
  spread evenly over the length of a tick, so a server that handles them once per tick shows half a tick of waiting.
- **Start and join:** until the server says that it is ready, and until a player has the chunks around them.

## Fair

- One server runs at a time, new in every round, and each round starts with another one.
- Warming up is not measured. One whole round before the first is thrown away.
- `just bench` and `mpt bench` take the same lock, so they never measure each other.
- On a busy machine a scene may start only in part. A round where 10 percent more or less changed per tick than usual on
  that server is played again, at most twice, and the result says how often. Speed never decides about that.
- There are three answers for each number: one is better, the other is better, or no visible difference. A difference
  counts only if it is large enough to matter and 99 percent sure, whatever the noise looks like. There is no total.
- What other programs use is measured with every round. A run with a few busy rounds leaves them out. If more than a
  quarter of the rounds were busy, the result says that it is not one, and `calm` is false in the file.

The quick mode has 2 rounds of a few seconds: enough to see the numbers and how much they move, too few to say which
server is better. `--rounds 8` or more says that too, for differences above 25 percent. Java has not finished compiling
after 3 seconds, so it is a check during work and unfair to Java servers. `--full` has 20 rounds with a
minute to warm up and a minute to measure, for a machine that does nothing else, and sees 5 percent.

## A whole night

```sh
just mpt-bench speed --full -e vanilla -e papercut
```

It says at the start how long it takes and when it ends, and again after each round. Two servers and three scenes take
about 5 hours. Keep the machine from going to sleep, and do not change the servers or scenes meanwhile.

- The file is written after every round. If the run stops, `just mpt-bench --continue` goes on after the last whole
  round, with a new round to warm up. It refuses if a server or a scene changed.
- A round of a server that fails is played again. If it fails again, that server misses this round, and the round is
  not compared. A server that misses three rounds in a row takes no further part.
- Fewer than 8 common rounds give numbers, but no verdict.

Every run is a file in `.mpt/bench`. Its shape is `BenchFile` in [`src/bench/result.ts`](../src/bench/result.ts).
