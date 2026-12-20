#!/bin/sh
# Generates the small test clip + photo used by examples/story-full-v2.json (not committed: media stays out of git).
set -e
D="$(cd "$(dirname "$0")/../.." && pwd)/examples/assets"
ffmpeg -y -loglevel error -f lavfi -i "testsrc2=size=1080x1920:rate=30:duration=8" -pix_fmt yuv420p "$D/demo-clip.mp4"
ffmpeg -y -loglevel error -f lavfi -i "gradients=s=800x600:d=1:speed=0.01" -frames:v 1 "$D/demo-photo.png"
echo "wrote $D/demo-clip.mp4 and demo-photo.png"
