#!/usr/bin/env bash
# Transcodes user-supplied song files from private/music/src/ into normalized
# 192 kbps MP3 tracks under private/music/ matching content.json.
#
# Expected source filenames (any extension: .mp3, .m4a, .wav, .flac, .ogg):
#   pervane.*    -> private/music/pervane.mp3     (2021 Düğün)
#   kayahan_1.*  -> private/music/kayahan_1.mp3   (2025, 2015, 2014)
#   kayahan_2.*  -> private/music/kayahan_2.mp3   (2018, 2016)
#   italiano.*   -> private/music/italiano.mp3    (2024, 2019)
#   piano.*      -> private/music/piano.mp3       (Giriş, 2023, 2022, 2020, 2017)
#   violin.*     -> private/music/violin.mp3      (2026, Final mektup)
#   mektup_ses.* -> private/music/mektup_ses.mp3  (Mektup ses kaydı)
#
# Usage: bash scripts/prepare-music.sh

set -euo pipefail
export PATH="/Users/sahinkilinc/.local/share/media-tools/envs/media/bin:$PATH"

SRC_DIR="private/music/src"
OUT_DIR="private/music"
mkdir -p "$SRC_DIR" "$OUT_DIR"

shopt -s nullglob
count=0
for name in pervane kayahan_1 kayahan_2 italiano piano violin mektup_ses; do
  matches=("$SRC_DIR/$name".*)
  if [ ${#matches[@]} -eq 0 ]; then
    echo "skip: $name (no file in $SRC_DIR/)"
    continue
  fi
  src="${matches[0]}"
  dst="$OUT_DIR/$name.mp3"
  echo "transcoding: $src -> $dst"
  ffmpeg -y -v error -i "$src" -vn \
    -af "loudnorm=I=-16:TP=-1.5:LRA=11" \
    -c:a libmp3lame -b:a 192k -ar 44100 "$dst"
  count=$((count + 1))
done
echo "Done. Prepared $count track(s) in $OUT_DIR/"
