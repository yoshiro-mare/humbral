#!/bin/sh
# Renders every deliverable. Variants are swapped in as index.html one at a time
# (HyperFrames wants a single root composition in the project folder).
set -e
cd "$(dirname "$0")"
# the website owns the animation; the video renders the exact same file
cp ../web/lib/intro/humbral-intro.js assets/humbral-intro.js
mkdir -p renders
OUT="${1:-renders}"
cp index.html .index.main.html
npx hyperframes render -f 60 -q delivery -o "$OUT"/humbral-intro-1080p60.mp4 --quiet
cp variants/uhd.html index.html
npx hyperframes render -f 60 -q delivery -o "$OUT"/humbral-intro-4k60.mp4 --quiet
cp variants/alpha.html index.html
npx hyperframes render -f 60 --format mov -o "$OUT"/humbral-intro-alpha-1080p60.mov --quiet
cp .index.main.html index.html && rm .index.main.html
