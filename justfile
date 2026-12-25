export PATH := env("PATH") + ":" + env("HOME") + "/.blood/bin"

extractor := "blood run extractor.main --"

[private]
default:
    @just --list --unsorted

# Fetch Minecraft source and data into .mc (instant when cached)
setup:
    @{{ extractor }} setup

# Typecheck
check:
    blood check

# Run the linter
lint:
    blood lint

# Run the tests
test:
    blood test

# Ask the game for the facts that its reports leave out (instant when done)
[private]
extract:
    @{{ extractor }} extract

# Build ./papercut
build: extract
    blood build papercut.main -o ./papercut

# Build and run the server on port 25565, or another one: `just run --port 25570`
run *arguments: extract
    blood run papercut.main -- {{ arguments }}

# Measure the world: loading, ticks, recording, replay (needs `just setup`)
measure:
    blood run --release measure.main

# Everything to run before you finish. The workflow on GitHub does the same without Minecraft's data
ci: guard check lint test build

# Fail if the repo contains Mojang files
guard:
    @{{ extractor }} guard

# Show what changed between two Minecraft versions
mc-diff old new:
    @{{ extractor }} diff {{ quote(old) }} {{ quote(new) }}

# Owner only: read and accept the Minecraft EULA
mc-eula:
    @{{ extractor }} eula

# Fail if the owner did not accept the EULA. For everything that starts a Minecraft server
[private]
mc-eula-check:
    @{{ extractor }} eula-check

# Say what is missing and how to fix it
doctor:
    #!/usr/bin/env sh
    # The rest of the doctor is a Blood program, which needs these two.
    version=$(sed -n 's/.*toolchain: "\(.*\)".*/\1/p' workspace.blood)
    ready=true
    missing() { printf 'MISSING  %s\n         fix: %s\n' "$1" "$2"; ready=false; }
    command -v blood > /dev/null || missing "Blood $version" "curl -fsSL https://raw.githubusercontent.com/anomalyco/blood/v$version/tools/install/install.sh | sh -s -- --version $version"
    command -v clang > /dev/null || missing "Clang 16 or newer" "install the \`clang\` package of your system"
    $ready && {{ extractor }} doctor
