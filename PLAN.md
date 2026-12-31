# Plan: Begleit-App für „Hide and Seek“

**Stand 25.12.2026:** Den Plan hast du am 23.12.2026 ohne Änderungen freigegeben. Alle fünf Etappen sind gebaut, dazu vier Wünsche von dir (Abschnitt 9). Zu jeder Etappe gibt es eine Anleitung: [Etappe 1](docs/etappe-1.md), [Etappe 2](docs/etappe-2.md), [Etappe 3](docs/etappe-3.md), [Etappe 4](docs/etappe-4.md), [Etappe 5](docs/etappe-5.md). Als Nächstes seid ihr dran: draußen mit echten Handys spielen.

Die Datei enthält auch alles, was eine neue Session zum Weitermachen braucht. Wo sich der Auftrag im Anhang und deine Entscheidungen aus Abschnitt 2 widersprechen, gelten die Entscheidungen.

| Abschnitt | Inhalt |
|---|---|
| 1 | Das hast du bestätigt |
| 2 | Deine Entscheidungen aus den Rückfragen |
| 3 bis 8 | Der Plan: Eingrenzung, Geheimhaltung, Ablauf, Fragen, Import, Technik |
| 9 | Etappen mit Stand, Tests und Anleitung zum Ausprobieren |
| 10 | Was noch offen ist |
| 11 | Session wechseln |
| 12 und Anhang | Quellen, Auftrag im Wortlaut |

## 1. Das hast du bestätigt

### Orte außerhalb des Spielgebiets zählen

So steht es in deinem Auftrag, denn du lässt Orte mit Puffer laden. Laut den Regelseiten gilt im Original das Gegenteil: Was außerhalb der Karte liegt, gibt es für das Spiel nicht. In Karlsruhe macht das viel aus. Für 10 bis 20 % der Stadtfläche liegt der nächste Park, das nächste Museum, Kino oder Krankenhaus außerhalb, beim Golfplatz sogar für 65 %.

Deshalb gibt es in der Prüfansicht unter „Orte“ einen Schalter für das ganze Umland. Ist er aus, zählen auch von Flüssen und Grenzen nur die Stücke im Gebiet.

### Diese Punkte gehen über deinen Auftrag hinaus oder legen ihn aus

1. **Arbeitstitel „Abgetaucht“.** Der Name steht im Code an einer einzigen Stelle. Alternativen: „Zonenfuchs“, „Haltestelle Unbekannt“.
2. **Der Standort des versteckten Teams verlässt dessen Handys nie.** Den Antwortvorschlag berechnet das Handy selbst. Der Server kennt nur die gewählte Haltestelle.
3. **Ein „Nein“ endet nicht am Rand des Spielgebiets.** Du hattest geschrieben, die Gegenantwort sei der Rest des Spielgebiets. Eine Zone darf aber über den Rand hinausragen, und ihr dürft euch dort bewegen. Würde ich am Rand abschneiden, fiele eine mögliche Haltestelle zu Unrecht weg.
4. **Linien-Fragen gelten für die Haltestelle, nicht für den Standort.** Gefragt wird, ob die Linie an der gewählten Haltestelle hält.
5. **Orte wie Parks zählen mit ihrem Mittelpunkt,** Grenzen, Flüsse und Küsten mit ihrem Verlauf. Pro Ortstyp einstellbar.
6. **„Freie Frage“ als siebte Art.** Für Karten, die sich nicht aus OSM berechnen lassen, zum Beispiel zur Höhe über dem Meer. Die Antwort ist Text, ausgeschlossen wird von Hand.
7. **Ein Passwort zum Anlegen von Spielen.** Mitspielen geht weiter ohne Konto. Ohne Passwort könnte jeder, der die Adresse findet, auf deinem Server Importe starten.
8. **Caddy als zweiter Container.** Die App ist ein einziger Container. Caddy läuft davor und kümmert sich nur um HTTPS.
9. **„Gefunden“ bestätigt die Gegenseite.** Drücken dürfen beide Seiten, die Zeit stoppt sofort. Lehnt die Gegenseite ab, läuft die Zeit rückwirkend weiter.
10. **OSM-Auszug als zweite Quelle für den Import.** Overpass ist nicht verlässlich: Von hier aus trennt `overpass-api.de` die Verbindung, `overpass.private.coffee` war bei jedem Versuch überlastet. Import und Skript sollen deshalb auch eine heruntergeladene Auszugsdatei lesen, zum Beispiel von Geofabrik oder BBBike. Für ganz Baden-Württemberg ist das der bessere Weg.
11. **Stadtbahnen zählen als Tram und als S-Bahn.** So sind S1, S2 und S5 in Karlsruhe bei „Bus und Tram“ dabei und in ganz Baden-Württemberg bei „S-Bahn“. Einzelne Linien kannst du abschalten.
12. **Ein Pull Request pro Etappe.** Danach halte ich an, damit du ausprobieren kannst.

## 2. Deine Entscheidungen aus den Rückfragen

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

## 3. Eingrenzung

### 3.1 Die Regel

Sei $h$ eine Haltestelle, $r$ der Zonenradius, $d$ die Entfernung auf der Erdkugel und $Z_h = \lbrace p : d(p,h) \le r \rbrace$ die Zone. $A_1, \dots, A_n$ sind die erlaubten Flächen der Antworten vor der Endphase, $E_1, \dots, E_m$ die aus der Endphase. Dann gilt:

$$h \text{ bleibt möglich} \iff Z_h \cap A_i \neq \emptyset \text{ für jedes } i \quad \text{und} \quad Z_h \cap E_1 \cap \dots \cap E_m \neq \emptyset$$

Die Flächen $A_i$ werden nie miteinander geschnitten, auch nicht für die Anzeige. Auf der Karte sind ausgeschlossene Haltestellen grau. Sind höchstens 40 übrig, erscheinen auch deren Zonen. Zu einer Frage zeigt sie nur deren eigene Fläche. Auf Knopfdruck zeigt sie alle Ausschlüsse zusammen: jede Stelle $p$, für deren Zone $Z_p$ eine der beiden Bedingungen verletzt ist. Vor der Endphase wird also auch dabei keine Fläche mit einer anderen geschnitten. Ohne Endphasen-Antworten entfällt die zweite Bedingung.

### 3.2 Die Formeln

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
- **Eigene Wahl:** Nehmen die Fragenden bei $s$ statt des nächsten Ortes einen anderen als $x_0$, zählen bei dieser Frage nur die Orte mit $d(s,x_i) \ge d(s,x_0)$. Das gilt für beide Seiten, sonst passten Frage und Antwort nicht zusammen. Bei Verwaltungsgrenzen zählt das gewählte Gebiet.
- $V_k$ ist die Voronoi-Zelle von $x_k$, $K(s,N)$ der Kreis um $s$ mit Radius $N$. Beim Tentakel zählen für die Zellen nur die Orte innerhalb des Kreises.
- **So rechnet die App:** Zu jeder Fläche $A$ gehört der Randabstand $m_A(p)$ in Metern, innen positiv und außen negativ. Pro Meter Weg ändert er sich um höchstens einen Meter. Bei $m_A(h) \ge 0$ berührt die Zone die Fläche, bei $m_A(h) \lt -r$ nicht. Dazwischen ist der Randabstand nicht bei jeder Fläche der genaue Weg, zum Beispiel an den Ecken einer Zelle. Dort viertelt die App die Zone so lange, bis sie einen Punkt der Fläche findet oder kein Viertel mehr infrage kommt. Im Zweifel bleibt die Haltestelle möglich, der Spielraum ist 1 m.
- **Endphase:** Dasselbe Verfahren mit $\min(m_{E_1}, \dots, m_{E_m})$. Ist die Schnittmenge leer, meldet die App einen Widerspruch, statt alles auszuschließen.

### 3.3 Was geprüft ist

**Vor dem Bau** hat ein Wegwerfskript die Formeln für Radar, Thermometer, Matching und Measuring mit dichtem Abtasten der Zone verglichen, in 14.400 zufälligen Fällen. Keine Haltestelle wurde zu Unrecht ausgeschlossen. Dabei fielen zwei Abkürzungen durch:

- **`turf.voronoi` ist unbrauchbar.** Es rechnet in Grad statt auf der Kugel. In einer Stichprobe mit je 12 zufälligen Orten landeten rund 15 % der Punkte in der falschen Zelle, in Karlsruhe war der angeblich nächste Ort bis zu 2,9 km weiter weg als der wirklich nächste.
- **Eine flache Projektion reicht nicht.** Über ganz Baden-Württemberg liegen Entfernungen bis zu 1,9 km daneben.

**Seit Etappe 3** laufen bei jedem Test zufällige Partien im Maßstab Karlsruhe (400 m) und Baden-Württemberg (800 m), mit allen Fragen, die aus Flächen folgen, auch Tentakel und Verwaltungsgrenzen:

- Die richtige Haltestelle scheidet nie aus, auch wenn das versteckte Team bei jeder von zwölf Antworten woanders in seiner Zone steht.
- Eine Haltestelle bleibt genau dann möglich, wenn ihre Zone die Fläche berührt. Zum Vergleich beantwortet ein zweites, einfaches Verfahren die Frage an 401 Punkten der Zone. Seltene Lagen wie die spitze Ecke einer Zelle sind eigens nachgestellt.
- Der Antwortvorschlag stimmt an jedem Punkt, und die Vorschau sagt genau voraus, was nach der Antwort übrig bleibt.
- Zeigt die Karte alle Ausschlüsse zusammen, ist genau das frei, was noch möglich ist. Nur dicht am gezeichneten Rand darf sie danebenliegen.

**Seit Etappe 4** gilt das auch für die Endphase, mit denselben zufälligen Partien:

- Bleibt das versteckte Team stehen, scheidet seine Haltestelle nie aus.
- Die Antworten passen genau dann zusammen, wenn es in der Zone einen Punkt gibt, an dem alle stimmen. Auch das prüft das zweite Verfahren nach.
- Bei einem Widerspruch stimmt, welche Antwort man ändern könnte und wie viele Haltestellen dann möglich wären.

Dazu kommen alle Fragen nach Orten und Grenzen mit deiner Gebietsdatei für Karlsruhe, an jeder der 281 Haltestellen.

### 3.4 Folgen für den Code

- Jede Antwort ist durch ihren Randabstand vollständig beschrieben. Daraus folgen Antwortvorschlag, Eingrenzung und gezeichnete Fläche, sie können sich also nicht widersprechen.
- **Turf.js ist nicht dabei,** obwohl es in deinem Auftrag steht, ebenso wenig `d3-geo-voronoi` aus dem ersten Plan. Allein den Puffer um alle Karlsruher Gewässer zu berechnen dauerte mit Turf 8 bis 14 Sekunden, für Baden-Württemberg habe ich nach 100 Sekunden abgebrochen. Die eigene Rechnung braucht auf demselben Rechner für die ganze Vorschau dieser Frage höchstens 0,05 und 0,12 Sekunden.
- Die Eingrenzung wird immer neu aus der ganzen Antwortliste berechnet. Korrekturen brauchen deshalb keine Sonderbehandlung.
- Vorschau und Eingrenzung laufen auf dem Handy in einem Web Worker, damit die Karte flüssig bleibt.
- Bleibt keine Haltestelle übrig oder widersprechen sich die Antworten aus der Endphase, nennt die App die Antworten, deren Korrektur das beheben würde.

## 4. Geheimhaltung

- **Eigene Sicht je Rolle:** Der Server baut die Daten für Suchende aus einer festen Liste erlaubter Felder. Haltestelle und Position kommen in diesem Datentyp gar nicht vor, können also nicht versehentlich mitgehen.
- **Hinweis auf die Endphase:** Der Server berechnet ihn aus Haltestelle und Standorten der Suchenden und schickt ihn nur an das versteckte Team.
- **Fotos:** Handyfotos enthalten oft GPS-Koordinaten. Der Server speichert jedes Foto neu ohne Metadaten. Ein Test schickt ein Foto mit Koordinaten und prüft, dass davon nichts übrig bleibt.
- **Push:** Die Texte nennen nur das Ereignis, zum Beispiel „Neue Antwort“, nie den Inhalt.
- **Host:** Er spielt normal mit und sieht nur, was seine Rolle sehen darf.
- **Beitritt mitten in der Runde:** Wer ins versteckte Team will, muss von diesem Team bestätigt werden.
- **Einzige Ausnahme:** Beim Umziehen wird die alte Haltestelle aufgedeckt, weil die Karte das verlangt. Die neue bleibt geheim.

**Der Beweis im Test:** Zwei Partien laufen mit denselben Aktionen und Antworten, aber verschiedenen Haltestellen, bei fester Uhr und festen Kennungen. Alles, was Suchende per WebSocket, HTTP und Push erhalten, muss Byte für Byte gleich sein. So fallen auch indirekte Hinweise auf, die eine Suche nach dem Haltestellennamen übersehen würde.

Nicht geschützt ist, wer Zugriff auf den Server selbst hat: In der Datenbank steht die Haltestelle.

## 5. Spielablauf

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
| Umzugsdauer (meine Schätzung, steht auf eurer Karte) | 10 min | 20 min | 60 min |

Einstellungen lassen sich nur zwischen den Runden ändern.

- **Pause:** Jede Person kann sie starten und beenden. Sie hält alles an, auch Antwortzeit und Fluch-Timer.
- **Haltestelle:** Das versteckte Team wählt sie während der Versteckzeit und kann bis zu deren Ende wechseln. Fehlt sie dann noch, schlägt die App die nächstgelegene vor. Die gezählte Zeit bleibt bei null, bis eine gewählt ist.
- **Frage stellen:** Das Handy ortet neu, zeigt Genauigkeit und Vorschau, dann wird gesendet. Eine zweite Frage lehnt der Server ab, solange eine offen ist. Das versteckte Team sieht immer, von wo gefragt wurde, auch wenn die Suchenden sonst unsichtbar sind.
- **Vorauswahl ändern:** Den Ort oder das Gebiet, womit eine Frage vergleicht, können die Suchenden vor dem Abschicken selbst wählen. Beide Seiten sehen, was gewählt ist und was deshalb nicht zählt. Das versteckte Team ändert in so einem Fall nur seine Antwort. Welcher Ort bei ihm der nächste ist, würde verraten, wo es steht.
- **Orte einblenden:** Jede Person kann sich alles auf der Karte zeigen lassen, wonach man in diesem Spiel fragen kann. Das bleibt auf ihrem Handy.
- **Thermometer:** Eine Person speichert den Startpunkt, dieselbe Person fragt am Ziel. Dazwischen sind andere Fragen erlaubt. Die App verlangt mindestens die gewählte Distanz in Luftlinie. Das versteckte Team sieht den Startpunkt, bei unsichtbaren Suchenden erst mit der Frage.
- **Antworten:** Jede Person im versteckten Team kann antworten, es zählt der Standort ihres Handys. Liegt die Grenze näher als die GPS-Genauigkeit, warnt die App.
- **Antwort überfällig:** Die gezählte Zeit steht ab Ablauf still, bis die Antwort da ist. Keine Karten.
- **Dieselbe Frage noch einmal:** Beim zweiten Mal zieht das versteckte Team zweimal hintereinander, beim dritten Mal dreimal, zum Beispiel zweimal „Zieh 3, behalte 1“. Umstellbar auf „gleicher Preis“ oder „verboten“. „Dieselbe“ heißt gleiche Art mit gleichem Ortstyp oder gleicher Distanz.
- **Linien-Frage:** Nur während der Fahrt. Die Suchenden wählen Linie und Variante, es zählen nur Haltestellen, an denen diese Fahrt hält. Das ist bei Eilzügen wichtig.
- **Kein passender Ort:** Gibt es keinen Ort des gefragten Typs, zählt die Frage als beantwortet und es werden Karten gezogen. Ausgeschlossen wird nichts. Die Vorschau warnt vorher.
- **Foto nicht möglich:** Geht ein Foto in der Endphase vom Versteck aus nicht, ist „geht nicht“ eine gültige Antwort. Karten werden trotzdem gezogen.
- **Ablehnen:** Keine Antwort, keine Karten, die Frage zählt als gestellt.
- **Austauschen:** Der Server lost eine noch nicht gestellte Frage derselben Art. Die ursprüngliche zählt nicht als gestellt. Beim Thermometer müssen die Suchenden die neue Distanz erst fahren. Bei Foto und freier Frage lost ihr mit euren Karten.
- **Umziehen:** Die Suchenden bleiben stehen und stellen keine Fragen, die gezählte Zeit steht still. Die alte Haltestelle wird aufgedeckt und scheidet aus. Frühere Antworten bleiben im Verlauf sichtbar, zählen aber nicht mehr, auch nicht als Wiederholung. In der Endphase nicht möglich.
- **Endphase:** Der Knopf ist in der Suchzeit immer da. Der Hinweis erscheint, wenn alle Suchenden mit aktuellem Standort seit 90 Sekunden in der Zone und langsamer als 9 km/h sind. Vorher zeigt die App zum Beispiel „2 von 3 Suchenden sind in eurer Zone“ und sagt, dass sie noch auf die 90 Sekunden wartet. Ein Fehlgriff lässt sich zurücknehmen.
- **Flüche:** Freitext, auf Wunsch mit Foto und Timer. Suchende haken sie ab.
- **Gefunden:** Die Gegenseite bestätigt, siehe Abschnitt 1. Geht dort kein Handy mehr, kann der Host für sie zustimmen.
- **Korrektur:** Beide Seiten können eine Antwort korrigieren. Alle sehen, wer was geändert hat.
- **Rundenende:** Haltestelle wird aufgelöst, das versteckte Team trägt die Zeitboni in Minuten ein.

## 6. Fragen und Ortstypen

In der Oberfläche haben die Fragearten eigene Namen und Texte, keine aus dem Spiel. Die Startwerte stehen in `config/fragen.yaml`.

| Art | In der App | Ziehen/behalten | Startwerte |
|---|---|---|---|
| Matching | Gleich oder anders? | 3/1 | alle passenden Ortstypen, Verwaltungsebenen, Linien |
| Measuring | Näher dran? | 3/1 | alle passenden Ortstypen, Grenzen, Gewässer |
| Radar | Im Umkreis? | 2/1 | 0,5 / 1 / 2 / 5 / 8 / 15 / 40 / 80 / 160 km und frei wählbar |
| Thermometer | Wärmer oder kälter? | 2/1 | S: 1 und 5 km, M zusätzlich 15 km, L zusätzlich 80 km |
| Tentakel | Welcher Ort? | 4/2 | S: keine. M: 2 km für Museum, Bibliothek, Kino, Krankenhaus. L zusätzlich 25 km für Zoo, Aquarium, Freizeitpark |
| Foto | Foto | 1/1 | Freitext |
| Freie Frage | Freie Frage | wählbar | Freitext |

Die Regelseiten nennen nur Meilen. Die Kilometer sind gerundete Umrechnungen, bitte mit euren Karten abgleichen.

Als „Freie Frage“ laufen: Länge des Haltestellennamens, gleiche Straße, gleiche Landmasse, Höhe über dem Meer und U-Bahn-Linien beim Tentakel.

Startbelegung der Ortstypen in `config/orte.yaml`. Die Zahlen sind das Ergebnis des Imports für Karlsruhe am 24.12.2026:

| Ortstyp | OSM-Tags | Bezug | in der Stadt | mit Umland | geladen bis |
|---|---|---|---|---|---|
| Park | `leisure=park` mit Namen | Punkt | 58 | 111 | 10 km |
| Bibliothek | `amenity=library` | Punkt | 34 | 77 | 10 km |
| Museum | `tourism=museum` | Punkt | 26 | 58 | 10 km |
| Bahnhof | `railway=station` | Punkt | 13 | 43 | 10 km |
| Berggipfel | `natural=peak` mit Namen | Punkt | 10 | 88 | 15 km |
| Krankenhaus | `amenity=hospital` | Punkt | 9 | 22 | 15 km |
| Kino | `amenity=cinema` | Punkt | 4 | 12 | 15 km |
| Zoo | `tourism=zoo` ohne `zoo=birds` | Punkt | 3 | 43, meist kleine Vogelparks | 30 km |
| Konsulat | `office=diplomatic` ohne Honorarkonsulate | Punkt | 2, eins ohne Namen | 2 | 30 km |
| Golfplatz | `leisure=golf_course` | Punkt | 1 | 11 | 20 km |
| Aquarium | `tourism=aquarium` | Punkt | 0 | 2 | 50 km |
| Freizeitpark | `tourism=theme_park` | Punkt | 0 | 9 | 40 km |
| Verkehrsflughafen | `aeroway=aerodrome` mit `iata` | Punkt | 0 | 8 | 100 km |
| Gewässer | `natural=water` mit Namen und `waterway=river`, ohne Zierbrunnen, Klär- und Rückhaltebecken | Verlauf | 45 | 187 | 10 km |
| Schnellfahrstrecke | `railway=rail` mit `highspeed=yes` | Verlauf | 3 | 19 | 50 km |
| Staatsgrenze | `admin_level=2` | Verlauf | 0 | 4 | 50 km |
| Küste | `natural=coastline` | Verlauf | 0 | 0 | 150 km |

Verwaltungsebenen sind je Land und Stadt einstellbar, weil OSM sie uneinheitlich erfasst. In Karlsruhe verteilen sich die Stadtteile auf die Ebenen 9 und 10: Erst beide zusammen decken die Stadt zu 100 % ab, und Wettersbach enthält noch einmal Grünwettersbach und Palmbach. Der Import fasst Ebenen deshalb auf Wunsch zusammen und meldet Lücken und Überlappungen.

Voreingestellt sind sie für 46 Länder in Europa, mit deutschem und einheimischem Namen wie „Gemeinde / commune“. Welches Land gilt, entscheidet der erste gesuchte Ort. Das Zusammenfassen hilft auch hier: Wien, Prag und Zagreb sind Land und Gemeinde zugleich und stehen in OSM nur auf Ebene 4.

## 7. Import aus OpenStreetMap

Ein Import läuft einmal pro Spielgebiet, auf dem Server oder per Skript auf deinem Rechner. Beide Wege nutzen denselben Code und erzeugen dieselbe Datei.

1. **Gebiet:** Ort suchen und dessen Grenze übernehmen oder eine Fläche zeichnen. Mehrere Orte und Flächen fasst die App zu einem Gebiet zusammen, zum Beispiel Stadt und Landkreis Karlsruhe. Was sich überlappt, zählt nur einmal.
2. **Linien und Haltestellen** laden. U-Bahn, S-Bahn und Tram immer, Bus und Regionalzug nur auf Wunsch. Die Zuordnung zu Verkehrsmitteln steht in `config/verkehrsmittel.yaml`. S-Bahnen und Regionalzüge erkennt der Import an Nummern wie S1, RS 5 oder RE 45, sonst am Eintrag `service` in OSM.
3. **Zusammenfassen**, vom sichersten Merkmal zum schwächsten. Schreibweise, Wortfolge und Zusätze in Klammern spielen beim Vergleich keine Rolle, ebenso die Nummer des Steigs, ob als „laituri 12“ in Helsinki oder als „Wiatraczna 03“ in Warschau. Der Name kommt von der `stop_area`, damit nicht „Gleis 24“ im Namen landet. Halten dort Züge, gilt der Name des Bahnhofs.
   - alles aus derselben `stop_area`. Was dort mehr als 500 m abseits liegt, ist falsch eingetragen und bleibt für sich
   - gleiche Namen im Umkreis von 250 m (einstellbar)
   - Halte derselben Fahrt, die höchstens 15 m auseinanderliegen und nur verschieden geschrieben sind
   - höchstens 80 m auseinander und fast derselbe Name: mit und ohne Ort wie „Werderstraße“ und „Sinsheim Werderstraße“, mit einem vergessenen Buchstaben wie „Stadtwerke“ und „Stadwerke“ oder mit anderer Hausnummer wie „Casale 25“ und „Casale 33“ in Turin
   - ein Bahnhof und die Haltestelle „Bahnhof“ davor, ebenfalls bis 80 m
   - namenlose Halte mit der nächsten Haltestelle: bis 100 m, wenn dort dieselbe Linie hält, sonst bis 50 m

   Fehlt danach noch ein Name, sucht der Import ihn nebenan. In OSM steht er oft nur am Punkt des Bahnhofs, den auch die Karte beschriftet, und die Linie nennt nur den namenlosen Bahnsteig. Wo Züge halten, zählt der nächste Bahnhof bis 200 m, sonst jede Haltestelle bis 25 m. Weiter weg wäre es zu oft der falsche Name.
4. **Orte mit Puffer** laden, häufige Typen mit 10 km, seltene wie Flughäfen mit 100 km.
5. **Puffer prüfen:** Der Import bestimmt je Ortstyp den größten Abstand $d_{\max}$ von einem Punkt des Gebiets zum nächsten geladenen Ort. Ist $d_{\max} + 4 \text{ km}$ größer als der Puffer, könnte außerhalb ein näherer Ort fehlen. Dann lädt er mit größerem Puffer nach, höchstens mit 150 km. Dank der 4 km stimmt der nächste Ort auch für alle, die bis zu 2 km außerhalb stehen, denn Zonen ragen über den Rand.
6. **Prüfen:** Der Host sieht Linien, Haltestellen und Orte als Liste und auf der Karte und entfernt falsche Einträge. Haltestellen kann er umbenennen, zusammenlegen und aufteilen. Die App zeigt ihm die auffälligen: ohne Namen, weiter als 600 m ausgedehnt oder näher als 40 m an einer anderen. Zwischen 40 und 80 m waren es bei verschiedenen Namen fast immer wirklich zwei. Die Importdaten bleiben dabei unverändert, jede Änderung lässt sich zurücknehmen. Änderungen gelten in laufenden Spielen ab der nächsten Runde.

**An Karlsruhe geprüft**, mit einem OSM-Auszug vom 19.12.2026 und über Overpass:

- **Beide Quellen liefern dasselbe:** 347 Haltestellen, 65 Linien, 27 Stadtteile.
- **Mit dem Landkreis zusammen** sind es 974 Haltestellen und 140 Linien, über Overpass in gut drei Minuten geladen.
- **Haltestellen:** Die 347 in der Stadt entstehen aus 1.575 einzelnen Halten. 144 davon haben Tram oder Stadtbahn.
- **Dichte:** Die nächste Haltestelle liegt im Median nur 276 m entfernt, 99 % der Zonen überlappen sich. Die Suchenden grenzen also oft auf eine Gruppe von Nachbarn ein statt auf eine einzelne Haltestelle.
- **S-Linien:** OSM erfasst sie auf drei Arten: S2 als `tram`, S1, S5 und S11 als `light_rail`, S31 und S32 als `train`. Als S-Bahn zählt deshalb jede Linie mit „S“ oder „RS“ und Nummer, als Tram alles mit `tram` oder `light_rail`.
- **Gleiche Nummer, andere Linie:** Nummer und Verbund reichen nicht, denn im KVV gibt es zwei verschiedene S6. Maßgeblich ist die Relation `route_master`.
- **Fernbusse** fallen heraus, sonst wären Flixbus-Halte Haltestellen.

**An Baden-Württemberg geprüft**, das ganze Land mit dem Auszug für Deutschland, alles Übrige mit den vier Auszügen um Stuttgart, Freiburg, Mannheim und Karlsruhe, zusammen 400 MB:

- **Ganzes Land:** Auf Schienen sind es 1.748 Haltestellen und 217 Linien. Mit S-Bahn und Regionalzug spielen 1.131 Haltestellen mit, 65 mehr als in deinem eigenen Import vom 23.12.2026. Damals fehlten vor allem noch die RS-Linien in der Ortenau und um Ulm.
- **S-Bahn:** 670 Haltestellen und 68 Linien im ganzen Land. Im Median liegt die nächste Haltestelle 1.235 m entfernt, 60 % der Zonen mit 800 m überlappen sich.
- **Fehler in OSM:** In deinem Import war Zizenhausen 23,8 km ausgedehnt, weil in der `stop_area` ein Halt aus Krauchenwies steht. Der Import trennt solche Ausreißer jetzt ab. Mit allen Verkehrsmitteln sind es in den vier Auszügen 9.124 Haltestellen, die größte ist 422 m ausgedehnt. 20 haben in OSM auch nebenan keinen Namen, 32 Paare liegen auffällig dicht beieinander. Die prüft der Host.
- **Verbünde:** Die Linie „S1“ gibt es viermal. Die App zeigt und vergleicht Linien deshalb immer mit Verbund, zum Beispiel „S1 (KVV)“.
- **Aufwand:** 52 Sekunden und 380 MB Speicher. Die Gebietsdatei hat 1 MB und öffnet sich in der App in gut einer Sekunde. Die Landesgrenze hat 30.470 Punkte, fürs Handy bleiben rund 2.500.

**An Deutschland geprüft**, mit dem Geofabrik-Auszug vom 25.12.2026 und einem eigenen Overpass-Server mit denselben Daten:

- **Größe:** OSM zählt das Küstenmeer mit und kommt auf 380.056 km². Bis dahin waren höchstens 150.000 km² erlaubt, und die App behauptete dann fälschlich, es sei keine Fläche eingetragen. Jetzt sind es 400.000 km², und darüber nennt sie den wahren Grund.
- **Ergebnis:** 11.976 Haltestellen auf Schienen, davon spielen mit S-Bahn und Regionalzug 6.464 mit. Dazu kommen 78.000 Orte, 10.913 Gemeinden und 19.894 Stadtteile. Auszug und Overpass liefern dasselbe, nur an 5 Haltestellen weicht ein einzelner Bahnsteig ab.
- **Prüfliste:** Eine einzige Haltestelle bleibt für den Host, weil am Alexanderplatz zwei Bahnhöfe 16 m auseinanderliegen. Vor der Suche nach fehlenden Namen waren es 27 ohne Namen und 13 Paare.
- **Aufwand:** Mit dem Auszug von 4,9 GB sind es 10 bis 13 Minuten und bis zu 3,5 GB Speicher. Über Overpass lädt der Import in 265 Abfragen 989 MB, das dauert 10 Minuten und braucht 2 GB.
- **Im Spiel:** Die Gebietsdatei hat 24,5 MB, ohne Stadtteile 17,2 MB. Ein nachgestelltes, vierfach gebremstes Handy öffnet sie in rund 2 Sekunden und zeigt Vorschauen in Stichproben nach 0,1 bis 2 Sekunden. Seine Seite belegt mit Karte bis zu 800 MB Speicher, ohne Stadtteile rund 200 MB weniger.

**In anderen Ländern geprüft** mit Auszügen von BBBike: Probeimporte in 50 Städten aus 29 Ländern. Außerdem habe ich in 44 Ländern nachgesehen, welche Grenzen am Mittelpunkt einzelner Städte liegen, und das mit dem OSM-Wiki verglichen. Wo beides nicht passte, gilt OSM: Im Kosovo stehen die Bezirke zum Beispiel auf Ebene 5 statt 4.

- **Fehlende Ebenen:** Manche Städte haben in OSM keine Stadtteile, zum Beispiel Rotterdam, Ljubljana und Manchester. Dann bleiben nur die Gemeinden.
- **Nummern im Namen:** In Polen trägt jeder Steig eine. Seit der Import sie erkennt, hat der Kern von Warschau 839 statt 2.086 Haltestellen, und auf der Prüfliste stehen 3 statt 546 Paare.
- **Gegenüber ein anderer Name:** In Barcelona, Dublin und Manchester heißen die beiden Straßenseiten oft verschieden, dort bleiben 100 bis 300 Paare zu prüfen.
- **Züge:** Im Ausland heißen sie C-3, TER oder einfach 43. Dort entscheidet `service`: `commuter` ist S-Bahn, `regional` ist Regionalzug. Bei fast jedem fünften Zug fehlt dieser Eintrag. Dann reicht eine Nummer oder ein Verbund, außer bei Fernzügen wie dem TGV. So hat London 341 statt 0 Haltestellen mit S-Bahn oder Regionalzug, Paris 226 statt 1 und Madrid 67 statt 1, und in keiner Stadt sind es weniger als vorher. Belgrad, Mailand, Rom und Athen habe ich über einen öffentlichen Overpass-Server geladen.
- **Züge, die fehlen:** Bekannt sind sieben Haltestellen bei Manchester und Ljubljana, deren Züge in OSM weder Nummer noch Verbund haben. Reine Fernbahnhöfe und Parkbahnen bleiben mit Absicht draußen.
- **Züge ohne Nummer** heißen wie ihre Linie in OSM (`route_master`), sonst wäre jede Richtung eine eigene. Das gilt auch, wenn jede Richtung ihre eigene Nummer hat: Lissabon hat so 13 statt 40 Linien.

**Quellen:** Overpass für einzelne Städte, ein OSM-Auszug als Datei für große Gebiete oder wenn Overpass nicht antwortet. Endet der Auszug genau am Rand des Gebiets, wie der von Geofabrik für Baden-Württemberg, fehlt nur das Umland. Mit einem so zugeschnittenen Karlsruher Auszug kam im Stadtgebiet dasselbe heraus wie mit dem großen.

**Overpass in Stücken:** Der Import schickt viele kleine Abfragen nacheinander, 16 für Karlsruhe und 62 für ganz Baden-Württemberg mit S-Bahn. Linien und Grenzen sucht er zuerst nur mit Kennung und holt sie dann in Päckchen, so kommt jede nur einmal. Flüsse, Küsten und andere Verläufe holt er in Kacheln von höchstens 300 km, sonst wären sie für ganz Deutschland eine einzige Antwort mit 235 MB. An einem Stück darf Overpass höchstens 90 Sekunden rechnen. Reicht das nicht, teilt er es: erst nach Ortstypen, dann die Fläche in vier Kacheln. Die Grenze ist so knapp, weil Cloudflare nach 125 Sekunden ohne Antwort mit HTTP 524 abbricht. Daran ist dein Import am 26.12.2026 gescheitert, vorher waren es wenige große Abfragen mit bis zu 180 Sekunden.

Geprüft mit eigenen Overpass-Servern: Karlsruhe, Stadt mit Landkreis und Baden-Württemberg ergeben in Stücken dasselbe Gebiet wie vorher, auch wenn der Server nachgestellt 20- bis 80-mal so langsam ist.

**Skript:** Eine einzelne Datei, die nur Node ab Version 22 braucht. Die App erzeugt dazu eine Auftragsdatei mit Gebiet, Verkehrsmitteln und Ortstypen, so passt das Ergebnis auch zu selbst gezeichneten Flächen.

> **Nutzungsregeln der öffentlichen Dienste**
>
> **Nominatim:** Bitte lies die [Nutzungsregeln](https://operations.osmfoundation.org/policies/nominatim/). Als Betreiber entscheidest du dich bewusst für den öffentlichen Dienst und bist selbst dafür verantwortlich, dass die App sie einhält. Höchstens eine Anfrage pro Sekunde für die ganze App, eigener User-Agent, sichtbare Quellenangabe, Ergebnisse zwischenspeichern, kein Autocomplete, keine systematischen Abfragen. Der Dienst muss sich ohne Update austauschen lassen.
>
> **Overpass:** Eigener User-Agent, Anfragen nacheinander, nach einer Ablehnung wegen Überlast mindestens 30 Sekunden warten. Teile von Azure und AWS waren dort schon gesperrt.
>
> **OpenFreeMap:** Kein Schlüssel und kein Limit, aber auch keine Garantie. Fällt der Dienst aus, zeigt die App Haltestellen und Zonen auf leerem Hintergrund. Laut den [Bedingungen](https://openfreemap.org/tos/) muss mindestens 18 sein, wer den Dienst in eine App einbindet. Das betrifft dich als Betreiber, nicht die Mitspielenden.

Endpunkte und User-Agent sind Umgebungsvariablen. Eine Kontaktadresse im User-Agent trägst du selbst ein.

## 8. Technik

| Teil | Wahl (Versionen vom 24.12.2026) |
|---|---|
| Sprache | TypeScript 7 |
| Oberfläche | React 19, Vite 8, MapLibre GL 6, Terra Draw 1 zum Zeichnen, `uqr` für QR-Codes, eigener Service Worker statt `vite-plugin-pwa` |
| Geometrie | eigene Kugelformeln statt Turf (Gründe in 3.4), `polyclip-ts` 0.16 zum Zusammenfassen von Gebieten |
| Server | Node 26 LTS, Fastify 5, `ws` 8, `better-sqlite3` 13. Getestet auch mit Node 22.18 und 24 |
| Fotos und Push | `sharp` 0.35, `web-push` 4 |
| OSM-Auszüge lesen | eigener Leser auf Basis von `pbf` 5. Er überspringt, was das Gebiet nicht braucht |
| Eingaben prüfen | `zod` 4 |
| Ins Netz | Docker mit Compose, dazu Caddy 2, der Tunnel `cloudflared` oder ein eigener Reverse Proxy |
| Tests | Vitest 5, `fast-check`, Playwright 1.63 |

```
config/            Ortstypen, Verkehrsmittel, Grenzen, Startwerte, Fragen (YAML mit Kommentaren)
packages/spiel/    Geometrie, Fragen, Spielregeln, Nachrichtentypen
packages/import/   OSM-Import für Server und Skript
apps/server/       HTTP, WebSocket, SQLite, Timer, Push
apps/web/          Oberfläche
https/             die drei Wege ins Netz: Caddy, Tunnel über Cloudflare oder eigener Reverse Proxy
tests/e2e/         Tests im Browser, auch mit mehreren Handys und über ganze Runden
tests/container/   Test des fertigen Images mit Caddy davor
tests/daten/       kleiner Ausschnitt echter OSM-Daten, damit die Tests ohne Netz laufen
docs/              Anleitungen
```

Bezeichner im Code auf Englisch, Oberfläche und Anleitungen auf Deutsch.

**Spielstand:** Jede Aktion wird als Ereignis in SQLite gespeichert, der Stand ergibt sich durch Abspielen. Das macht Neustart, Korrektur und den Geheimhaltungstest einfach.

**Timer:** Gespeichert werden nur Zeitpunkte. Fristen, die während eines Server-Ausfalls ablaufen, trägt der Server danach zum richtigen Zeitpunkt nach.

**Funkloch:** Jede Aktion hat eine eindeutige Kennung, der Server ignoriert Doppelte. Antworten, Flüche, „Gefunden“ und die Wahl der Haltestelle warten beliebig lange auf Netz und überstehen auch ein Neuladen. Andere Aktionen wie „Pause“ meldet die App nach 20 Sekunden als gescheitert, viel später würden sie nur überraschen. Nach dem Verbinden kommt der komplette aktuelle Stand. Reißt die Verbindung ab, während noch Teile der App laden, macht sie danach von selbst weiter. Wenn nötig, lädt sie dafür die Seite neu. Über HTTPS startet die App auch ganz ohne Netz.

**Standort:** Ortung alle 10 Sekunden bei offener App. Vor Frage und Antwort wird bis zu 15 Sekunden neu geortet, ohne alten Zwischenwert. Bei jeder Person steht das Alter der Position. Von Hand geht es per Tipp auf die Karte oder „Ich bin an Haltestelle …“, das hilft im Tunnel.

**Push:** Nachrichten gibt es bei Fragen, Antworten und Flüchen, außerdem beim Wechsel der Spielphase, bei Umzug, „Gefunden“ und Pausen und wenn die Antwortzeit abläuft. Wer etwas selbst auslöst, bekommt dazu keine. Den Hinweis, dass die Suchenden da sind, schickt der Server höchstens alle fünf Minuten. Er verschlüsselt die Nachrichten und gibt sie an den Dienst des Browsers, also an Google, Apple, Mozilla oder Microsoft. Dafür braucht er selbst Internet.

**iPhone:**
- Push geht ab iOS 16.4 und nur, wenn die App auf dem Home-Bildschirm liegt. Die Erlaubnis muss durch Antippen angefragt werden.
- Display wach halten geht in der installierten App ab iOS 18.4. Darunter erklärt die App, wie man die automatische Sperre abschaltet.
- Die installierte App teilt ihren Speicher nicht mit Safari. Ein persönlicher Schlüssel in der Startadresse sorgt dafür, dass sie die Person erkennt. Nach dem Beitritt erklärt die Lobby deshalb den Weg zum Home-Bildschirm. Zusätzlich gibt es einen 6-stelligen Spielcode.
- Wer einen persönlichen Link auf einem fremden Gerät öffnet, wird gefragt, ob er diese Person ist. So übernimmt niemand aus Versehen den Zugang von jemand anderem.

**Löschen:** Live-Standorte und Fotos verschwinden schon am Ende der Runde, Standorte spätestens nach 24 Stunden. 24 Stunden nach Spielende werden auch Fragen samt dem Ort, an dem sie gestellt wurden, Haltestellen, Flüche und Push-Adressen gelöscht. Es bleiben Teamnamen und Zeiten. Dazu das Datum und der Name des Gebiets, sonst ließen sich die Ergebnisse nicht zuordnen. Spiele ohne Aktivität enden nach 48 Stunden automatisch, vor der ersten Runde erst nach 14 Tagen, damit die Einladungen früh rausgehen können. Der Host kann ein Spiel auf der Startseite auch sofort löschen. Es verschwindet dann auch auf den anderen Geräten aus „Weiterspielen“.

**Server im Netz:** `compose.yaml` startet die App und je nach `HTTPS_WEG` in `.env` Caddy, den Tunnel von Cloudflare oder keins von beiden. Dann übernimmt ein eigener Reverse Proxy. Das Image baut der Server selbst aus dem Repository, denn ein fertiges bräuchte dort einen zweiten Zugang zu GitHub. `config/` steckt mit im Image, so passen Einstellungen und Code immer zusammen. Die Daten liegen in einem eigenen Speicher von Docker und überstehen jedes Update. Von außen ist der Port der App nicht erreichbar. Nur für den eigenen Proxy öffnet sie ihn, auf `127.0.0.1` oder der Adresse aus `BIND_ADRESSE`.

**Hinter dem Proxy:** Wer ohne HTTPS kommt, wird umgeleitet, denn der Tunnel macht das nicht von selbst. Danach merkt sich der Browser ein halbes Jahr lang, dass es die App nur mit HTTPS gibt. Fehlversuche bei Passwort und Spielcode zählen je Anschluss: bei IPv4 je Adresse, bei IPv6 je Block, weil dort jeder seine Adresse ständig wechseln kann. Woher jemand kommt, glaubt die App nur einem Proxy auf demselben Rechner, in Docker auch einem im eigenen Netz und sonst dem aus `PROXY_ADRESSE`. Jeder andere könnte sich für jeden Versuch eine neue Adresse ausdenken. Nur ob jemand HTTPS benutzt, glaubt sie jedem, denn wer dabei lügt, schadet nur sich selbst.

**Anmeldung als Host:** Sie gilt in jedem Browser 30 Tage. Mit einem neuen Passwort enden alle Anmeldungen, und zwar endgültig: Auch wenn später wieder das alte gilt, kommt mit einem kopierten Cookie niemand herein. Das Passwort selbst steht nicht in der Datenbank, nur ein Prüfwert, an dem der Server beim Start ein neues erkennt. Wer ihn in die Hände bekommt, kann daran zwar Passwörter ausprobieren, aber jeder Versuch kostet 128 MB Speicher und viel Rechenzeit.

**Überlastung:** Eine einzelne Person soll den Server nicht lahmlegen können, weder von außen noch im Spiel. Große Dateien nimmt er nur vom Host an, von allen anderen nur Fotos bis 5 MB. Er öffnet nur JPEG bis 4 Megapixel und immer eins nach dem anderen. Das Handy verkleinert sie vorher noch stärker. Jede Person kann 500 Nachrichten und Abrufe auf einmal schicken und danach zehn pro Sekunde, mehr als jedes Handy braucht. In eine Runde passen 300 Fragen und 50 Flüche. Gegen einen gezielten Angriff von vielen Rechnern hilft das nicht. Davor schützt am ehesten der Weg über Cloudflare.

**Ohne IPv4:** Auf deinen Wunsch läuft die App auch dort, wo Docker oder der ganze Server kein IPv4 hat. Sie hört auf beides und startet auch, wenn eins davon fehlt. In einem Netz ohne IPv4 gibt Docker unter `127.0.0.1` nichts frei, deshalb lässt sich die Adresse für den eigenen Proxy mit `BIND_ADRESSE` ändern. `::1` ist nicht die Vorgabe, denn damit startet der Container auf einem Server ohne IPv6 nicht. Mit IPv6 haben Container manchmal öffentliche Adressen. Deshalb liest die App beim Start nach, welche Netze ihre eigenen sind.

**Sicherung:** Sie enthält nur Gebiete und Ergebnisse. Laufende Spiele fehlen, sonst lägen Standorte länger als 24 Stunden herum. Beim Wiederherstellen kommt nur dazu, was fehlt.

**Testmodus:** Der Host schaltet ihn beim Anlegen ein. Standort per Tipp auf die Karte, Laufwege mit einstellbarem Tempo, Zeitraffer bis 60-fach. Alle sehen ein Banner, damit niemand damit schummelt.

**Gestaltung:** Große Tasten für eine Hand, hoher Kontrast für Sonnenlicht, dunkler Modus für den Abend.

## 9. Etappen

### Etappe 1: OSM-Import, Karte, Spielgebiet
- **Stand:** gebaut am 24.12.2026.
- **Umfang:** Projektgerüst, Konfigurationsdateien, Import aus Overpass und aus OSM-Auszügen, auf dem Server und als Skript, Upload, Ortssuche, Fläche zeichnen, Prüfansicht für den Host, automatische Tests auf GitHub.
- **Nach deinem Test ergänzt:** mehrere Orte und Flächen zusammenfassen, Haltestellen umbenennen, zusammenlegen und aufteilen, Suche nach dem Zeichnen repariert, Overpass in kleinen Stücken abfragen.
- **Tests:** Zusammenfassen von Haltestellen, S-Linien und Stadtteile in Karlsruhe, gleiche Liniennummer in zwei Verbünden, Pufferprüfung, kaputte Uploads. Grundlage ist ein kleiner Ausschnitt echter Karlsruher Daten, damit die Tests ohne Netz laufen.
- **Ausprobieren:** App starten, „Karlsruhe“ suchen, Bus und Tram wählen, importieren. Stimmen Name und Linien eurer Haltestelle? Einen falschen Ort entfernen. Danach das Skript auf deinem Rechner starten und das Ergebnis hochladen. Schritt für Schritt steht das in [docs/etappe-1.md](docs/etappe-1.md).

### Etappe 2: Lobby, Teams, Echtzeit, Timer
- **Stand:** gebaut am 24.12.2026. Auf deinen Wunsch begonnen, während du Etappe 1 geprüft hast.
- **Umfang:** Beitritt per Link, QR-Code und Spielcode, Teams, Rollen, Versteckzeit, Haltestellenwahl, Suchzeit, Pause, Live-Standorte, Display wach halten, Testmodus.
- **Tests:** Timer mit künstlicher Uhr samt Pause, Server-Neustart mitten in der Runde, Handy im Funkloch, erste Fassung des Geheimhaltungstests.
- **Ausprobieren:** Zwei Browserfenster im Testmodus, dann mit echten Handys beitreten. Schritt für Schritt steht das in [docs/etappe-2.md](docs/etappe-2.md).

### Etappe 3: Fragen und Eingrenzung
- **Stand:** gebaut am 24.12.2026.
- **Umfang:** Alle Fragearten, Vorschau, Antwortvorschlag, Verlauf, Korrektur, Ausschluss von Hand, alle Ausschlüsse zusammen auf der Karte, Fotos, abgelaufene Antwortzeit, Wiederholung, Ablehnen und Austauschen.
- **Tests:** Jede Frageart mit beiden Antworten und mit Ortswechsel zwischen zwei Antworten. Dazu Zufallstests: Die wahre Haltestelle darf nie ausscheiden. Fotos ohne Metadaten.
- **Ausprobieren:** Im Testmodus jede Frageart einmal stellen und die Vorschau mit dem Ergebnis vergleichen. Schritt für Schritt steht das in [docs/etappe-3.md](docs/etappe-3.md).

### Etappe 4: Flüche, Endphase, Umzug, Wertung, Push
- **Stand:** gebaut am 24.12.2026. Auf deinen Wunsch begonnen, während du Etappe 3 geprüft hast.
- **Umfang:** Flüche, Hinweis und Knopf für die Endphase, direkter Schnitt der Endphasen-Antworten, Umziehen, „Gefunden“, Zeitboni, Rangliste, nächste Runde, Push, automatisches Löschen.
- **Tests:** Ganze Runde mit zwei Browsern und simuliertem GPS. Geheimhaltungstest über die ganze Runde samt Endphase und Umzug. Löschen nach 24 Stunden.
- **Ausprobieren:** Eine Runde am Rechner, dann eine kurze im Testmodus mit echten Handys, dabei Push auf dem iPhone prüfen. Schritt für Schritt steht das in [docs/etappe-4.md](docs/etappe-4.md).

### Nach Etappe 4: vier Wünsche
- **Stand:** gebaut am 25.12.2026, zusammen in einem Pull Request.
- **Umfang:**
  - Bei „Gleich oder anders?“ und „Näher dran?“ lässt sich der vorausgewählte Ort oder das Gebiet ändern.
  - Gelöschte Spiele verschwinden auf allen Geräten aus „Weiterspielen“.
  - Wer eine Haltestelle oder einen Punkt antippt, sieht Stadtteil, Gemeinde und Kreis, im Spiel und in der Prüfansicht.
  - Alles, wonach man fragen kann, lässt sich auf der Karte einblenden: Orte, Gewässer, Grenzen und Linien.
- **Tests:** Dieselben Zufallstests wie in Etappe 3, jetzt auch mit eigener Wahl. Je ein Browsertest zu jedem Wunsch.
- **Ausprobieren:** Die Punkte stehen in den Anleitungen zu [Etappe 3](docs/etappe-3.md#2-was-ihr-sonst-noch-testen-könnt) und [Etappe 4](docs/etappe-4.md#gut-zu-wissen).

### Etappe 5: Server mit HTTPS
- **Stand:** gebaut am 25.12.2026, auf deinen Wunsch gleich im Anschluss.
- **Umfang:** Dockerfile und Compose-Datei, Caddy mit eigener Domain, auf deinen Wunsch auch ein Tunnel über Cloudflare und der Betrieb hinter einem eigenen Reverse Proxy und ohne IPv4, Update, Sicherung, Anleitung vom leeren Mietserver bis zum ersten Spiel.
- **Tests:** Auf GitHub baut ein Test das Image, startet es mit Caddy und spielt mit zwei Browsern über HTTPS mit GPS. Er tauscht mitten in der Runde beide Container aus und bringt eine Sicherung auf einen leeren Server. Dasselbe läuft dort noch einmal in einem Docker-Netz ohne IPv4. Die Befehle der Anleitung habe ich auf einem frischen Debian 13 durchgespielt, die Installation von Docker auch auf Ubuntu 26.04. Mit der Vorlage für nginx lief eine Runde hinter dem nginx aus Debian 13. Einen Server ganz ohne IPv4 habe ich in einer virtuellen Maschine nachgestellt, mit allen drei Wegen. Nicht prüfen konnte ich ein echtes Zertifikat, die Strecke über Cloudflare, Docker Desktop und Server mit ARM-Prozessor.
- **Ausprobieren:** Server einrichten, dann die Checkliste für echte Handys draußen: GPS, wach bleiben, Push, Funkloch. Schritt für Schritt steht das in [docs/etappe-5.md](docs/etappe-5.md).

### Nach Etappe 5: Sicherheitsprüfung
- **Stand:** geprüft und behoben am 31.12.2026, auf deinen Wunsch.
- **Umfang:** Server, Rollen und Rechte, Fotos, Push, Oberfläche, Import-Skript, Container, GitHub Actions, alle verwendeten Pakete und die Historie des Repositorys.
- **Behoben:**
  - Fremde und Mitspielende konnten den Server mit wenig Aufwand überlasten. Was jetzt dagegen hilft, steht in Abschnitt 8 unter „Überlastung“.
  - Aus demselben Netz ließ sich die Sperre nach falschen Passwörtern und Spielcodes umgehen.
  - Wer die Datenbank in die Hände bekam, konnte darin ein einfaches Host-Passwort erraten.
  - Ein Paket hatte eine bekannte Lücke. Hier war sie nicht auszunutzen, es ist trotzdem aktualisiert.
- **Tests:** Jede Lücke im eigenen Code habe ich zuerst an einem eigenen Server nachgestellt. Zu jeder gibt es einen Test, der vorher fehlschlug.
- **Bleibt so:** Wer mitspielt, kann weiterhin stören, etwa ständig pausieren oder falsch antworten. Dann hilft nur, diese Person aus dem Spiel zu entfernen.

### Deine Abnahmekriterien

| Fertig, wenn | Erfüllt in |
|---|---|
| Unit-Tests je Frageart, auch mit Ortswechsel zwischen zwei Antworten | Etappe 3, `packages/spiel/test/questions/` |
| Test mit zwei Browsern und simuliertem GPS über eine ganze Runde | Etappe 4, `tests/e2e/runde.spec.ts` |
| Test belegt, dass Suchende Haltestelle und Position nie bekommen | ab Etappe 2, vollständig in Etappe 4, `apps/server/test/secrecy.test.ts` |

## 10. Noch offen

| Punkt | Warum offen | Klärung |
|---|---|---|
| Umzugsdauer und Distanzen in Kilometern | die Regelseiten nennen keine Umzugsdauer und nur Meilen | ihr, mit euren Karten und Schritt 4 der [Anleitung zu Etappe 3](docs/etappe-3.md) |
| iPhone: Beitritt über den Home-Bildschirm, Display wach halten, Foto aufnehmen, Push | geht nur auf einem echten Gerät. Ob ein QR-Code die installierte App oder Safari öffnet, ist nicht belegt | ihr, mit Schritt 5 der [Anleitung zu Etappe 2](docs/etappe-2.md) und Schritt 3 der Anleitungen zu [Etappe 3](docs/etappe-3.md) und [Etappe 4](docs/etappe-4.md) |
| GPS und Akku auf echten Handys | im Testbrowser geprüft, draußen noch nicht | ihr, mit Schritt 4 der [Anleitung zu Etappe 5](docs/etappe-5.md) |
| Zertifikat für die eigene Domain und Tunnel über Cloudflare | beides braucht eine echte Domain | ihr, mit Schritt 2 der [Anleitung zu Etappe 5](docs/etappe-5.md) |

## 11. Session wechseln

1. Offene Pull Requests vorher mit „Rebase and merge“ nach `master` übernehmen, den älteren zuerst.
2. Dort diesen Text senden:

   > Lies PLAN.md komplett. Wir haben draußen gespielt, mit diesem Ergebnis: …

Die Historie bleibt linear: Branches mit `git rebase` nachziehen, keine Merge-Commits.

Hinweise zur Cloud-Umgebung, am 23. und 24.12.2026 ausprobiert:

- **Erreichbar:** `nominatim.openstreetmap.org`, `tiles.openfreemap.org`, `download.bbbike.org`, `maps.mail.ru` (Overpass, oft überlastet), die Regelseiten. **Nicht nutzbar:** `overpass-api.de` und `download.geofabrik.de` trennen die Verbindung, `overpass.private.coffee` meldet Überlast.
- **Netz aus Node:** Mit `NODE_USE_ENV_PROXY=1` starten, sonst umgeht `fetch` den Proxy und nichts ist erreichbar.
- **Testdaten:** `https://download.bbbike.org/osm/bbbike/Karlsruhe/Karlsruhe.osm.pbf`, 98 MB, reicht rund 20 km über die Stadt hinaus. Eine fertige Gebietsdatei für Stadt und Landkreis liegt in `tests/daten/`.
- **Playwright:** Vorinstalliert sind Node 22.24 und Playwright 1.63 mit Chromium. Andere Playwright-Versionen finden diesen Browser nicht. Also `@playwright/test` auf 1.63.0 festlegen oder `executablePath: '/opt/pw-browsers/chromium'` setzen.
- **Karte:** MapLibre 6 zeichnet im Testbrowser die echte Hintergrundkarte mit den Karlsruher Haltestellen, die Quellenangabe erscheint. MapLibre 6 besteht nur aus ES-Modulen mit getrennter Worker-Datei, die mit ausgeliefert werden muss.
- **Browsertests:** Seiten unter fremden Namen und deren WebSockets gehen durch den Proxy der Umgebung und scheitern. `localhost` und `0.0.0.0` gehen direkt, `0.0.0.0` gilt dabei wie eine WLAN-Adresse als unsicher.
- **Docker:** Installiert, der Dienst läuft aber nicht von selbst. `dockerd` startet von Hand und braucht `HTTP_PROXY` und `HTTPS_PROXY`. Beim Bauen kennt npm die Prüfstelle des Proxys nicht. Es hilft ein eigenes Grundimage mit `NODE_EXTRA_CA_CERTS`, das eine zweite Compose-Datei unter `additional_contexts` für `node:26-slim` einsetzt.
- **Overpass:** Statt der öffentlichen Server läuft hier das Image `wiktorn/overpass-api` in Docker, gefüllt mit Auszügen von BBBike: `osmium cat -f osm -o - DATEI | update_database`. Für Karlsruhe braucht es 3,5 GB Platz.
- **IPv6:** Der Kernel hier kann es nicht, auch `::1` fehlt. Zum Prüfen lief Debian 13 in QEMU, ohne KVM etwa zehnmal langsamer.

## 12. Quellen

Am 23.12.2026 im Original gelesen:

- **Regeln** (von Fans gepflegte Seiten, nicht das gedruckte Heft): [Fragen stellen](https://jet-lag-web.pages.dev/docs/quick_start_guide/asking_questions), [Matching](https://jet-lag-web.pages.dev/docs/seeking/matching_questions), [Measuring](https://jet-lag-web.pages.dev/docs/seeking/measuring_questions), [Thermometer](https://jet-lag-web.pages.dev/docs/seeking/thermometer_questions), [Tentakel](https://jet-lag-web.pages.dev/docs/seeking/tentacle_questions), [Sonderkarten](https://jet-lag-web.pages.dev/docs/hiding/the_hider_deck/powerups), [Zonen](https://jet-lag-web.pages.dev/docs/hiding/hiding_zones), [Endphase](https://jet-lag-web.pages.dev/docs/quick_start_guide/the_end_game)
- **Kartendienste:** [Nominatim-Nutzungsregeln](https://operations.osmfoundation.org/policies/nominatim/), [OpenFreeMap-Bedingungen](https://openfreemap.org/tos/)
- **iPhone:** [Web Push für Home-Bildschirm-Apps](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/)
- **Server,** am 25.12.2026 gelesen: [Docker auf Debian](https://docs.docker.com/engine/install/debian/), [Caddy mit Docker](https://caddyserver.com/docs/running), [Tunnel anlegen](https://developers.cloudflare.com/tunnel/get-started/), [Fehler beim Tunnel](https://developers.cloudflare.com/tunnel/troubleshooting/), [Kopfzeilen von Cloudflare](https://developers.cloudflare.com/fundamentals/reference/http-headers/), [Zwischenspeicher von Cloudflare](https://developers.cloudflare.com/cache/how-to/edge-browser-cache-ttl/), [Schlüssel für GitHub](https://docs.github.com/en/authentication/connecting-to-github-with-ssh/managing-deploy-keys), [Compose-Dateien zusammenführen](https://docs.docker.com/compose/how-tos/multiple-compose-files/include/), [Docker und Firewalls](https://docs.docker.com/engine/network/packet-filtering-firewalls/), [Docker mit IPv6](https://docs.docker.com/engine/daemon/ipv6/), [Neues in Docker 28](https://docs.docker.com/engine/release-notes/28/), [WebSockets mit nginx](https://nginx.org/en/docs/http/websocket.html)
- **Overpass,** am 26.12.2026 gelesen: [HTTP 524 bei Cloudflare](https://developers.cloudflare.com/support/troubleshooting/http-status-codes/cloudflare-5xx-errors/error-524/), [Zeitgrenzen von Cloudflare](https://developers.cloudflare.com/fundamentals/reference/connection-limits/), [Fehlerseiten von Cloudflare](https://developers.cloudflare.com/support/troubleshooting/http-status-codes/cloudflare-5xx-errors/error-502-504/), [Regeln für öffentliche Overpass-Server](https://dev.overpass-api.de/overpass-doc/en/preface/commons.html), [Overpass QL](https://wiki.openstreetmap.org/wiki/Overpass_API/Overpass_QL)
- **OSM-Daten:** [BBBike-Auszüge](https://download.bbbike.org/osm/bbbike/), Stand 19.12.2026, und Overpass, Stand 23.12.2026

Nur aus Suchergebnissen: [Overpass API im OSM-Wiki](https://wiki.openstreetmap.org/wiki/Overpass_API), [Sperre von Azure und AWS](https://community.openstreetmap.org/t/overpass-api-will-block-azure-and-aws-for-some-time/136817), [Display wach halten auf dem iPhone](https://bugs.webkit.org/show_bug.cgi?id=254545), [getrennter Speicher auf dem iPhone](https://bugs.webkit.org/show_bug.cgi?id=181849), [Zuschnitt der Geofabrik-Auszüge](https://download.geofabrik.de/technical.html)

## Anhang: Auftrag im Wortlaut

Die Platzhalter in eckigen Klammern sind durch Abschnitt 2 beantwortet.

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
