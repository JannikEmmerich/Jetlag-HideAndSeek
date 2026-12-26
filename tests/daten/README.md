# Testdaten

Ein kleiner Ausschnitt echter OpenStreetMap-Daten, damit die Tests ohne Netz laufen.

| Datei | Inhalt |
|---|---|
| `karlsruhe.osm.pbf` | OSM-Auszug: Linien und Halte der Karlsruher Innenstadt und am Pforzheimer Hauptbahnhof, dazu Orte, Gewässer und Grenzen im Umland |
| `overpass/*.json.gz` | Zwei aufgezeichnete Overpass-Importe für dasselbe Gebiet in der Innenstadt: `schnell` mit möglichst wenigen Abfragen, `langsam` von einem Server, der nur kleine schafft |
| `gebiet-karlsruhe.json.gz` | Fertige Gebietsdatei für Karlsruhe und den Landkreis, geladen über `overpass-api.de` am 24.12.2026. Daran prüfen Tests die Fragen. |
| `config/` | Verkehrsmittel, Ortstypen und Grenzen für die Tests. So könnt ihr `config/` im Hauptordner ändern, ohne dass Tests scheitern. |
| `anzahl.json` | Zahl der Elemente im Auszug laut `osmium`, als Gegenprobe für den eigenen PBF-Leser |

Der Auszug stammt von [BBBike](https://download.bbbike.org/osm/bbbike/Karlsruhe/) und hat den
Stand 19.12.2026. Die Overpass-Antworten kommen von einem eigenen Server mit Auszügen vom selben
Tag. Wer etwas wann in OpenStreetMap eingetragen hat, ist überall entfernt, ebenso die Gleise und
Straßen der Linien.

**Die Kartendaten in diesem Ordner sind © [OpenStreetMap-Mitwirkende](https://www.openstreetmap.org/copyright)
und stehen unter der [Open Database License (ODbL) 1.0](https://opendatacommons.org/licenses/odbl/1-0/).**

## Neu erzeugen

Nötig ist das nur, wenn der Import andere Daten braucht.

```sh
# Auszug, braucht osmium-tool und den Karlsruher Auszug von BBBike
sh tests/daten/erzeugen.sh Karlsruhe.osm.pbf

# Overpass-Antworten, sobald sich die Abfragen in packages/import/src/overpass.ts ändern
node tests/daten/overpass-aufnehmen.ts https://overpass-api.de/api/interpreter "dein-user-agent/1.0"
```

Danach können sich Zahlen und Namen in `packages/import/test/karlsruhe.test.ts` ändern. Beide
Quellen sollten ungefähr gleich alt sein, denn ein Test vergleicht sie miteinander.
