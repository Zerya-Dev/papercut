<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/logo-dark.svg">
    <img src="docs/logo-light.svg" alt="MPT: Minecraft Platform Tests" width="320">
  </picture>
</p>

MPT (Minecraft Platform Tests) is a test tool for Minecraft. A test builds a small scene, and a test player joins the
server, acts in it and notes what it sees in every tick. The player has no screen, but speaks the same protocol as the
game.

```ts
test("redstone lamp: turned on and off by a lever", async ({ scene, player, step }) => {
  await scene.place({ "0 0 0": "stone", "0 1 0": "lever[face=floor]", "1 0 0": "redstone_lamp" })
  await player.use("0 1 0")
  await step(5)
  await player.use("0 1 0")
  await step(10)
})
```

Every test can be watched in the browser, tick by tick. Here a lever closes a 3x3 piston door:

![The viewer at tick 12 of 101: a timeline, the steps, and the half-closed door in 3D](docs/viewer.png)

The goal is to test anything made for Minecraft in this way: Fabric mods, plugins, and servers in any language. Today
only servers work: Mojang's, Paper, Pumpkin and [Papercut](../README.md). Mods and plugins are planned, and so far MPT
is mainly used to develop Papercut.

MPT was first built so that AI agents can see what their code does in the game, as
[agent-browser](https://github.com/vercel-labs/agent-browser) lets them see a website. It works the same for people.

## Testing a server

A test for a server holds no expected values. MPT plays the scene on Mojang's own server, records what happens, and
compares every other server with that record:

```
tick 2  0 1 0  lever[face=floor,facing=north,powered=true]
tick 2  1 0 0  redstone_lamp[lit=true]
tick 7  0 1 0  lever[face=floor,facing=north,powered=false]
tick 10  1 0 0  redstone_lamp[lit=false]
```

<details>
<summary>What it can do today</summary>

- **Exact ticks:** a driver inside the server holds each tick, so a click lands in the tick that the test wants.
- **Servers without a driver:** they are tested through their console. What cannot be judged that way is `unsupported`,
  never a pass.
- **More than blocks:** mobs, chests, several players, data packs, restarts and broken packets.
- **Viewer:** every test tick by tick in the browser, with two servers side by side.
- **Live:** try one action at a time on servers that stay up, and save it as a test.
- **Watch:** after every save, run the tests that it concerns.
- **Play it yourself:** join with the normal game, build, click, and get a test of it.
- **Schematics:** load a machine from a `.schem`, `.litematic` or `.nbt` file.
- **Random scenes:** play them on two servers until something differs.
- **Packets:** record what two servers send and compare it.
- **Benchmarks:** measured from outside, and only for servers that do the same as Mojang's in that scene.
- **Other test suites:** it runs their tests too. So far that is [Flint](flint/README.md).

</details>

## Try it

Run it from the root of this repository. `just doctor` says what you still need to install.

```bash
just setup                       # fetch Minecraft's files, once
just mpt test redstone           # test Papercut
just mpt view                    # look at the results in a browser
just mpt test redstone -e paper  # test another server
just mpt --help                  # everything else
```

Recording and Paper run Mojang's server, so accept Minecraft's EULA yourself first, with `just mc-eula`.

[Write a test](docs/writing.md) | [Add your server](engines/README.md) | [Write a driver](docs/protocol.md) | [Measure speed](docs/bench.md)

MPT lives in the repository of Papercut for now, and will soon become a project of its own. [MIT License](LICENSE)
