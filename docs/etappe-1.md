# Etappe 1 ausprobieren

In dieser Etappe legst du Spielgebiete an und prüfst die Daten dafür. Spielen kann man noch nicht.

Die App muss laufen, das steht in der [README](../README.md#starten). Am Handy geht es auch: Im selben WLAN öffnest du `http://` mit der IP-Adresse deines Rechners und `:3000`. HTTPS ist erst für GPS nötig, also ab Etappe 2.

## 1. Karlsruhe importieren

1. Melde dich mit dem Passwort aus `.env` an und tippe auf „Neues Gebiet“.
2. Such „Karlsruhe“ und nimm den Treffer in Baden-Württemberg. Die Karte zeigt die Stadtgrenze.
3. Wähl „Tram und Stadtbahn“ und „Bus“.
4. Tippe auf „Import starten“. Das dauert ein paar Minuten, du kannst die Seite solange schließen.

Ist der Overpass-Server überlastet, wartet die App bis zu dreimal und versucht es dann erneut. Klappt es nicht, nimm Schritt 4.

## 2. Daten prüfen

Im Überblick sollten rund 350 Haltestellen und 60 Linien stehen, darunter die Hinweise vom Import.

- **Haltestellen:** Such die, an denen ihr oft seid. Stimmen Name und Linien? Auf der Karte siehst du die einzelnen Bahnsteige als kleine Punkte.
- **Haltestellen prüfen:** Findet die App Haltestellen, die sehr ausgedehnt sind, keinen Namen haben oder dicht neben einer anderen liegen, steht das im Überblick. Tippe auf den Knopf und geh sie der Reihe nach durch:
  - „Umbenennen“ gibt ihr einen anderen Namen.
  - „Zusammenlegen“ macht aus zwei Haltestellen eine. Die andere wählst du aus der Liste oder auf der Karte.
  - „Aufteilen“ trennt Halte ab. Sie werden eine neue Haltestelle oder kommen zu einer in der Nähe.
  - „Passt so“ nimmt sie aus der Prüfliste.

  Das geht mit jeder Haltestelle, nicht nur mit den auffälligen. „Änderungen zurücknehmen“ stellt den Stand vom Import wieder her.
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

Für so große Gebiete ist Overpass zu langsam. Nimm einen OSM-Auszug:

1. Lade bei [Geofabrik](https://download.geofabrik.de/europe/germany/baden-wuerttemberg.html) die Datei `baden-wuerttemberg-latest.osm.pbf`.
2. Such in der App „Baden-Württemberg“, wähl nur „S-Bahn“ und lade Skript und Auftrag wie in Schritt 4.
3. Starte das Skript mit dem Auszug:

   ```sh
   node gebiet-import.mjs auftrag-baden-wuerttemberg.json --auszug baden-wuerttemberg-latest.osm.pbf
   ```

4. Lade das Ergebnis hoch und schalte unter „Orte“ das Umland aus. Der Auszug endet an der Landesgrenze, dahinter fehlt also alles. Soll das Umland mitzählen, brauchst du den Auszug für ganz Deutschland.

Statt am eigenen Rechner geht das auch auf dem Server: Leg den Auszug in den Ordner `daten/auszuege`. Beim Anlegen eines Gebiets kannst du ihn dann als Quelle wählen.

## Wenn etwas nicht klappt

| Problem | Abhilfe |
|---|---|
| „ist überlastet“ oder „antwortet nicht“ | Später noch einmal, auf dem eigenen Rechner oder mit einem [anderen Server](https://wiki.openstreetmap.org/wiki/Overpass_API#Public_Overpass_API_instances). Den trägst du als `OVERPASS_URL` in `.env` ein oder gibst ihn dem Skript mit `--overpass` mit. |
| Die Ortssuche fehlt | Sie ist ab Werk aus. Entferne in `.env` das `#` vor `NOMINATIM_URL`. |
| Eine Haltestelle steht doppelt da | Öffne eine davon und tippe auf „Zusammenlegen“. |
| Eine Haltestelle hat keinen Namen oder reicht viel zu weit | Öffne sie und nimm „Umbenennen“ oder „Aufteilen“. |
| Eine Linie fehlt | Prüf unter „Linien“, ob das Verkehrsmittel an ist. Bus und Regionalzug werden nur geladen, wenn du sie vorher auswählst. |
