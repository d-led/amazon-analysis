#!/usr/bin/env bash
# The whole of output/ as one archive: the shop's pages, the datasets parsed out
# of them, the picture cache and the built report. This is the store to move to
# another disk, not the report a reader opens — for that, scripts/package.sh.
#
# output/snapshots/ stays out: those are archives themselves, and each run would
# carry the previous one inside. So the archive is written there, where nothing
# packs it.
#
# zip(1) rather than src/zip.js: the archive holds gigabytes and is written
# straight to disk instead of a buffer in memory, and zip records the byte
# offsets above 4 GB that the in-memory writer has no need for.
#
# Usage:  scripts/package-analysis.sh [somewhere.zip]
set -euo pipefail
cd "$(dirname "$0")/.."

output=${AMAZON_OUTPUT:-output}
[ -d "$output/raw" ] || { echo "no harvest in $output: nothing to pack" >&2; exit 1; }
command -v zip >/dev/null || { echo "zip is not installed" >&2; exit 1; }

destination=${1:-"$output/snapshots/amazon-analysis-$(date +%Y-%m-%d).zip"}
destination=${destination/#\~/$HOME}
mkdir -p "$(dirname "$destination")"
destination="$(cd "$(dirname "$destination")" && pwd)/$(basename "$destination")"

output_of=$(cd "$output" && pwd)
case "$destination" in
  "$output_of"/snapshots/*) ;;
  "$output_of"/*)
    echo "write the archive outside $output, or into $output/snapshots/" >&2
    exit 1
    ;;
esac
[ -e "$destination" ] && { echo "already there: $destination — move it or name another" >&2; exit 1; }

note=$(mktemp -d)
trap 'rm -rf "$note"' EXIT
cat > "$note/README.txt" <<NOTE
The Amazon purchasing report — the whole store

Packed $(date +%Y-%m-%d). This is not the report a reader opens; it is
everything behind it, kept so the harvest need not be repeated.

  raw/       the shop's pages, exactly as the browser rendered them
  data/      orders and articles, parsed out of raw/
  images/    every article picture, cached
  report/    the site: unpack it and open report/index.html

output/snapshots/ is not inside: those are the archives themselves.

This is your own purchase history and it carries a name and an address.
Not for publishing.
NOTE

packed=$(cd "$(dirname "$output_of")" && pwd)
cd "$packed"
zip -r -q -X -y "$destination" "$(basename "$output_of")" \
  -n .jpg:.jpeg:.png:.webp:.gif:.pdf:.zip \
  -x "$(basename "$output_of")/snapshots/*" "$(basename "$output_of")/snapshots" '*.DS_Store'
(cd "$note" && zip -q -X "$destination" README.txt)

echo "packed $destination · $(du -h "$destination" | cut -f1)"
