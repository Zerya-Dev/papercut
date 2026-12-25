<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/logo-dark.svg">
    <img src="docs/assets/logo-light.svg" alt="Papercut: A Minecraft server that makes the cut. Written in Blood." width="480">
  </picture>
</p>

Papercut is a Minecraft Java Edition server written from scratch in [Blood](https://blood-lang.org), mostly by AI
agents. It is an experiment, not ready for production (yet).

## Why

AI agents have made rewriting the Minecraft server cheap enough that a new one shows up
[almost every week](https://dayssincelastrustmcserver.com/). Speed is the main selling point for most of them, even
though the game itself is often broken, the benchmarks are flawed, and the result is just slop.

Papercut is an experiment with a different goal: testing how well agents handle a project of this size. Which
engineering principles make them more effective? What guardrails keep the code working and the quality from collapsing
as the codebase grows? This isn't my first attempt either: it's backed by 5+ years in the technical Minecraft community
and developing [CrabCraft](https://github.com/CrabCraftDev/CrabCraft), a Rust Minecraft server rewrite in the pre-LLM
era.

Papercut has already produced useful tools, most notably [MPT](mpt/README.md) (Minecraft Platform Tests), which
runs scenarios inside Minecraft and compares server implementations tick by tick and packet by packet. Alongside
[a few other tools](docs/decisions/0003-agent-tools.md), it is turning into a general toolchain for Minecraft.

We might also end up with the best rewrite of the Minecraft server, but that is not the goal.

## Try it

You need [just](https://just.systems), [Blood](https://blood-lang.org), Clang 16, Java 25, and for the tests Node 26
and pnpm.

```bash
git clone https://github.com/Zerya-Dev/papercut && cd papercut
just setup      # downloads Minecraft data from Mojang
just mpt-test   # compares Papercut against vanilla Minecraft
just run        # connect on localhost with Minecraft 26.4.1
```

## Contact

If you know Minecraft internals, server software, or AI agent tooling and want to contribute, open an
[issue](https://github.com/Zerya-Dev/papercut/issues) or reach out on
[Discord](https://discordapp.com/users/770620808644919307).

[AGPL-3.0](LICENSE) for Papercut, [MIT](mpt/LICENSE) for `mpt/`.

<sub>Not an official Minecraft product. Not approved by or associated with Mojang or Microsoft.</sub>
