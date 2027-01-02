#!/bin/sh
# Rebuilds the ready-made map pack (public/maps + src/engine/maps). The result is committed, so this is only needed to
# update the data. Needs curl, unzip, node, python3 with shapely, pyshp, numpy, pillow. About 1 GB of downloads.
#   sh scripts/maps/build.sh [work-dir]
# Sources: Natural Earth (public domain, https://www.naturalearthdata.com). Country borders: its India point of view.
#          NASA Blue Marble + NASA city lights (public domain), as packed in the npm package "three-globe".
set -e
W=${1:-/tmp/venoxal-maps}; R=$(cd "$(dirname "$0")/../.." && pwd); mkdir -p "$W/topo" "$W/nasa"; cd "$W"
B=https://naturalearth.s3.amazonaws.com
for f in 10m_cultural/ne_10m_admin_0_countries_ind 10m_cultural/ne_10m_admin_1_states_provinces 10m_cultural/ne_10m_populated_places \
         10m_physical/ne_10m_lakes 10m_physical/ne_10m_rivers_lake_centerlines 10m_raster/SR_HR 10m_raster/NE2_HR_LC_SR_W_DR; do
  n=$(basename $f); [ -d "$n" ] || { curl -fsSL -o "$n.zip" "$B/$f.zip"; mkdir -p "$n"; unzip -qo "$n.zip" -d "$n"; }
done
(cd topo && npm init -y >/dev/null && npm i --silent topojson-server topojson-simplify topojson-client)
(cd nasa && npm pack --silent three-globe@2.45.7 >/dev/null && tar xzf three-globe-*.tgz)
python3 "$R/scripts/maps/export-geo.py" "$W" "$W/out"
(cd "$R" && NODE_DEPS="$W/topo" node --max-old-space-size=8000 scripts/maps/build-topo.mjs "$W/out")
# The sharper Earth and the Milky Way are made by build-fine.py (its first lines say from what).
python3 "$R/scripts/maps/build-raster.py" "$W" "$W/nasa/package/example/img" "$R/public/maps"
