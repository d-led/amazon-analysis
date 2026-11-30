#!/usr/bin/env bash
# Zip the report into one archive a reader can open from disk.
# Extra arguments go through, e.g.  scripts/package.sh --output ~/report.zip
set -euo pipefail
cd "$(dirname "$0")/.."
exec node src/cli.js package "$@"
