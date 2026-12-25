# Time and memory

| Question                                   | Command                         |
| ------------------------------------------ | ------------------------------- |
| Which part of the tick, which blocks?      | `papercut profile`              |
| Which function, which line, who calls it?  | `just profile`, `--callers`     |
| Which line asks for memory in every tick?  | `just profile --memory`         |
| What holds the memory, and does it grow?   | `papercut memory`               |
| Did my change make it slower?              | `just bench`                    |

All of them print JSON with `--json`.

## What an allocation costs

Blood has no garbage collector: memory goes back to `malloc` as soon as its owner is gone, so there are no pauses and
no threads that clean up later. An allocation is paid at once, by the tick that asks. In `malloc` alone, asking and
freeing took 10 ns up to a kilobyte, and one to two microseconds per megabyte when the system had to give new pages
(measured on a laptop). Filling and copying the memory comes on top: a list that grows asks for its whole new size and
copies what it had, so the bytes in a profile can be several times what is left in the end. So a few large lists that
stay are cheap; a new list for every block is what to look for. Freeing is not counted, but its time is.

## What holds the memory

`papercut memory` asks each owner for the size of its lists and tables. `holds` is what they asked for, `filled` the
part with something in it. The parts add up to everything in use:

- `other` is what no part explains: short lists inside events, buffers of the system library, the channel between
  threads. If it rises, something is missing in `Engine.memory` or `Network.memory`, or it leaks.
- Tables of the kind `Map` and `Set` do not tell their size, so theirs is computed and can be wrong by a third. The
  difference lands in `other`.
- What the network thread holds is written down once a second.
- The server keeps nothing for `--tick`: the tool repeats the recording in its own process. Only a buffer of the
  recording is in memory, the rest is in the file.
- `freed, but kept` is not a leak. `malloc` gives it to the next requests and rarely returns it to the system, so the
  resident size stays near its highest point. It also hides a leak, which first eats up what was kept.

A server that tools may control looks at itself every five seconds. It keeps all looks of the last hour and at most
256 since the start; when these are full, every second one goes and the time between two doubles. It then takes the
last hour, its later half and its last quarter, and the same three of the whole time. Something `rises steadily` when
in one of these the lowest values of four stretches rise one after the other, by 64 KB or more in all. So a player who
joins, a wave of ticks or a list that doubles once is no growth. The last value has to be 64 KB above the first too.

- It names the times it looked at, because it sees nothing outside of them. On a server that is up for long, a new
  leak has to last for most of a quarter of an hour. One that is too slow for an hour, below 64 KB, has to last for
  most of a quarter of the whole time.
- It cannot tell a leak from a world that players build all the time, so it says whether the number of things rises
  too.

`malloc` counts by going through all freed pieces while the ticks wait. That takes some microseconds, but 0.15 seconds
when there are half a million of them. After a slow look the server therefore leaves the heap alone for 10000 times as
long, which costs the ticks at most a ten-thousandth of their time: after three lost ticks it comes back in 25
minutes. The parts have a time of their own, usually still five seconds. No pause is longer than half an hour, because
the clock also runs while the machine stops the process in the middle of a look. `papercut memory` always goes through
the heap, so do not ask such a server in a loop. The output says how long the ticks waited, and the pause of the server
itself.

## What `just profile` leaves out

It repeats a recording, so the network thread and writing the recording are missing. `papercut profile` on the running
server has both, and `just profile --pid` shows the functions of all its threads. That needs no extra rights for a
server of the same user, as long as `kernel.perf_event_paranoid` is at most 2, but the server must run the program
that `just profile --build` writes.

It looks a thousand times per second of CPU time at what runs, and never inside the kernel. A function below about
half a percent is noise. The compiler moves lines around, so trust a function more than a line.

## What `just bench` counts

Two versions repeat the same recordings in turns, and `bench` counts the CPU cycles that the program itself used, so
waiting for a busy machine does not count. What does: other programs on the same core push data out of the caches,
which is why the runs take turns and the middle ratio decides.

- Cycles say nothing about time spent waiting for a disk or a lock.
- The number of instructions hardly varies at all, but it cannot see slow memory, so it is shown and does not decide.
- A compiler that inlines differently after an unrelated change can move both by 3 to 5 percent, so smaller differences
  do not count unless you ask with `--least`.
- The idle world ticks without a recording, because reading one costs five times as much as the tick itself.
- Without hardware counters, as in most virtual machines, it compares CPU time, which varies more.
