# 🩸 Papercut

A Minecraft server that makes the cut. Written in [Blood](https://blood-lang.org).

Papercut is in very rapid development and is not intended for stable, production use.

## Development

Requires [just](https://just.systems), Blood and Clang 16 or newer. `just doctor` says what is missing.

```bash
just run
just ci
```

`just setup` fetches Minecraft's source and data into `.mc` for reference (needs Java 25 and Python 3).

## License

[AGPL-3.0](./LICENSE)
