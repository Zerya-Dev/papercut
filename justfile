export PATH := env("PATH") + ":" + env("HOME") + "/.blood/bin"

# Blood keeps only the last program of a store ready to continue, and in the store of the server that has to be the server
tools_store := ".blood/store-tools"
extractor := "blood --db " + tools_store + " run extractor.main --"

[private]
default:
    @just --list --unsorted

# Fetch Minecraft's source and data, which most of the others need (instant when cached)
[group("start here")]
setup *options:
    @{{ extractor }} setup {{ options }}

# Say what is missing and how to fix it
[group("start here")]
doctor:
    #!/usr/bin/env sh
    # The rest of the doctor is a Blood program, which needs these two.
    version=$(sed -n 's/.*toolchain: "\(.*\)".*/\1/p' workspace.blood)
    ready=true
    missing() { printf 'MISSING  %s\n         fix: %s\n' "$1" "$2"; ready=false; }
    command -v blood > /dev/null || missing "Blood $version" "curl -fsSL https://raw.githubusercontent.com/anomalyco/blood/v$version/tools/install/install.sh | sh -s -- --version $version"
    command -v clang > /dev/null || missing "Clang 16 or newer" "install the \`clang\` package of your system"
    $ready && {{ extractor }} doctor

# Build and start the server on port 25565, or another one: `just run --port 25570`
[group("start here")]
run *arguments: extract
    blood run papercut.main -- {{ arguments }}

# Build ./papercut
[group("start here")]
build: extract
    blood build papercut.main -o ./papercut

# Typecheck
[group("start here")]
check:
    blood check

# Run the linter
[group("start here")]
lint:
    blood lint

# Check, then run the tests, the slow ones in a release build: `just test pkg/item`. Without Minecraft's data, those that need it are left out
[group("start here"), positional-arguments]
test *arguments: check extract
    #!/usr/bin/env sh
    set -e
    without="" found=false
    if [ ! -e .mc/server.jar ]; then
        echo "LEFT OUT: the tests that need Minecraft's data, because there is no .mc (see \`just setup\`)"
        without="--skip-tag minecraft"
    fi
    part() {
        chosen=$1 options=$2; shift 2
        # Blood fails when nothing matches, but many packages have no slow tests
        if [ $# -gt 0 ] && blood test --list $chosen "$@" 2>&1 | grep -q "no matching tests"; then return; fi
        found=true
        blood test $chosen $options "$@"
    }
    part "--skip-tag slow $without" "" "$@"
    part "--tag slow $without" "--release --timeout 300" "$@"
    $found || { echo "test: no test matches $*" >&2; exit 1; }

# Everything to run before you finish. GitHub runs the same parts, each in a job of its own
[group("start here")]
ci: dev
    @.blood/dev queue ci just ci-parts

# Run MPT: `just mpt test redstone`, `just mpt --help`
[group("compare with vanilla"), no-cd, positional-arguments]
mpt *args: mpt-install dev
    @here="{{ justfile_directory() }}"; case "${1-} ${2-}" in \
        "record "* | "flint record") exec "$here/.blood/dev" queue "mpt record" node "$here/mpt/src/cli.ts" "$@" ;; \
        *) exec node "$here/mpt/src/cli.ts" "$@" ;; \
    esac

# Compare Papercut with what vanilla did: `just mpt-test redstone`
[group("compare with vanilla"), no-cd, positional-arguments]
mpt-test *args: mpt-install
    @node "{{ justfile_directory() }}/mpt/src/cli.ts" test "$@"

# After every save, build and run the tests that it concerns
[group("compare with vanilla"), no-cd, positional-arguments]
mpt-watch *args: mpt-install
    @node "{{ justfile_directory() }}/mpt/src/cli.ts" watch "$@"

# Compare how fast servers are
[group("compare with vanilla"), no-cd, positional-arguments]
mpt-bench *args: mpt-install dev
    @"{{ justfile_directory() }}/.blood/dev" queue mpt-bench node "{{ justfile_directory() }}/mpt/src/cli.ts" bench "$@"

# Find out on vanilla which tests work on servers without a driver
[group("compare with vanilla")]
mpt-calibrate *files: mpt-install dev
    @.blood/dev queue mpt-calibrate node mpt/src/outside/calibrate.ts {{ files }}

# Record the light that vanilla has in the scenes of pkg/world/data
[group("compare with vanilla")]
light-record: mpt-install dev
    @.blood/dev queue light-record .blood/dev record-light

# Play `mpt codegen` with a test player that joins like a person: `just codegen-check lamp --draft`
[group("compare with vanilla"), positional-arguments]
codegen-check *args: mpt-install
    @node mpt/src/codegen/check.ts "$@"

# Sounds, events and corrected positions against vanilla. A name keeps the captures, which hold Mojang data
[group("compare with vanilla"), positional-arguments]
events-check name="": build mpt-install
    #!/usr/bin/env bash
    set -euo pipefail
    name=$1
    if [ -z "$name" ]; then
        name=events
        MPT_CAPTURES=$(mktemp -d)
        export MPT_CAPTURES
        trap 'rm -rf "$MPT_CAPTURES"' EXIT
    fi
    packets=sound,block_event,level_event,player_position
    said=$(mpt/java/run proxy explore mpt/proxy/events.test.ts -e vanilla-recorded -e papercut-recorded --name "$name" 2>&1) ||
        { status=$?; echo "$said"; exit "$status"; }
    worst=0
    for player in 1 2; do
        if [ -z "$(mpt/java/run proxy list "vanilla-$name/$player" --name "$packets" --json --limit 1)" ]; then
            echo "events-check: vanilla-$name/$player holds none of $packets, so there is nothing to compare" >&2
            exit 1
        fi
        mpt/java/run proxy compare "vanilla-$name/$player" "papercut-$name/$player" --name "$packets" \
            --baseline mpt/proxy/events-accepted.json || worst=$?
    done
    exit "$worst"

# MPT itself: types, tests against fake servers, and its viewer
[group("check one part")]
mpt-check *arguments: mpt-install dev
    @.blood/dev queue mpt-check just mpt-check-parts {{ arguments }}

# Pause, step and change a server while a test player is on it
[group("check one part")]
control-check: extract
    blood build papercut.main -o .blood/papercut
    PAPERCUT_CONTROL_CHECK=.blood/papercut BLOOD_TEST_TIMEOUT_MS=120000 blood test app -k 'just control-check' --seeds 1

# Does a server keep the promises of MPT's protocol? `just driver-check -e vanilla`
[group("check one part")]
driver-check *arguments: mpt-install
    @node mpt/src/cli.ts driver {{ arguments }}

# Join Papercut with Mojang's packet classes, also with broken packets, and once with a clock
[group("check one part")]
net-check: extract mpt-install
    @node mpt/src/cli.ts test joining chunks clicks broken-clients
    @node mpt/engines/papercut.check.ts
    @node mpt/engines/logins.check.ts

# Do players of a real server get the chunks that vanilla makes?
[group("check one part")]
world-check *options: extract mpt-install
    @node mpt/engines/generated-world.check.ts {{ options }}

# Do portals work on a server as people start it, with its own clock and chunks that stream?
[group("check one part")]
real-game-check *binary: extract mpt-install
    @node mpt/engines/real-game.check.ts {{ binary }}

# Does a world survive a change between Papercut and vanilla? Takes many minutes: `just saving-check player`. For new tests, `-e vanilla` adds vanilla alone
[group("check one part")]
saving-check *arguments: extract mpt-install
    @node mpt/src/cli.ts test {{ arguments }} --dir mpt/saving -e vanilla+papercut -e papercut+vanilla -e vanilla+papercut+vanilla

# The same with Papercut alone, and broken worlds. Starts no Minecraft server. `just saving-check-alone 100` kills it more often
[group("check one part"), parallel]
saving-check-alone kills="3": restarts-check (broken-worlds-check kills)

[private]
restarts-check: extract mpt-install
    @node mpt/src/cli.ts test --dir mpt/saving -e papercut

[private]
broken-worlds-check kills: extract mpt-install
    @node mpt/engines/saving.check.ts papercut {{ kills }}

# The questions that the packet proxy answers, on small made-up captures
[group("check one part")]
proxy-test:
    mpt/java/run proxy-test

# The packet proxy against real vanilla, takes minutes and a quiet machine
[group("check one part")]
proxy-check:
    mpt/java/run proxy-check

# Which functions take the time of a tick, or with --memory ask for memory
[group("look into it"), positional-arguments]
profile *args: extract dev
    @.blood/dev profile "$@"

# Is the working tree slower than HEAD? Or another pair: `just bench main HEAD`
[group("look into it"), positional-arguments]
bench *args: dev
    @.blood/dev queue bench .blood/dev bench "$@"

# How long loading, ticks, recording and replay take
[group("look into it")]
measure:
    blood run --release measure.main

# Record and compare the packets of a client and a server: `just proxy help`
[group("look into it"), no-cd, no-exit-message, positional-arguments]
proxy *args:
    @"{{ justfile_directory() }}/mpt/java/run" proxy "$@"

# Fail if the repo contains Mojang files
[group("Minecraft's files")]
guard:
    @{{ extractor }} guard

# Show what changed between two Minecraft versions
[group("Minecraft's files")]
mc-diff old new:
    @{{ extractor }} diff {{ quote(old) }} {{ quote(new) }}

# Owner only: read and accept the Minecraft EULA
[group("Minecraft's files")]
mc-eula:
    @{{ extractor }} eula

# Fail if the owner did not accept the EULA. For everything that starts a Minecraft server
[private]
mc-eula-check:
    @{{ extractor }} eula-check

# Ask the game for the facts that its reports leave out (instant when done)
[private]
extract:
    @{{ extractor }} extract

# `blood build` takes 0.1 s to see that nothing changed, which is too long for something in front of other commands
[private]
dev:
    @[ -x .blood/dev ] && [ -z "$(find pkg/dev workspace.blood -newer .blood/dev)" ] || { blood --db {{ tools_store }} build --release dev.main -o .blood/dev && touch .blood/dev; }

[private]
mpt-install:
    @cmp -s mpt/pnpm-lock.yaml mpt/node_modules/.pnpm/lock.yaml || pnpm --dir mpt install --frozen-lockfile

# With --unless-passed the tests run only when something changed since they last passed here
[private]
mpt-check-parts *arguments:
    #!/usr/bin/env bash
    set -euo pipefail
    # Otherwise Ctrl-C counts as a success when pnpm ends with status 0
    trap 'exit 130' INT TERM
    mkdir -p .papercut
    passed=.papercut/mpt-check.passed
    started=$(mktemp .papercut/mpt-check.XXXXXX)
    trap 'rm -f "$started"' EXIT
    # The tests open nothing of what is left out here. The scenes in mpt/tests only matter for the typecheck, all but the
    # benches, which a test loads.
    counted() {
        find -L justfile mpt mpt/tests/speed.test.ts \
            \( -name node_modules -o -path mpt/java -o -path mpt/proxy -o -path mpt/tests \) -prune -o \
            "$@" ! -name '*.md' ! -path 'mpt/engines/*.txt' -print0 | sort -z
    }
    inputs=$({
        (cd mpt && node -v && pnpm -v)
        env | grep -E '^(MPT|NODE)_' | sort || true
        counted -type f | xargs -0 sha256sum
    } | sha256sum)
    if [ "{{ arguments }}" = --unless-passed ] && [ "$inputs" = "$(cat "$passed" 2>/dev/null)" ]; then
        echo "mpt-check: the tests of MPT passed before with the same files, only the typecheck runs"
        pnpm --silent --dir mpt typecheck
        exit
    fi
    rm -f "$passed"
    pnpm --dir mpt check
    # Not after an edit while the tests ran, also one that was taken back. Folders show a file that came and went.
    if [ -z "$(counted \( -type f -o -type d \) -cnewer "$started" | tr -d '\0')" ]; then echo "$inputs" >"$passed"; fi

[private]
ci-parts: check-all behaviour-check

[parallel, private]
check-all: papercut-check (mpt-check "--unless-passed")

[private]
papercut-check: guard check refusals-check lint test build

# Commands with a mistake in their definition must not compile
[private]
refusals-check:
    @pkg/world/data/refusals-check.sh

# Compares with what vanilla did when somebody recorded it, so no Minecraft server runs
[private]
behaviour-check: mpt-test driver-check control-check (mpt "worldgen" "--threads" "4") world-check saving-check-alone real-game-check
