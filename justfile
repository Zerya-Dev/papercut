export PATH := env("PATH") + ":" + env("HOME") + "/.blood/bin"

[private]
default:
    @just --list --unsorted

# Fetch Minecraft source and data into .mc (instant when cached)
setup:
    @tools/mc setup

# Typecheck
check:
    blood check

# Run the linter
lint:
    blood lint

# Build ./papercut
build:
    blood build papercut.main -o ./papercut

# Build and run the server
run:
    blood run papercut.main

# Everything CI runs
ci: guard check lint build

# Fail if the repo contains Mojang files
guard:
    @tools/mc guard

# Show what changed between two Minecraft versions
mc-diff old new:
    @tools/mc diff {{ quote(old) }} {{ quote(new) }}

# Owner only: read and accept the Minecraft EULA
mc-eula:
    @tools/mc eula

# Say what is missing and how to fix it
doctor:
    @tools/mc doctor
