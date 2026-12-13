#!/usr/bin/env bash
# Fails unless the version shown in the page footer (package.json) is higher than on <base>, package-lock.json carries
# the same version, and CHANGELOG.md has a "## [<version>]" section. Every pull request needs a bump.
# check-version-bump.sh <base ref>. Run from the repository root.
set -euo pipefail

base=$1

json_field() { node -e "const j = JSON.parse(require('fs').readFileSync(0, 'utf8')); console.log($1)"; }

version=$(json_field j.version < package.json)
base_version=$(git show "$base:package.json" | json_field j.version)
lock_version=$(json_field j.version < package-lock.json)
lock_root_version=$(json_field 'j.packages[""].version' < package-lock.json)

fail() {
    echo "::error title=$1::$2"
    exit 1
}

semver='^[0-9]+\.[0-9]+\.[0-9]+$'
[[ $version =~ $semver ]] || fail "Bad version" "package.json version \"$version\" is not MAJOR.MINOR.PATCH."

# sort -V orders plain MAJOR.MINOR.PATCH versions correctly
if [[ $version == "$base_version" || $(printf '%s\n%s\n' "$base_version" "$version" | sort -V | tail -n 1) != "$version" ]]; then
    fail "Version not bumped" "package.json is $version, $base_version on $base: bump it with \`npm version --no-git-tag-version patch|minor|major\` and add its CHANGELOG.md section."
fi

if [[ $lock_version != "$version" || $lock_root_version != "$version" ]]; then
    fail "package-lock.json out of step" "package-lock.json has $lock_version / $lock_root_version, package.json $version: run \`npm install\` or bump with \`npm version\`."
fi

grep -qE "^## \[${version//./\\.}\]" CHANGELOG.md ||
    fail "Changelog missing" "CHANGELOG.md has no \"## [$version]\" section."

echo "Version $base_version -> $version, with a CHANGELOG.md section."
