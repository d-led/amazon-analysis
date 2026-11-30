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

template=templates/analysis-note.txt
[ -f "$template" ] || { echo "missing $template: the note that goes inside output/" >&2; exit 1; }
sed "s/{{date}}/$(date +%Y-%m-%d)/" "$template" > "$output_of/README.txt"

packed=$(cd "$(dirname "$output_of")" && pwd)
cd "$packed"
zip -r -q -X -y "$destination" "$(basename "$output_of")" \
  -n .jpg:.jpeg:.png:.webp:.gif:.pdf:.zip \
  -x "$(basename "$output_of")/snapshots/*" "$(basename "$output_of")/snapshots" '*.DS_Store'

echo "packed $destination · $(du -h "$destination" | cut -f1)"
