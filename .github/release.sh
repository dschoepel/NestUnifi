#!/bin/sh
# Whether this version can be released: sh .github/release.sh 1.2.3
# Leaves the version for the next steps of the workflow, and its text from CHANGELOG.md in notes.md.
set -eu
stop() { echo "::error::$1"; exit 1; }
version=$1

[ "$GITHUB_REF" = refs/heads/main ] || stop "Only main is released. Choose the branch main and run it again."
printf '%s\n' "$version" | grep -Eqx '(0|[1-9][0-9]{0,2})\.(0|[1-9][0-9]{0,5})\.(0|[1-9][0-9]{0,5})' \
    || stop "The version must look like 1.2.3."

# Also refuses a version older than the last one: "latest" would go back with it.
tags=$(git ls-remote --tags --refs origin 'v*')
newest=$(printf '%s\n' "$tags" | sed -n 's|.*refs/tags/v\([0-9]*\.[0-9]*\.[0-9]*\)$|\1|p' | sort -V | tail -n 1)
if [ -n "$newest" ]; then
    [ "$version" != "$newest" ] || stop "Version $version already exists."
    [ "$(printf '%s\n%s\n' "$newest" "$version" | sort -V | tail -n 1)" = "$version" ] \
        || stop "Version $version is older than $newest, the latest release."
fi

notes="${RUNNER_TEMP:-/tmp}/notes.md"
awk -v title="## $version" '$0 == title {on = 1; next} /^## / {on = 0} on' CHANGELOG.md > "$notes"
grep -q '[^[:space:]]' "$notes" || stop "CHANGELOG.md has no text under '## $version'. Write that first."

{
    echo "version=$version"
    echo "series=${version%.*}"
} >> "$GITHUB_OUTPUT"
echo "Releasing $version."
