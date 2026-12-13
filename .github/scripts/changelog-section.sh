#!/usr/bin/env bash
# Prints the body of CHANGELOG.md's "## [<version>]" section (the lines up to the next section or the link
# definitions), for release notes. Fails if there is no such section.
# changelog-section.sh <version>. Run from the repository root.
set -euo pipefail

awk -v heading="## [$1]" '
  /^## \[/ { if (found) exit; if (index($0, heading) == 1) { found = 1; next } }
  /^\[[^]]+\]: / { if (found) exit }
  found { print }
  END { exit !found }
' CHANGELOG.md
