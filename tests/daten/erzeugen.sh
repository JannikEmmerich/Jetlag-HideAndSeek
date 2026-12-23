#!/bin/sh
# Schneidet die Testdaten aus einem OSM-Auszug. Braucht osmium (Paket osmium-tool) und
# https://download.bbbike.org/osm/bbbike/Karlsruhe/Karlsruhe.osm.pbf
#
#   sh tests/daten/erzeugen.sh Karlsruhe.osm.pbf
set -eu
quelle=$1
ziel=$(dirname "$0")/karlsruhe.osm.pbf
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
# Ohne Metadaten: Wer etwas wann eingetragen hat, gehört nicht in dieses Projekt.
opts='--no-progress --overwrite -f pbf,add_metadata=false'

# Linien und Halte: Karlsruhe vom Hauptbahnhof bis zum Schloss und Pforzheim Hauptbahnhof
osmium extract $opts -b 8.375,48.984,8.435,49.021 -s complete_ways -o "$tmp/ka.pbf" "$quelle"
osmium extract $opts -b 8.695,48.888,8.711,48.898 -s complete_ways -o "$tmp/pf.pbf" "$quelle"
osmium merge $opts -o "$tmp/mitte.pbf" "$tmp/ka.pbf" "$tmp/pf.pbf"
osmium tags-filter $opts -o "$tmp/oepnv.pbf" "$tmp/mitte.pbf" \
  r/route=subway,light_rail,tram,bus r/type=route_master r/public_transport=stop_area
osmium tags-filter $opts -o "$tmp/bahn.pbf" "$tmp/mitte.pbf" r/route=train
osmium tags-filter $opts -o "$tmp/sbahn.pbf" "$tmp/bahn.pbf" 'r/ref=S*'

# Orte und Gewässer im Umland
osmium tags-filter $opts -o "$tmp/orte.pbf" "$quelle" \
  nwr/leisure=golf_course nwr/tourism=museum,aquarium,zoo nwr/amenity=library
osmium extract $opts -b 8.24,48.89,8.57,49.12 -s smart -S types=multipolygon,waterway \
  -o "$tmp/umland.pbf" "$quelle"
osmium tags-filter $opts -o "$tmp/parks.pbf" "$tmp/umland.pbf" nwr/leisure=park nwr/waterway=river
osmium tags-filter $opts -o "$tmp/seen.pbf" "$tmp/umland.pbf" nwr/natural=water
osmium tags-filter $opts -o "$tmp/seen-mit-namen.pbf" "$tmp/seen.pbf" nwr/name

# Grenzen rund um das Stadtgebiet, vollständig
osmium extract $opts -b 8.27,48.93,8.55,49.10 -s smart -S types=boundary \
  -o "$tmp/stadt.pbf" "$quelle"
osmium tags-filter $opts -o "$tmp/grenzen.pbf" "$tmp/stadt.pbf" r/admin_level=6,8,9,10

# Gleise und Straßen der Linien liest der Import nicht, sie machen das meiste aus.
osmium merge --no-progress -f opl,add_metadata=false -o - "$tmp/oepnv.pbf" "$tmp/sbahn.pbf" \
  "$tmp/orte.pbf" "$tmp/parks.pbf" "$tmp/seen-mit-namen.pbf" "$tmp/grenzen.pbf" |
  sed -E '/^r.*[T,]type=route(,| )/ s/w[0-9]+@(forward|backward)?(,|$)//g' > "$tmp/alles.opl"
osmium cat $opts -F opl -o "$tmp/alles.pbf" "$tmp/alles.opl"
stand=$(osmium fileinfo -g header.option.timestamp "$quelle")
osmium extract $opts --set-bounds -b 8.03,48.73,8.81,49.27 -s complete_ways \
  --output-header "osmosis_replication_timestamp=$stand" -o "$ziel" "$tmp/alles.pbf"

# Gegenprobe für den Test des eigenen PBF-Lesers
anzahl() { osmium fileinfo -e --no-progress -g "data.count.$1" "$ziel"; }
printf '{ "nodes": %s, "ways": %s, "relations": %s }\n' \
  "$(anzahl nodes)" "$(anzahl ways)" "$(anzahl relations)" > "$(dirname "$0")/anzahl.json"
ls -l "$ziel"
