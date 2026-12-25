# Begleit-App für „Hide and Seek“

Web-App fürs Handy, mit der wir das gekaufte Kartenspiel draußen spielen. Sie übernimmt Karte, Fragen, Timer und Wertung. Gezogen wird mit den echten Karten.

| Etappe | Stand |
|---|---|
| 1. OSM-Import, Karte, Spielgebiet | fertig, hier [ausprobieren](docs/etappe-1.md) |
| 2. Lobby, Teams, Echtzeit, Timer | fertig, hier [ausprobieren](docs/etappe-2.md) |
| 3. Fragen und Eingrenzung | fertig, hier [ausprobieren](docs/etappe-3.md) |
| 4. Flüche, Endphase, Umzug, Wertung, Push | fertig, hier [ausprobieren](docs/etappe-4.md) |
| 5. Server mit HTTPS: Caddy, Tunnel über Cloudflare oder eigener Reverse Proxy | fertig, hier [einrichten](docs/etappe-5.md) |

Alle Regeln, Entscheidungen und Etappen stehen in [PLAN.md](PLAN.md).

## Starten

Du brauchst [Node.js](https://nodejs.org/de/download) ab Version 22.18.

1. Pakete laden und die Vorlage für die Einstellungen kopieren:

   ```sh
   npm install
   cp .env.example .env
   ```

2. In `.env` ein Passwort eintragen und die Ortssuche einschalten. Was dabei zu beachten ist, steht in der Datei.

3. Bauen und starten:

   ```sh
   npm run build
   npm start
   ```

Die App läuft dann auf <http://localhost:3000>. Nach einem Update wiederholst du `npm install`, `npm run build` und `npm start`.

Draußen braucht ihr einen Server mit HTTPS, sonst geben die Handys ihren Standort nicht heraus. Wie du ihn mit Docker einrichtest, aktualisierst und sicherst, steht in der [Anleitung zu Etappe 5](docs/etappe-5.md).

## Anpassen

| Datei | Inhalt |
|---|---|
| `.env` | Passwort, Port, Adressen der Kartendienste, Weg ins Netz |
| `config/orte.yaml` | Ortstypen für die Fragen und ihre OSM-Tags |
| `config/verkehrsmittel.yaml` | welche Linien als U-Bahn, S-Bahn, Tram, Bus oder Regionalzug zählen |
| `config/verwaltung.yaml` | Verwaltungsgrenzen je Land |
| `config/fragen.yaml` | Fragearten, Karten, Entfernungen, Ablehnen, Austauschen |
| `config/startwerte.yaml` | Versteckzeit, Zonenradius und Antwortzeit je Spielgröße |

Die Dateien in `config/` sind kommentiert. Änderungen gelten nach einem Neustart für neue Importe und neue Spiele. Mit Docker übernimmt sie `docker compose up -d --build`.

## Entwickeln

| Befehl | Wirkung |
|---|---|
| `npm run dev` | Server und Oberfläche auf <http://localhost:5173>, laden bei Änderungen neu |
| `npm run check` | Typen prüfen |
| `npm test` | Unit-Tests, ohne Netz |
| `npm run e2e` | Browsertests, ohne Netz. Beim ersten Mal vorher `npx playwright install chromium` |
| `npm run e2e:container` | baut das Image, startet es mit Caddy auf <https://localhost> und spielt darin. Braucht Docker und die Ports 80, 443 und 3999 |

Auf GitHub laufen alle Tests bei jedem Pull Request.

## Daten

Haltestellen, Linien, Orte und Grenzen: © [OpenStreetMap-Mitwirkende](https://www.openstreetmap.org/copyright), Lizenz [ODbL](https://opendatacommons.org/licenses/odbl/1-0/). Hintergrundkarte: [OpenFreeMap](https://openfreemap.org), © [OpenMapTiles](https://openmaptiles.org).

Das ist ein privates Fanprojekt ohne Verbindung zu den Machern des Spiels.
