# Etappe 1 ausprobieren

Hier legst du Spielgebiete an und prüfst die Daten dafür. Gespielt wird ab [Etappe 2](etappe-2.md).

Die App muss laufen, das steht in der [README](../README.md#starten). Am Handy geht es auch: Im selben WLAN öffnest du `http://` mit der IP-Adresse deines Rechners und `:3000`.

## 1. Karlsruhe importieren

1. Tippe auf „Als Host anmelden“, gib das Passwort aus `.env` ein und wähl „Neues Gebiet“.
2. Such „Karlsruhe“ und nimm den Treffer in Baden-Württemberg. Die Karte zeigt die Stadtgrenze, unter „Land“ steht Deutschland.
3. Wähl „Tram und Stadtbahn“ und „Bus“.
4. Tippe auf „Import starten“. Das dauert ein paar Minuten, du kannst die Seite solange schließen.

Die App lädt über Overpass in vielen kleinen Abfragen. Braucht der Server für eine davon zu lange, geht es mit kleineren weiter. Ist er überlastet, wartet die App bis zu dreimal und versucht es dann erneut. Woran es gerade hakt, steht unter dem Balken. Klappt es gar nicht, nimm Schritt 4.

## 2. Daten prüfen

Im Überblick sollten rund 350 Haltestellen und 60 Linien stehen, darunter die Hinweise vom Import.

- **Haltestellen:** Such die, an denen ihr oft seid. Stimmen Name, Stadtteil und Linien? Auf der Karte siehst du die einzelnen Bahnsteige als kleine Punkte.
- **Haltestellen prüfen:** Findet die App Haltestellen, die sehr ausgedehnt sind, keinen Namen haben oder dicht neben einer anderen liegen, steht das im Überblick. Tippe auf den Knopf und geh sie der Reihe nach durch:
  - „Umbenennen“ gibt ihr einen anderen Namen.
  - „Zusammenlegen“ macht aus zwei Haltestellen eine. Die andere wählst du aus der Liste oder auf der Karte.
  - „Aufteilen“ trennt Halte ab. Sie werden eine neue Haltestelle oder kommen zu einer in der Nähe.
  - „Passt so“ nimmt sie aus der Prüfliste.

  Das geht mit jeder Haltestelle, nicht nur mit den auffälligen. „Änderungen zurücknehmen“ stellt den Stand vom Import wieder her.

  Fehlt an einer Haltestelle der Name, sucht ihn der Import nebenan, wo ihn auch die Karte zeigt. Gebiete von vor dieser Änderung musst du dafür neu importieren.
- **Orte:** Öffne zum Beispiel „Museen“ und schalte einen Eintrag aus, den ihr nicht zählen wollt. Auf der Karte verblasst er.
- **Orte im Umland:** Der Schalter ganz oben unter „Orte“ entscheidet, ob Orte außerhalb der Stadt für Fragen zählen.
- **Grenzen:** Hier stehen die 27 Stadtteile.

Änderungen sind sofort gespeichert und lassen sich zurücknehmen. Falsche oder fehlende Ortstypen änderst du in `config/orte.yaml`.

## 3. Mehrere Orte zusammenfassen oder selbst zeichnen

**Stadt und Landkreis Karlsruhe:**

1. Such unter „Neues Gebiet“ nach „Karlsruhe“ und tippe den Treffer an.
2. Such danach „Landkreis Karlsruhe“ und tippe auch den an.

Beide stehen jetzt in der Liste und sind auf der Karte eine Fläche. Mit „Entfernen“ nimmst du einen Ort wieder heraus. Der Import mit Tram, S-Bahn und Bus dauert über Overpass einige Minuten, heraus kommen knapp 1.000 Haltestellen.

**Eine Fläche zeichnen:**

1. Tippe auf „Fläche selbst zeichnen“ und zoome zu eurem Gebiet.
2. Tippe die Ecken der Reihe nach an und schließ die Fläche mit einem grünen Punkt.
3. Zieh an den Punkten, bis es passt, und tippe auf „Fertig“.

Gezeichnete Flächen und Orte aus der Suche lassen sich mischen. Zwei Gebiete, die du schon importiert hast, kann die App nicht verbinden. Leg dafür ein neues mit beiden Orten an.

## 4. Auf deinem Rechner importieren

Das brauchst du, wenn Overpass deinen Server sperrt.

1. Füll „Neues Gebiet“ wie oben aus und öffne ganz unten „Lieber auf meinem Rechner laden“.
2. Lade „Skript“ und „Auftrag“ in denselben Ordner.
3. Öffne dort ein Terminal:

   ```sh
   node gebiet-import.mjs auftrag-karlsruhe.json
   ```

4. Lade die Datei `gebiet-karlsruhe.json.gz` in der App hoch.

**Sag mir bitte, ob das klappt.** Der voreingestellte Server `overpass-api.de` trennt aus meiner Testumgebung die Verbindung, deshalb habe ich mit einem anderen getestet. Von deinem Anschluss aus sollte er gehen.

## 5. Baden-Württemberg mit S-Bahn

Über Overpass geht das auch, dauert aber je nach Server einige Minuten bis über eine Stunde. Schneller ist ein OSM-Auszug:

1. Lade bei [Geofabrik](https://download.geofabrik.de/europe/germany/baden-wuerttemberg.html) die Datei `baden-wuerttemberg-latest.osm.pbf`.
2. Such in der App „Baden-Württemberg“, wähl nur „S-Bahn“ und lade Skript und Auftrag wie in Schritt 4.
3. Starte das Skript mit dem Auszug:

   ```sh
   node gebiet-import.mjs auftrag-baden-wuerttemberg.json --auszug baden-wuerttemberg-latest.osm.pbf
   ```

4. Lade das Ergebnis hoch und schalte unter „Orte“ das Umland aus. Der Auszug endet an der Landesgrenze, dahinter fehlt also alles. Soll das Umland mitzählen, brauchst du den Auszug für ganz Deutschland.

Statt am eigenen Rechner geht das auch auf dem Server: Leg den Auszug in den Ordner `daten/auszuege`. Beim Anlegen eines Gebiets kannst du ihn dann als Quelle wählen.

## 6. Ganz Deutschland

Mit S-Bahn und Regionalzug sind das 6.464 Haltestellen auf 792 Linien.

1. Such „Deutschland“ und wähl „S-Bahn“ und „Regionalzug“. Bus lass aus, das habe ich in dieser Größe nicht getestet.
2. Öffne „Ortstypen und Grenzen ändern“ und schalte „Stadtteil“ aus. Stadtteile decken in OSM nur 44 % des Landes ab, und ohne sie braucht jedes Handy rund 200 MB weniger Speicher.
3. Lade Skript und Auftrag wie in Schritt 5, dazu den Auszug [`germany-latest.osm.pbf`](https://download.geofabrik.de/europe/germany.html) mit knapp 5 GB.
4. Gib Node beim Start mehr Speicher, mit den üblichen gut 2 GB bricht das Skript ab:

   ```sh
   node --max-old-space-size=6000 gebiet-import.mjs auftrag-deutschland.json --auszug germany-latest.osm.pbf
   ```

   Auf meinem Testrechner lief es 10 bis 13 Minuten und belegte bis zu 3,5 GB.
5. Lade das Ergebnis hoch und schalte unter „Orte“ das Umland aus.

Mit einem eigenen Overpass-Server geht es auch ohne Skript direkt in der App, bei mir in 10 Minuten. Hat er nur Daten für Deutschland, schalte danach ebenfalls das Umland aus. Öffentliche Overpass-Server nimm dafür nicht: Dort soll jeder höchstens [etwa 1 GB am Tag](https://dev.overpass-api.de/overpass-doc/en/preface/commons.html) laden, und so viel braucht schon dieser eine Import.

**Vor dem Spiel:**

- Der Server der App sollte 4 GB Arbeitsspeicher haben.
- Öffnet das Spiel im WLAN einmal auf jedem Handy, denn jedes lädt dabei rund 20 MB. Ich konnte das nur im Browser mit nachgestelltem Handy testen. Kommt ein echtes damit nicht klar, zeigt es sich so rechtzeitig.

## 7. Andere Länder

Such zum Beispiel „Straßburg“ oder „Wien“. Unter „Land“ steht dann das Land des ersten Orts, und die App nimmt die Grenzen, die es dort gibt. In den Fragen heißen sie auf Deutsch und in der Landessprache, etwa „Stadtviertel / quartier“. Eingerichtet sind 46 Länder in Europa, sonst steht dort „anderes Land“.

- **Gezeichnete Fläche:** Wähl das Land selbst, die App kennt nur das von gesuchten Orten.
- **Zu grob oder zu fein:** Welche Ebenen geladen werden, änderst du unter „Ortstypen und Grenzen ändern“, für immer in `config/verwaltung.yaml`. Was es vor Ort nicht gibt, lässt der Import weg und meldet es im Überblick.
- **Züge:** „S-Bahn“ lädt die Vorortzüge, zum Beispiel die C-3 in Madrid, „Regionalzug“ den übrigen Nahverkehr wie den TER in Lyon. Manche Städte haben in OSM nur eins davon, wähl im Zweifel also beide. Dazwischen können Ausflugs- und Museumsbahnen sein, die schaltest du unter „Linien“ aus. Fehlt euch ein Zug, ergänz ihn in `config/verkehrsmittel.yaml`.

## Wenn etwas nicht klappt

| Problem | Abhilfe |
|---|---|
| „ist überlastet“ oder „antwortet nicht“ | Später noch einmal, auf dem eigenen Rechner oder mit einem [anderen Server](https://wiki.openstreetmap.org/wiki/Overpass_API#Public_Overpass_API_instances). Den trägst du als `OVERPASS_URL` in `.env` ein oder gibst ihn dem Skript mit `--overpass` mit. |
| „ist selbst für kleine Abfragen zu langsam“ | Nimm einen anderen Server oder einen OSM-Auszug wie in Schritt 5. |
| Die Ortssuche fehlt | Sie ist ab Werk aus. Entferne in `.env` das `#` vor `NOMINATIM_URL`. |
| Eine Haltestelle steht doppelt da | Öffne eine davon und tippe auf „Zusammenlegen“. |
| Eine Haltestelle hat keinen Namen oder reicht viel zu weit | Öffne sie und nimm „Umbenennen“ oder „Aufteilen“. |
| Eine Linie fehlt | Prüf unter „Linien“, ob das Verkehrsmittel an ist. Bus und Regionalzug werden nur geladen, wenn du sie vorher auswählst. Ist das Gebiet schon älter, importier es neu: Die App erkennt inzwischen mehr Züge. |

## Eigener Overpass-Server

Trag ihn in `.env` als `OVERPASS_URL` ein, mit der ganzen Adresse bis `/api/interpreter`.

- **Hinter Cloudflare:** Cloudflare bricht Abfragen nach 125 Sekunden ohne Antwort mit HTTP 524 ab. Der Import bleibt darunter und teilt, was länger dauert. Erreicht die App deinen Server auch direkt, etwa im selben Netz, nimm trotzdem lieber diese Adresse. `localhost` geht dabei nicht, denn das ist in Docker die App selbst.
- **Flächendaten** („areas“) braucht er nicht. Ohne sie weiß der Import nur nicht, in welcher Gemeinde oder welchem Kreis euer ganzes Gebiet liegt, und danach fragt im Spiel niemand.
