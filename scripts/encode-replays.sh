#!/usr/bin/env bash
# Trims the clips from tests/record-replays.cjs to their best moments and encodes small, muted,
# looping MP4s (H.264, plays everywhere) + a poster frame into public/replays/.
#   land = 960x540 (desktop / landscape), port = 540x960 (phones)
# Usage: bash scripts/encode-replays.sh
set -euo pipefail
SRC=tests/artifacts/replays
OUT=public/replays
mkdir -p "$OUT"
# game  land-offset port-offset seconds   (offset = seconds after gameplay starts)
CLIPS="gunner-rush 6 6 8
street-clash 8 7 8
duck-blast 2 3 7
strike-bowling 8 7 7
dunk-rush 2 2 7
neon-dash 6 4 8"
while read -r g lo po secs; do
  for o in land port; do
    in="$SRC/$o/$g.webm"
    [ -f "$in" ] || { echo "missing $in"; continue; }
    start=$(node -e "console.log(require('./$SRC/$o/$g.json').start)")
    off=$([ "$o" = land ] && echo "$lo" || echo "$po")
    ss=$(node -e "console.log(($start + $off).toFixed(2))")
    ffmpeg -nostdin -loglevel error -y -ss "$ss" -t "$secs" -i "$in" -an -r 24 \
      -c:v libx264 -preset veryfast -crf 30 -pix_fmt yuv420p -profile:v main -movflags +faststart "$OUT/$g-$o.mp4"
    ffmpeg -nostdin -loglevel error -y -ss "$ss" -i "$in" -frames:v 1 -q:v 6 "$OUT/$g-$o.jpg"
    echo "  $OUT/$g-$o.mp4  $(du -k "$OUT/$g-$o.mp4" | cut -f1) KB"
  done
done <<< "$CLIPS"
