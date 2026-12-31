#!/usr/bin/env bash
set -euo pipefail

export PATH="/Users/sahinkilinc/.local/share/media-tools/envs/media/bin:$PATH"
SRC_DIR="${1:-private/originals/video}"
OUT_DIR="${2:-private/clips}"
mkdir -p "$OUT_DIR"

for f in "$SRC_DIR"/*.{mp4,mov,MP4,MOV,m4v}; do
  [ -e "$f" ] || continue
  base="$(basename "${f%.*}")"
  out="$OUT_DIR/${base}.mp4"
  echo "Processing $f -> $out"
  ffmpeg -y -i "$f" -t 15 \
    -vf "scale='min(1280,iw)':'min(720,ih)':force_original_aspect_ratio=decrease,scale=trunc(iw/2)*2:trunc(ih/2)*2,fps=24" \
    -c:v libx264 -preset medium -crf 23 -pix_fmt yuv420p \
    -c:a aac -b:a 96k -ac 2 \
    -movflags +faststart \
    "$out"
done
echo "Clips ready in $OUT_DIR"
