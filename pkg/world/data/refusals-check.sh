#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../../.."

# Whatever can run is a command, and one that is not in the list would not exist.
grep -rhoP '^impl Command for \K\w+' pkg/world | while read -r command; do
    grep -qE "\((std\.Box<)?$command>?\)" pkg/world/commands/list.blood || {
        echo "refusals-check: $command is not in AnyCommand, see pkg/world/commands/list.blood" >&2
        exit 1
    }
    grep -rhP -B3 "^(struct|enum) $command\b" pkg/world | grep -q '^@Syntax(.*level: [0-4]' || {
        echo "refusals-check: $command needs a level in its @Syntax, 0 if everybody may use it" >&2
        exit 1
    }
done

# Blood has no test for what must not compile, so this compiles a copy with the wrong commands beside it.
copy=.blood/refusals
rm -rf "$copy" && mkdir -p "$copy/pkg"
cp -r pkg/world pkg/pack pkg/entity pkg/item pkg/light pkg/nbt pkg/rng "$copy/pkg/"
sed 's/"app", //' workspace.blood >"$copy/workspace.blood"
cp pkg/world/data/refused-commands.txt "$copy/pkg/world/refused_commands.blood"
if said=$(cd "$copy" && blood check world 2>&1); then
    echo "refusals-check: wrong commands compile" >&2
    exit 1
fi
sed -n 's|^// refused: ||p' pkg/world/data/refused-commands.txt | while IFS= read -r reason; do
    grep -qF -- "$reason" <<<"$said" || {
        printf 'refusals-check: nobody said "%s", but\n%s\n' "$reason" "$said" >&2
        exit 1
    }
done
echo "ok: all commands are in the list, and those with mistakes are refused"
