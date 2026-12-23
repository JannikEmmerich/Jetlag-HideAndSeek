# Plan und Übergabe: Begleit-App für „Hide and Seek“

**Stand 23.12.2026:** Rückfragen beantwortet, Plan geschrieben, noch kein Code. Gebaut wird erst nach deinem OK.

Diese Datei enthält alles, was eine neue Session braucht: Stand, Entscheidungen, Plan, geprüfte Ergebnisse und im Anhang den Auftrag im Wortlaut. Wo sich Auftrag und Entscheidungen widersprechen, gelten die Entscheidungen.

| Abschnitt | Inhalt |
|---|---|
| 1 | In der nächsten Session weitermachen |
| 2 | Das bestätigst du mit deinem OK |
| 3 | Deine Entscheidungen aus den Rückfragen |
| 4 bis 9 | Der Plan: Eingrenzung, Geheimhaltung, Ablauf, Fragen, Import, Technik |
| 10 | Etappen mit Tests und Anleitung zum Ausprobieren |
| 11 | Was noch nicht geprüft ist |
| 12 und Anhang | Quellen, Auftrag im Wortlaut |

## 1. In der nächsten Session weitermachen

1. **Datei verfügbar machen:** Entweder vorher den Pull Request nach `master` mergen oder die neue Session auf dem Branch `claude/quirky-cray-61nnl1` starten.
2. **Netzwerkzugriff freigeben:** In der Titelleiste der Session das Menü der Cloud-Umgebung öffnen, dann „Edit“ und „Network access“. Entweder eine breitere Stufe wählen oder die Adressen unten eintragen und den Haken bei „Allow package managers“ lassen.
3. **Diesen Text senden:**

   > Lies PLAN.md komplett. Der Plan ist freigegeben, mit diesen Änderungen: … (oder: ohne Änderungen). Kläre zuerst, was in Abschnitt 11 mit Netzzugriff klärbar ist, und trag die Ergebnisse in PLAN.md ein. Bau dann Etappe 1.

| Adresse | Wofür | Nötig |
|---|---|---|
| `overpass-api.de` | Haltestellen, Linien, Orte, Grenzen | ja |
| `nominatim.openstreetmap.org` | Ortssuche | ja |
| `tiles.openfreemap.org` | Hintergrundkarte | ja |
| `overpass.private.coffee` | zweiter Overpass-Server, falls der erste ablehnt | empfohlen |
| `operations.osmfoundation.org`, `openfreemap.org` | Nutzungsbedingungen im Original lesen | optional |
| `jet-lag-web.pages.dev`, `jetlag.denull.ru`, `rules.jetlagthegame.com` | Regeldetails nachlesen | optional |

Hinweise zur Cloud-Umgebung, am 23.12.2026 ausprobiert:

- Node 22.24 und Playwright 1.63 mit Chromium sind vorinstalliert. Andere Playwright-Versionen finden diesen Browser nicht. Also `@playwright/test` auf 1.63.0 festlegen oder `executablePath: '/opt/pw-browsers/chromium'` setzen.
- Docker ist installiert, der Dienst läuft aber nicht von selbst. `dockerd` startet von Hand. Ein Image habe ich noch nicht gebaut.
- MapLibre 6 zeichnet im Testbrowser ohne Grafikkarte, simuliertes GPS funktioniert ebenfalls. MapLibre 6 besteht nur aus ES-Modulen mit getrennter Worker-Datei, die mit ausgeliefert werden muss.

## 2. Das bestätigst du mit deinem OK

Diese Punkte gehen über deinen Auftrag hinaus oder legen ihn aus. Streich oder ändere, was dir nicht passt.

1. **Arbeitstitel „Abgetaucht“.** Der Name steht im Code an einer einzigen Stelle. Alternativen: „Zonenfuchs“, „Haltestelle Unbekannt“.
2. **Der Standort des versteckten Teams verlässt dessen Handys nie.** Den Antwortvorschlag berechnet das Handy selbst. Der Server kennt nur die gewählte Haltestelle.
3. **Ein „Nein“ endet nicht am Rand des Spielgebiets.** Du hattest geschrieben, die Gegenantwort sei der Rest des Spielgebiets. Eine Zone darf aber über den Rand hinausragen, und ihr dürft euch dort bewegen. Würde ich am Rand abschneiden, fiele eine mögliche Haltestelle zu Unrecht weg.
4. **Linien-Fragen gelten für die Haltestelle, nicht für den Standort.** Gefragt wird, ob die Linie an der gewählten Haltestelle hält.
5. **Orte wie Parks zählen mit ihrem Mittelpunkt,** Grenzen, Flüsse und Küsten mit ihrem Verlauf. Pro Ortstyp einstellbar.
6. **„Freie Frage“ als siebte Art.** Für Karten, die sich nicht aus OSM berechnen lassen, zum Beispiel zur Höhe über dem Meer. Die Antwort ist Text, ausgeschlossen wird von Hand.
7. **Ein Passwort zum Anlegen von Spielen.** Mitspielen geht weiter ohne Konto. Ohne Passwort könnte jeder, der die Adresse findet, auf deinem Server Importe starten.
8. **Caddy als zweiter Container.** Die App ist ein einziger Container. Caddy läuft davor und kümmert sich nur um HTTPS.
9. **„Gefunden“ bestätigt die Gegenseite.** Drücken dürfen beide Seiten, die Zeit stoppt sofort. Lehnt die Gegenseite ab, läuft die Zeit rückwirkend weiter.
10. **Ein Pull Request pro Etappe.** Danach halte ich an, damit du ausprobieren kannst.

## 3. Deine Entscheidungen aus den Rückfragen

| Thema | Entscheidung |
|---|---|
| Gebiet | „Baden-Württemberg oder Karlsruhe. Vielleicht auch in anderen Europäischen Städten/Regionen“ |
| Mitspielende | Anzahl variabel. „Mach am besten eine Teamfunktion und dass mehrere Personen einem Team beitreten können.“ |
| Rollen | In jeder Runde versteckt sich ein Team in einer gemeinsamen Zone. Alle anderen suchen gemeinsam: eine Karte, eine Fragenliste, höchstens eine offene Frage |
| Verkehrsmittel | Je Gebiet wählbar. „In ganz BW vermutlich nur S-Bahn. In Karlsruhe Bus+Tram.“ |
| Endphase | Den Hinweis bekommt nur das versteckte Team. Nach dem Knopfdruck sehen alle, dass die Endphase läuft |
| Sonderkarten | Frage ablehnen, Frage austauschen, umziehen: „Alle drei, aber einzeln konfigurierbar.“ |
| Antwortzeit abgelaufen | Die Suchzeit hält an, bis die Antwort da ist, und es gibt keine Karten |
| Server | Mietserver mit eigener Domain |

## 4. Eingrenzung

### 4.1 Die Regel

Sei $h$ eine Haltestelle, $r$ der Zonenradius, $d$ die Entfernung auf der Erdkugel und $Z_h = \lbrace p : d(p,h) \le r \rbrace$ die Zone. $A_1, \dots, A_n$ sind die erlaubten Flächen der Antworten vor der Endphase, $E_1, \dots, E_m$ die aus der Endphase. Dann gilt:

$$h \text{ bleibt möglich} \iff Z_h \cap A_i \neq \emptyset \text{ für jedes } i \quad \text{und} \quad Z_h \cap E_1 \cap \dots \cap E_m \neq \emptyset$$

Die Flächen $A_i$ werden nie miteinander geschnitten, auch nicht für die Anzeige. Die Karte zeigt die verbleibenden Haltestellen mit ihren Zonen und beim Antippen einer Frage deren einzelne Fläche. Ohne Endphasen-Antworten entfällt die zweite Bedingung.

### 4.2 Die Formeln

Geprüft wird direkt mit Entfernungen, nicht mit gezeichneten Polygonen. Das ist genau, schnell und funktioniert auch in der Größe von Baden-Württemberg.

| Frage | Ja, wärmer oder Ort genannt | Nein, kälter oder außerhalb |
|---|---|---|
| Radar mit Radius $D$ um $s$ | $d(h,s) \le D + r$ | $d(h,s) + r \gt D$ |
| Thermometer von $a$ nach $b$ | $\delta_{ab}(h) \ge -r$ | $\delta_{ab}(h) \le r$ |
| Matching, nächster Ort der Fragenden ist $x_0$ | $d(h,V_0) \le r$ | $\delta_{i0}(h) \lt r$ für mindestens einen anderen Ort $x_i$ |
| Measuring, Abstand der Fragenden zu $X$ ist $D$ | $d(h,X) \le D + r$ | es gibt $p \in Z_h$ mit $d(p,X) \ge D$ |
| Tentakel mit Radius $N$ um $s$, genannter Ort $x_k$ | $Z_h$ berührt $V_k \cap K(s,N)$ | $d(h,s) + r \gt N$ |
| Verwaltungsgrenze | $Z_h$ berührt das Polygon | $Z_h$ liegt nicht ganz im Polygon |
| Linie | Haltestelle liegt an der Linie | Haltestelle liegt nicht an der Linie |

- $\delta_{ab}(h) = R \arcsin \left( h \cdot \frac{b-a}{\lVert b-a \rVert} \right)$ ist der Abstand von $h$ zur Mittelsenkrechten zwischen $a$ und $b$, positiv auf der Seite von $b$. Punkte sind Einheitsvektoren, $R$ ist der Erdradius.
- $V_k$ ist die Voronoi-Zelle von $x_k$, $K(s,N)$ der Kreis um $s$ mit Radius $N$. Beim Tentakel zählen für die Zellen nur die Orte innerhalb des Kreises.
- **Abstand zur Zelle:** Die Zelle wird gnomonisch auf eine Ebene um $h$ projiziert. Großkreise werden dabei zu Geraden. Der nächste Punkt ist der Nullpunkt, ein Lotfußpunkt oder eine Ecke.
- **Measuring „Nein“:** Bei einem einzelnen Ort genügt $d(h,X) + r \ge D$. Mehrere Orte können die Zone gemeinsam überdecken, dann ist das zu großzügig. Zu prüfen sind die Voronoi-Ecken in der Zone, die Schnittpunkte der Zellgrenzen mit dem Zonenrand und je Ort der gegenüberliegende Randpunkt. Bei Flüssen und Grenzen wird die Zone im 25-m-Raster abgetastet. Im Zweifel bleibt die Haltestelle möglich.
- **Endphase:** Hier reichen Polygone, weil alles auf die Zone zugeschnitten ist. Geschnitten wird mit Turf. Ist die Schnittmenge leer, meldet die App einen Widerspruch, statt alles auszuschließen.

### 4.3 Was schon geprüft ist

Ein Wegwerfskript hat die Formeln für Radar, Thermometer, Matching und Measuring gegen dichtes Abtasten der Zone (3.360 Punkte) verglichen: 14.400 zufällige Fälle, je zur Hälfte im Maßstab Karlsruhe (400 m) und Baden-Württemberg (800 m).

- Keine Haltestelle wurde zu Unrecht ausgeschlossen. Die wahre Haltestelle blieb immer möglich, auch wenn der Standort in der Zone für jede Antwort neu gewürfelt wurde.
- In einem Fall war die einfache Formel für Measuring „Nein“ zu großzügig. Daher die genauere Prüfung oben.
- **`turf.voronoi` ist unbrauchbar.** Es rechnet in Grad statt auf der Kugel. In einer Stichprobe mit je 12 zufälligen Orten landeten rund 15 % der Punkte in der falschen Zelle, in Karlsruhe war der angeblich nächste Ort bis zu 2,9 km weiter weg als der wirklich nächste. Zellen kommen deshalb aus `d3-geo-voronoi`.
- Eine flache Projektion reicht auch nicht: Über ganz Baden-Württemberg liegen Entfernungen bis zu 1,9 km daneben.

Tentakel, Verwaltungsgrenzen und die Endphase sind noch nicht nachgerechnet.

### 4.4 Folgen für den Code

- Jede Frageart liefert drei Funktionen: ob eine Antwort an einem Punkt gilt (für den Antwortvorschlag), ob eine Zone die Fläche berührt (für die Eingrenzung) und die Fläche als Polygon (nur für die Anzeige).
- Die Eingrenzung wird immer neu aus der ganzen Antwortliste berechnet. Korrekturen brauchen deshalb keine Sonderbehandlung.
- Vorschau und Eingrenzung laufen auf dem Handy in einem Web Worker, damit die Karte flüssig bleibt.
- Bleibt keine Haltestelle übrig, zeigt die App, bei welcher Antwort eine Korrektur wieder Haltestellen möglich machen würde.

## 5. Geheimhaltung

- **Eigene Sicht je Rolle:** Der Server baut die Daten für Suchende aus einer festen Liste erlaubter Felder. Haltestelle und Position kommen in diesem Datentyp gar nicht vor, können also nicht versehentlich mitgehen.
- **Hinweis auf die Endphase:** Der Server berechnet ihn aus Haltestelle und Standorten der Suchenden und schickt ihn nur an das versteckte Team.
- **Fotos:** Handyfotos enthalten oft GPS-Koordinaten. Der Server speichert jedes Foto neu ohne Metadaten. Mit `sharp` getestet, danach war nichts mehr enthalten.
- **Push:** Die Texte nennen nur das Ereignis, zum Beispiel „Neue Antwort“, nie den Inhalt.
- **Host:** Er spielt normal mit und sieht nur, was seine Rolle sehen darf.
- **Beitritt mitten in der Runde:** Wer ins versteckte Team will, muss von diesem Team bestätigt werden.
- **Einzige Ausnahme:** Beim Umziehen wird die alte Haltestelle aufgedeckt, weil die Karte das verlangt. Die neue bleibt geheim.

**Der Beweis im Test:** Zwei Partien laufen mit denselben Aktionen und Antworten, aber verschiedenen Haltestellen, bei fester Uhr und festen Kennungen. Alles, was Suchende per WebSocket, HTTP und Push erhalten, muss Byte für Byte gleich sein. So fallen auch indirekte Hinweise auf, die eine Suche nach dem Haltestellennamen übersehen würde.

Nicht geschützt ist, wer Zugriff auf den Server selbst hat: In der Datenbank steht die Haltestelle.

## 6. Spielablauf

**Phasen:** Lobby, Versteckzeit, Suchzeit, Endphase, Ergebnis, dann das nächste Team.

**Gezählte Zeit:** Sie läuft ab Beginn der Suchzeit. Sie steht still bei Pause, bei abgelaufener Antwortzeit, während eines Umzugs und solange keine Haltestelle gewählt ist. Mit den laufenden Abschnitten $k$ und den Zeitboni $B$ ergibt sich:

$$T = \sum_k \left( t_k^{\text{Ende}} - t_k^{\text{Start}} \right) + B$$

Es gewinnt das Team mit der längsten einzelnen Zeit.

| Startwert | S | M | L |
|---|---|---|---|
| Versteckzeit | 30 min | 60 min | 180 min |
| Zonenradius | 400 m | 400 m | 800 m |
| Antwortzeit | 5 min | 5 min | 5 min |
| Antwortzeit Foto | 10 min | 10 min | 20 min |
| Umzugsdauer (nicht belegt, bitte mit eurer Karte abgleichen) | 10 min | 20 min | 60 min |

Einstellungen lassen sich nur zwischen den Runden ändern.

- **Pause:** Jede Person kann sie starten und beenden. Sie hält alles an, auch Antwortzeit und Fluch-Timer.
- **Haltestelle:** Das versteckte Team wählt sie während der Versteckzeit und kann bis zu deren Ende wechseln. Fehlt sie dann noch, beginnt die Suchzeit, aber die gezählte Zeit bleibt bei null.
- **Frage stellen:** Das Handy ortet neu, zeigt Genauigkeit und Vorschau, dann wird gesendet. Eine zweite Frage lehnt der Server ab, solange eine offen ist.
- **Thermometer:** Eine Person speichert den Startpunkt, dieselbe Person fragt am Ziel. Dazwischen sind andere Fragen erlaubt. Die App verlangt mindestens die gewählte Distanz in Luftlinie. Das versteckte Team sieht den Startpunkt.
- **Antworten:** Jede Person im versteckten Team kann antworten, es zählt der Standort ihres Handys. Liegt die Grenze näher als die GPS-Genauigkeit, warnt die App.
- **Antwort überfällig:** Die gezählte Zeit steht ab Ablauf still, bis die Antwort da ist. Keine Karten.
- **Dieselbe Frage noch einmal:** Beim zweiten Mal doppelt so viele Karten, beim dritten Mal dreifach. Umstellbar auf „gleicher Preis“ oder „verboten“. „Dieselbe“ heißt gleiche Art mit gleichem Ortstyp oder gleicher Distanz.
- **Ablehnen:** Keine Antwort, keine Karten, die Frage zählt als gestellt.
- **Austauschen:** Der Server lost eine noch nicht gestellte Frage derselben Art. Die ursprüngliche zählt nicht als gestellt. Beim Thermometer müssen die Suchenden die neue Distanz erst fahren. Bei Foto und freier Frage lost ihr mit euren Karten.
- **Umziehen:** Die Suchenden bleiben stehen, die gezählte Zeit steht still. Die alte Haltestelle wird aufgedeckt und scheidet aus. Frühere Antworten bleiben im Verlauf sichtbar, zählen aber nicht mehr. In der Endphase nicht möglich.
- **Endphase:** Der Knopf ist in der Suchzeit immer da. Der Hinweis erscheint, wenn alle Suchenden mit aktuellem Standort seit 90 Sekunden in der Zone und langsamer als 9 km/h sind. Vorher zeigt die App zum Beispiel „2 von 3 in deiner Zone“. Ein Fehlgriff lässt sich zurücknehmen.
- **Flüche:** Freitext, auf Wunsch mit Foto und Timer. Suchende haken sie ab.
- **Korrektur:** Beide Seiten können eine Antwort korrigieren. Alle sehen, wer was geändert hat.
- **Rundenende:** Haltestelle wird aufgelöst, das versteckte Team trägt die Zeitboni in Minuten ein.

## 7. Fragen und Ortstypen

In der Oberfläche bekommen die Fragearten eigene Namen und Texte, keine aus dem Spiel.

| Art | Ziehen/behalten | Startwerte |
|---|---|---|
| Matching | 3/1 | alle passenden Ortstypen, Verwaltungsebenen, Linien |
| Measuring | 3/1 | alle passenden Ortstypen, Grenzen, Gewässer |
| Radar | 2/1 | 0,5 / 1 / 2 / 5 / 10 / 15 / 40 / 80 / 160 km und frei wählbar |
| Thermometer | 2/1 | 1 / 5 / 15 / 75 km |
| Tentakel | 4/2 | 2 / 25 km, bei Größe S aus |
| Foto | 1/1 | Freitext |
| Freie Frage | wählbar | Freitext |

Die Distanzen sind meine Schätzung für die Kilometer-Ausgabe. Ich konnte sie nicht belegen, also bitte mit euren Karten abgleichen.

Startbelegung der Ortstypen in `config/orte.yaml`, in Etappe 1 an echten Daten zu prüfen:

| Ortstyp | OSM-Tags | Bezug |
|---|---|---|
| Verkehrsflughafen | `aeroway=aerodrome` mit `iata` | Punkt |
| Bahnhof | `railway=station` | Punkt |
| Park | `leisure=park` mit Namen | Punkt |
| Museum | `tourism=museum` | Punkt |
| Kino | `amenity=cinema` | Punkt |
| Krankenhaus | `amenity=hospital` | Punkt |
| Bibliothek | `amenity=library` | Punkt |
| Zoo, Aquarium, Freizeitpark | `tourism=zoo`, `aquarium`, `theme_park` | Punkt |
| Golfplatz | `leisure=golf_course` | Punkt |
| Konsulat | `office=diplomatic` | Punkt |
| Berggipfel | `natural=peak` mit Namen | Punkt |
| Gewässer | `natural=water` mit Namen, `waterway=river` | Verlauf |
| Küste | `natural=coastline` | Verlauf |
| Schnellfahrstrecke | `railway=rail` mit `highspeed=yes` | Verlauf |
| Staatsgrenze | `admin_level=2` | Verlauf |
| Verwaltungsebenen 1 bis 4 | in Deutschland `admin_level` 4, 6, 8 und 9 oder 10, je Land einstellbar | Polygon |

## 8. Import aus OpenStreetMap

Ein Import läuft einmal pro Spielgebiet, auf dem Server oder per Skript auf deinem Rechner. Beide Wege nutzen denselben Code und erzeugen dieselbe Datei.

1. **Gebiet:** Ort suchen und dessen Grenze übernehmen oder eine Fläche zeichnen.
2. **Linien und Haltestellen** für die gewählten Verkehrsmittel laden. Die Zuordnung steht in `config/verkehrsmittel.yaml`.
3. **Zusammenfassen:** zuerst alles aus derselben `stop_area`, dann gleiche Namen im Umkreis von 250 m (einstellbar).
4. **Orte mit Puffer** laden, häufige Typen mit 10 km, seltene wie Flughäfen mit 100 km.
5. **Puffer prüfen:** Der Import bestimmt je Ortstyp den größten Abstand $d_{\max}$ von einem Punkt des Gebiets zum nächsten geladenen Ort. Ist $d_{\max}$ größer als der Puffer, könnte außerhalb ein näherer Ort fehlen. Dann lädt er mit größerem Puffer nach.
6. **Prüfen:** Der Host sieht Linien, Haltestellen und Orte als Liste und auf der Karte und entfernt falsche Einträge. Ab Spielstart sind die Daten eingefroren.

**Karlsruhe:** Die Stadtbahnlinien S5 und S11 sind in OSM als `route=light_rail` erfasst, nicht als Tram. Linien mit „S“ und Nummer zählen deshalb als S-Bahn. Wollt ihr sie bei „Bus und Tram“ dabeihaben, wählt ihr S-Bahn mit aus und schaltet einzelne Linien ab.

**Baden-Württemberg:** Große Gebiete werden in Kacheln nacheinander abgefragt. Grenzen und Flüsse werden vereinfacht, damit die Daten fürs Handy klein bleiben.

**Skript:** Eine einzelne Datei, die nur Node ab Version 22 braucht. Die App erzeugt dazu eine Auftragsdatei mit Gebiet, Verkehrsmitteln und Ortstypen, so passt das Ergebnis auch zu selbst gezeichneten Flächen.

> **Nutzungsregeln der öffentlichen Dienste**
>
> **Nominatim:** Bitte lies die [Nutzungsregeln](https://operations.osmfoundation.org/policies/nominatim/), sie gelten für deinen Server. Höchstens eine Anfrage pro Sekunde für die ganze App, eigener User-Agent, sichtbare Quellenangabe, Ergebnisse zwischenspeichern, kein Autocomplete, keine Massenabfragen. Der Dienst muss sich ohne Update austauschen lassen.
>
> **Overpass:** Eigener User-Agent, Anfragen nacheinander, nach einer Ablehnung wegen Überlast mindestens 30 Sekunden warten. Teile von Azure und AWS waren dort schon gesperrt. Dafür gibt es das Skript.
>
> **OpenFreeMap:** Kein Schlüssel und kein Limit, aber auch keine Garantie. Fällt der Dienst aus, zeigt die App Haltestellen und Zonen auf leerem Hintergrund.

Endpunkte und User-Agent sind Umgebungsvariablen. Eine Kontaktadresse im User-Agent trägst du selbst ein.

## 9. Technik

| Teil | Wahl (Versionen vom 23.12.2026) |
|---|---|
| Sprache | TypeScript 7 |
| Oberfläche | React 19, Vite 8, MapLibre GL 6, Terra Draw 1 zum Zeichnen, `vite-plugin-pwa` 2 |
| Geometrie | eigene Kugelformeln, `d3-geo-voronoi` 2, Turf 7 |
| Server | Node 24 LTS, Fastify 5, `ws` 8, `better-sqlite3` 13 |
| Fotos und Push | `sharp` 0.35, `web-push` 4 |
| Eingaben prüfen | `zod` 4 |
| Tests | Vitest 5, `fast-check`, Playwright 1.63 |

```
config/            Ortstypen, Fragen, Verkehrsmittel, Startwerte (YAML mit Kommentaren)
packages/spiel/    Geometrie, Fragen, Spielregeln, Nachrichtentypen
packages/import/   OSM-Import für Server und Skript
apps/server/       HTTP, WebSocket, SQLite, Timer, Push
apps/web/          Oberfläche
tests/e2e/         ganze Runde mit zwei Browsern
docs/              Anleitungen
```

Bezeichner im Code auf Englisch, Oberfläche und Anleitungen auf Deutsch.

**Spielstand:** Jede Aktion wird als Ereignis in SQLite gespeichert, der Stand ergibt sich durch Abspielen. Das macht Neustart, Korrektur und den Geheimhaltungstest einfach.

**Timer:** Gespeichert werden nur Zeitpunkte. Fristen, die während eines Server-Ausfalls ablaufen, trägt der Server danach zum richtigen Zeitpunkt nach.

**Funkloch:** Das Handy merkt sich Aktionen mit eindeutiger Kennung und sendet sie später, der Server ignoriert Doppelte. Nach dem Verbinden kommt der komplette aktuelle Stand.

**Standort:** Ortung alle 10 Sekunden bei offener App. Vor Frage und Antwort wird bis zu 15 Sekunden neu geortet, ohne alten Zwischenwert. Bei jeder Person steht das Alter der Position. Von Hand geht es per Tipp auf die Karte oder „Ich bin an Haltestelle …“, das hilft im Tunnel.

**iPhone:**
- Push geht ab iOS 16.4 und nur, wenn die App auf dem Home-Bildschirm liegt. Die Erlaubnis muss durch Antippen angefragt werden.
- Display wach halten geht in der installierten App ab iOS 18.4. Darunter erklärt die App, wie man die automatische Sperre abschaltet.
- Die installierte App teilt ihren Speicher nicht mit Safari. Die Beitrittsseite führt iPhones deshalb zuerst zum Home-Bildschirm. Ein persönlicher Schlüssel in der Startadresse sorgt dafür, dass die installierte App die Person erkennt. Zusätzlich gibt es einen 6-stelligen Spielcode.

**Löschen:** 24 Stunden nach Spielende werden Standorte, Fragen, Haltestellen, Fotos, Flüche und Push-Adressen gelöscht. Es bleiben Teamnamen und Zeiten. Spiele ohne Aktivität enden nach 48 Stunden automatisch.

**Testmodus:** Der Host schaltet ihn beim Anlegen ein. Standort per Tipp auf die Karte, Laufwege mit einstellbarem Tempo, Zeitraffer bis 60-fach. Alle sehen ein Banner, damit niemand damit schummelt.

**Gestaltung:** Große Tasten für eine Hand, hoher Kontrast für Sonnenlicht, dunkler Modus für den Abend.

## 10. Etappen

### Etappe 1: OSM-Import, Karte, Spielgebiet
- **Umfang:** Projektgerüst, Konfigurationsdateien, Import auf Server und als Skript, Upload, Ortssuche, Fläche zeichnen, Prüfansicht für den Host, automatische Tests auf GitHub.
- **Tests:** Zusammenfassen von Haltestellen, S-Linien in Karlsruhe, Pufferprüfung, kaputte Uploads. Grundlage sind aufgezeichnete Overpass-Antworten, damit die Tests ohne Netz laufen.
- **Ausprobieren:** App starten, „Karlsruhe“ suchen, Bus und Tram wählen, importieren. Stimmen Name und Linien eurer Haltestelle? Einen falschen Ort entfernen.

### Etappe 2: Lobby, Teams, Echtzeit, Timer
- **Umfang:** Beitritt per Link, QR-Code und Spielcode, Teams, Rollen, Versteckzeit, Haltestellenwahl, Suchzeit, Pause, Live-Standorte, Display wach halten, Testmodus.
- **Tests:** Timer mit künstlicher Uhr samt Pause, Server-Neustart mitten in der Runde, Handy im Funkloch, erste Fassung des Geheimhaltungstests.
- **Ausprobieren:** Zwei Browserfenster im Testmodus, dann mit echten Handys beitreten.

### Etappe 3: Fragen und Eingrenzung
- **Umfang:** Alle Fragearten, Vorschau, Antwortvorschlag, Verlauf, Korrektur, Ausschluss von Hand, Fotos, abgelaufene Antwortzeit, Wiederholung, Ablehnen und Austauschen.
- **Tests:** Jede Frageart mit beiden Antworten und mit Ortswechsel zwischen zwei Antworten. Dazu Zufallstests: Die wahre Haltestelle darf nie ausscheiden. Fotos ohne Metadaten.
- **Ausprobieren:** Im Testmodus jede Frageart einmal stellen und die Vorschau mit dem Ergebnis vergleichen.

### Etappe 4: Flüche, Endphase, Umzug, Wertung, Push
- **Umfang:** Flüche, Hinweis und Knopf für die Endphase, direkter Schnitt der Endphasen-Antworten, Umziehen, „Gefunden“, Zeitboni, Rangliste, nächste Runde, Push, automatisches Löschen.
- **Tests:** Ganze Runde mit zwei Browsern und simuliertem GPS. Geheimhaltungstest über die ganze Runde samt Endphase und Umzug. Löschen nach 24 Stunden.
- **Ausprobieren:** Kurze Runde im Testmodus mit echten Handys, dabei Push auf dem iPhone prüfen.

### Etappe 5: Server mit HTTPS
- **Umfang:** Fertiges Image, Compose-Datei mit Caddy, Anleitung vom leeren Mietserver bis zum ersten Spiel, dazu Update und Sicherung.
- **Tests:** Image bauen, starten, Neustart ohne Datenverlust.
- **Ausprobieren:** Checkliste für echte Handys draußen: GPS, wach bleiben, Push, Funkloch.

### Deine Abnahmekriterien

| Fertig, wenn | Erfüllt in |
|---|---|
| Unit-Tests je Frageart, auch mit Ortswechsel zwischen zwei Antworten | Etappe 3 |
| Test mit zwei Browsern und simuliertem GPS über eine ganze Runde | Etappe 4 |
| Test belegt, dass Suchende Haltestelle und Position nie bekommen | ab Etappe 2, vollständig in Etappe 4 |

## 11. Noch nicht geprüft

| Punkt | Warum offen | Klärung |
|---|---|---|
| OSM-Daten für Karlsruhe und Baden-Württemberg | Overpass war hier gesperrt. Nur S5 und S11 sind über die OSM-Seiten belegt | nächste Session, sobald der Zugriff da ist |
| Dauer und Größe eines Imports für ganz Baden-Württemberg | noch nie abgefragt | nächste Session |
| Hintergrundkarte in der App | OpenFreeMap war hier gesperrt, getestet ist nur ein leerer Stil | nächste Session |
| Formeln für Tentakel, Verwaltungsgrenzen, Endphase | noch nicht nachgerechnet | Etappe 3 und 4 |
| Regeldetails zu Wiederholung, Sonderkarten und abgelaufener Zeit | nur Fan-Seiten gefunden, nicht das offizielle Heft | ihr, mit eurem Regelheft |
| Distanzen und Umzugsdauer | keine Quelle gefunden | ihr, mit euren Karten |
| iPhone: Beitritt über den Home-Bildschirm, Push, Display wach halten | geht nur auf einem echten Gerät. Ob ein QR-Code die installierte App oder Safari öffnet, ist nicht belegt | ihr, am Ende von Etappe 2 und 4 |

## 12. Quellen

Regeln (Fan-Seiten): [Fragen stellen](https://jet-lag.pages.dev/docs/quick_start_guide/asking_questions), [Sonderkarten](https://jet-lag.pages.dev/docs/hiding/the_hider_deck/powerups), [Regelübersicht](https://jetlag.denull.ru/en/rules/), [Thermometer](https://jet-lag.pages.dev/docs/seeking/thermometer_questions), [Fan-Wiki](https://jetlag.fandom.com/wiki/Hide_%2B_Seek)

Kartendienste: [Nominatim-Nutzungsregeln](https://operations.osmfoundation.org/policies/nominatim/), [Overpass API im OSM-Wiki](https://wiki.openstreetmap.org/wiki/Overpass_API), [Sperre von Azure und AWS](https://community.openstreetmap.org/t/overpass-api-will-block-azure-and-aws-for-some-time/136817), [OpenFreeMap](https://openfreemap.org), [OpenFreeMap-Bedingungen](https://openfreemap.org/tos/)

Karlsruhe in OSM: [S5](https://www.openstreetmap.org/relation/181190), [S11](https://www.openstreetmap.org/relation/173172)

iPhone: [Web Push für Home-Bildschirm-Apps](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/), [Display wach halten, Fehlerbericht](https://bugs.webkit.org/show_bug.cgi?id=254545), [getrennter Speicher](https://bugs.webkit.org/show_bug.cgi?id=181849)

Die Seiten selbst waren hier gesperrt. Die Angaben stammen aus Suchergebnissen und sollten bei Bedarf im Original nachgelesen werden.

## Anhang: Auftrag im Wortlaut

Die Platzhalter in eckigen Klammern sind durch Abschnitt 3 beantwortet.

```markdown
# Ziel
Baue eine Web-App fürs Handy, mit der wir das gekaufte Kartenspiel „Jet Lag: Hide and Seek“ draußen in [STADT/REGION] spielen. Wir sind [ANZAHL] Personen und nutzen [U-BAHN, S-BAHN, TRAM, BUS].
Es ist eine Begleit-App: Sie übernimmt Karte, Fragen, Timer und Wertung. Gezogen wird mit unseren echten Karten.
- Eigener Name, eigenes Design. Übernimm keine Logos, Kartentexte oder Bilder aus dem Spiel und formuliere Fragen in eigenen Worten.
- Oberfläche auf Deutsch, Beitritt per Link oder QR-Code, keine Benutzerkonten.

# Spielablauf
1. Der Host legt Spielgebiet (Ort suchen oder Fläche zeichnen), Spielgröße und Verkehrsmittel fest.
2. Versteckzeit: Eine Person fährt mit Öffis los und wählt eine Haltestelle. Ihre Zone ist ein Kreis darum, in dem sie sich frei bewegen darf.
3. Suchzeit: Die anderen stellen Fragen, immer nur eine gleichzeitig. Die versteckte Person antwortet ehrlich und zieht dafür Karten.
4. Endphase: Sobald die Suchenden in der Zone sind und kein Verkehrsmittel mehr nutzen, bleibt die versteckte Person an einem öffentlich zugänglichen Ort stehen. Nur sie bekommt den Hinweis und startet die Endphase per Knopf.
5. „Gefunden“ stoppt die Zeit. Zeitboni aus den Handkarten trägt sie in Minuten ein. Dann versteckt sich die nächste Person. Die längste Zeit gewinnt.
Eine Pause ist jederzeit möglich und hält alle Timer an.

# Startwerte (alles in den Einstellungen änderbar, auch Fragearten und Distanzen)
- Versteckzeit S/M/L: 30/60/180 Minuten
- Zonenradius S/M/L: 400/400/800 Meter
- Antwortzeit: 5 Minuten, bei Fotos 10/10/20 Minuten

# Fragen
Jede Antwort ergibt eine erlaubte Fläche, die Gegenantwort den Rest des Spielgebiets. In Klammern: Karten ziehen/behalten.
- Matching (3/1): Ist der nächste Ort vom Typ X bei dir derselbe wie bei mir? Voronoi-Zelle; bei Verwaltungsgrenzen das Polygon, bei Linien deren Haltestellen.
- Measuring (3/1): Bist du näher an X als ich? Puffer um alle X mit meinem Abstand als Radius.
- Radar (2/1): Bist du höchstens N km von mir entfernt? Kreis.
- Thermometer (2/1): Ich bin von A nach B gefahren, wärmer oder kälter? Halbebene an der Mittelsenkrechten.
- Tentakel (4/2): Welchem X im Umkreis von N km um mich bist du am nächsten? Voronoi-Zelle im Kreis, sonst alles außerhalb.
- Foto (1/1): Aufgabe als Freitext, Antwort als Foto. Haltestellen schließen wir danach von Hand aus.
Es zählt die Position der fragenden Person im Moment der Frage.

Eingrenzung, bitte genau so: Weil sich die versteckte Person in der Zone bewegt, dürfen die Flächen mehrerer Antworten nicht miteinander geschnitten werden. Eine Haltestelle bleibt möglich, solange ihre Zone jede erlaubte Fläche einzeln berührt. Nur Antworten aus der Endphase darfst du direkt miteinander schneiden.

# Ansichten
- Suchende: Karte mit allen Suchenden, ausgeschlossene Haltestellen ausgegraut, Zahl der übrigen, Fragenverlauf, Korrektur falscher Antworten. Eine abschaltbare Vorschau zeigt vor jeder Frage, wie viele Haltestellen je Antwort übrig blieben.
- Versteckte Person: eigene Zone, Live-Standort der Suchenden (abschaltbar), offene Frage mit Countdown. Die App schlägt die Antwort vor, die Person bestätigt oder ändert sie und sieht dann z. B. „Zieh 3, behalte 1“. Flüche schickt sie als Freitext, wahlweise mit Foto und Timer.

# Daten aus OpenStreetMap
- Hintergrundkarte: MapLibre GL mit https://tiles.openfreemap.org/styles/liberty (OSM-Daten, kein API-Key). Quellenangabe sichtbar lassen.
- Haltestellen, Linien, Verwaltungsgrenzen und Orte wie Parks, Museen oder Krankenhäuser über die Overpass API. Ortssuche über Nominatim, ohne Autocomplete.
- Pro Spielgebiet einmal laden und auf dem Server speichern, nie pro Frage oder Handy abfragen. Eigener User-Agent, Endpunkt einstellbar.
- Baue den Import auch als Skript für meinen Rechner, dessen Ergebnis ich als Datei hochlade. Öffentliche Overpass-Server sperren teils Cloud-Anbieter.
- Fasse Bahnsteige und Richtungshalte zu einer Haltestelle zusammen (stop_area oder gleicher Name in der Nähe).
- Lade Orte mit Puffer um das Spielgebiet, sonst sind „nächster Ort“-Fragen am Rand falsch.
- Ortstypen und OSM-Tags in eine Konfigurationsdatei, damit ich sie an unsere Karten anpassen kann. Der Host kann falsche Einträge vor dem Start entfernen.

# Technik
- TypeScript, React mit Vite, Turf.js, Node-Server mit WebSockets und SQLite, ein Docker-Container.
- Haltestelle und Position der versteckten Person gehen bis zum Rundenende nie an die Geräte der Suchenden, auch nicht unsichtbar in den Daten.
- Timer laufen auf dem Server. Nach Funkloch oder Neustart kommt jeder ohne Verlust zurück ins Spiel.
- PWA: GPS läuft im Browser nur bei offener App. Also Display wach halten, Alter der letzten Position anzeigen, vor jeder Frage und Antwort neu orten, Standort notfalls von Hand setzen.
- Push bei Frage, Antwort und Fluch. Auf dem iPhone klappt das nur nach „Zum Home-Bildschirm“, erkläre das beim Beitritt.
- Testmodus mit simuliertem GPS. Standortdaten 24 Stunden nach Spielende löschen.

# Arbeitsweise
Stell mir zuerst deine offenen Fragen, schreib dann PLAN.md und warte auf mein OK. Baue danach in Etappen, jede lauffähig, getestet und mit kurzer Anleitung zum Ausprobieren:
1. OSM-Import, Karte, Spielgebiet
2. Lobby, Rollen, Echtzeit, Timer
3. Fragen und Eingrenzung
4. Flüche, Endphase, Wertung, Push
5. Anleitung für einen kleinen Server mit HTTPS (ohne HTTPS kein GPS)

# Fertig, wenn
- jede Frageart Unit-Tests hat, auch für den Fall, dass sich die versteckte Person zwischen zwei Antworten bewegt,
- ein Test mit zwei Browsern und simuliertem GPS eine ganze Runde durchspielt,
- ein Test belegt, dass Suchende Haltestelle und Position nie vom Server bekommen.
```
