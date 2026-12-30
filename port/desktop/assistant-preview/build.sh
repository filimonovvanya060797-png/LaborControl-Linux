#!/bin/bash
# Package the desktop binaries from this checkout with a private training profile.
set -euo pipefail
src=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)
dist=${1:?Specify the output directory of port/desktop/build.sh}
out=${2:?Specify a directory for the new archive}
mkdir -p -- "$out"
out=$(cd -- "$out" && pwd -P)
archive="$out/LaborControl-AG24.1-Assistant-2.3-Linux-amd64.tar.gz"
if [[ -e "$archive" ]]; then echo "Archive exists" >&2; exit 1; fi
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
name=LaborControl-Assistant-2.3
app="$work/$name"
mkdir -p "$app/.runtime"
install -m755 "$src/start.sh" "$app"
install -m644 "$src/README.txt" "$app"
install -m755 "$dist"/laborcontrol-{desktop,controller} "$app/.runtime/"
install -m644 "$dist/laborcontrol.svg" "$app/.runtime/"
node "$src/../../../prototype/assistant-v2/training.cjs" > "$app/.runtime/training.json"
(cd "$app" && sha256sum start.sh README.txt .runtime/* > SHA256SUMS)
tar -czf "$archive" -C "$work" "$name"
sha256sum "$archive"
