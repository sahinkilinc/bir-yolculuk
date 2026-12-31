#!/usr/bin/env bash
set -euo pipefail

SRC="${1:-private/originals}"
OUT="${2:-private/ready}"
mkdir -p "$OUT"

find "$SRC" -type f \( -iname "*.jpg" -o -iname "*.jpeg" -o -iname "*.png" -o -iname "*.heic" \) ! -path "*/wedding_thumbs/*" | while read -r f; do
  rel="${f#"$SRC"/}"
  base="${rel%.*}"
  out="$OUT/${base}.jpg"
  mkdir -p "$(dirname "$out")"
  echo "Prep $f -> $out"
  sips -s format jpeg -s formatOptions 85 -Z 2048 "$f" --out "$out" >/dev/null
done
echo "Images ready in $OUT"
