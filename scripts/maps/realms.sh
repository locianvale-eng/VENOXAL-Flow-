#!/bin/sh
# Rebuilds the old borders (public/maps/realms + src/engine/maps/realms.json). The result is committed, so this is only needed
# to update the data. Needs curl, unzip, node, python3 with shapely. About 10 minutes on 4 cores.
#   sh scripts/maps/realms.sh [work-dir]
# Source: Cliopatria (Seshat Global History Databank), CC BY 4.0, https://doi.org/10.5281/zenodo.24518977
#         described in https://doi.org/10.1038/s41597-025-04516-9. Changed here: borders rounded off, cut along our coast, thinned out.
# Not taken: borders after 1945 of states that still exist (the normal map shows them), alliances and vassal groups.
set -e
W=${1:-/tmp/venoxal-realms}; R=$(cd "$(dirname "$0")/../.." && pwd); mkdir -p "$W/topo"; cd "$W"
[ -f clio.zip ] || curl -fsSL -o clio.zip "https://zenodo.org/api/records/24518977/files-archive"
[ -d clio ] || { mkdir clio; unzip -qo clio.zip -d clio; find clio -name '*.zip' -exec unzip -qo {} -d clio \; ; }
G=$(find "$PWD/clio" -name '*.geojson*' | grep -v zip | head -1)
(cd topo && npm init -y >/dev/null && npm i --silent topojson-server topojson-simplify topojson-client)
node -e "const {feature}=require('$W/topo/node_modules/topojson-client'),fs=require('fs'),t=JSON.parse(fs.readFileSync('$R/public/maps/world-hd.json'));fs.writeFileSync('today.json',JSON.stringify(feature(t,t.objects.countries)))"
python3 -I "$R/scripts/maps/realms.py" "$G" "$W/today.json" "$W/realms" > realms.log
rm -rf "$R/public/maps/realms"; export NODE_DEPS="$W/topo"
for i in 0 1 2 3; do node "$R/scripts/maps/realms-topo.mjs" "$W/realms" $i/4 & done; wait
node "$R/scripts/maps/realms-topo.mjs" --index "$W"
