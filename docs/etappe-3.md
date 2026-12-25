# Etappe 3 ausprobieren

Die Suchenden können jetzt Fragen stellen, und die App streicht die Haltestellen, die nicht mehr passen. Flüche, Endphase, „Gefunden“ und die Wertung probiert ihr in [Etappe 4](etappe-4.md) aus. Bis dahin beendest du eine Runde über „Runde abbrechen“ im Menü.

Starte die App wie in der [README](../README.md#starten) beschrieben. Gebiete und Spiele aus Etappe 2 bleiben erhalten, sogar eine laufende Runde geht weiter. Zurück zu Etappe 2 geht es mit denselben Daten nicht mehr. Kopier vorher den Ordner `daten`, falls du dort noch weitertesten willst.

## So heißen die Fragen in der App

| In der App | In deinem Auftrag | Karten ziehen/behalten |
|---|---|---|
| Gleich oder anders? | Matching | 3/1 |
| Näher dran? | Measuring | 3/1 |
| Im Umkreis? | Radar | 2/1 |
| Wärmer oder kälter? | Thermometer | 2/1 |
| Welcher Ort? | Tentakel | 4/2 |
| Foto | Foto | 1/1 |
| Freie Frage | neu, für alles, was sich nicht aus der Karte berechnen lässt | frei wählbar |

## 1. Jede Frageart einmal stellen

Das geht am Rechner mit zwei Fenstern, wie in [Etappe 2](etappe-2.md#1-allein-mit-zwei-fenstern). Nimm dein Karlsruher Gebiet und Größe M, bei S gibt es „Welcher Ort?“ nicht.

1. Leg ein Spiel im Testmodus an, tritt im privaten Fenster mit einem zweiten Team bei und starte die Runde. Das zweite Team wählt eine Haltestelle.
2. Wähl in beiden Fenstern „sofort“ und setz den Standort: auf die Karte tippen, dann „Hierhin gehen“. Das versteckte Team steht irgendwo in seiner Zone.
3. Stell den Zeitraffer auf 60×, bis nach einer Minute die Suche beginnt, und dann zurück auf 1×.
4. Tippe im suchenden Fenster auf „Frage stellen“ und wähl eine Art und einen Gegenstand. Die Vorschau zeigt, wie viele Haltestellen je Antwort möglich blieben. Merk dir die Zahlen und tippe auf „Fragen“.
5. Tippe im anderen Fenster auf „Antworten“. Die App schlägt etwas vor. Stimmt es, schick es ab.
6. Im suchenden Fenster steht jetzt die Zahl aus der Vorschau.
7. Geh mit dem versteckten Team an eine andere Stelle der Zone und stell die nächste Frage. Seine Haltestelle darf auf der Karte der Suchenden nie grau werden, egal wohin es in der Zone geht.

Bei „Wärmer oder kälter?“ setzt du zuerst einen Startpunkt, gehst mindestens 1 km weiter und fragst dort.

## 2. Was ihr sonst noch testen könnt

- **Vorauswahl ändern:** Bei „Gleich oder anders?“ und „Näher dran?“ steht vor dem Abschicken, womit verglichen wird, zum Beispiel mit dem nächsten Museum oder eurem Stadtteil. Stimmt das nicht, tippe auf „Stimmt das nicht? Ändern“ und wähl etwas anderes aus der Liste. Was näher liegt als eure Wahl, zählt bei dieser Frage für beide Seiten nicht. Das steht dann auch beim versteckten Team. Geht es um eine Grenze, setzt ihr stattdessen euren Standort von Hand.
- **Orte auf der Karte zeigen:** Der Knopf „Orte“ auf der Karte blendet alles ein, wonach man in diesem Spiel fragen kann, also Parks, Museen, Flüsse, Grenzen und Linien, gern auch alles zugleich. Den Knopf haben beide Seiten, und jedes Handy zeigt nur die eigene Auswahl.
- **Etwas antippen:** Bei Haltestellen, Orten und jedem anderen Punkt auf der Karte steht jetzt, in welchem Stadtteil, welcher Gemeinde und welchem Kreis er liegt.
- **Von Hand ausschließen:** Tippe auf „… von … möglich“ und such nach einem Namen oder einer Linie. Ausschließen kannst du einzelne oder alle Treffer. Unter „Von Hand raus“ holst du sie zurück.
- **Fläche auf der Karte:** Tippe unter „Fragen“ eine Antwort an und dann auf „Auf der Karte zeigen“. Rosa ist, was sie ausschließt.
- **Alle Ausschlüsse auf einmal:** Nach der ersten Antwort steht unten auf der Karte der Knopf „Ausschlüsse“. Rosa ist dann alles, wo nach allen Antworten keine Haltestelle mehr möglich ist. Eine einzelne Antwort schließt hier einen Zonenradius weniger aus als in ihrer eigenen Ansicht, denn das versteckte Team kann ja von seiner Haltestelle dorthin gelaufen sein. Graue Haltestellen im freien Teil sind von Hand ausgeschlossen oder durch eine Frage nach einer Linie.
- **Falsche Antwort:** Wähl beim Antworten absichtlich das Falsche. Passt irgendwann keine Haltestelle mehr, nennt die App die Antworten, die falsch sein könnten. Ändern können sie beide Seiten, und alle sehen es.
- **Ablehnen und Austauschen:** Beide Knöpfe stehen beim versteckten Team unter „Antworten“. Nach dem Austauschen lost die App eine andere Frage derselben Art aus.
- **Noch einmal dieselbe Frage:** Sie ist in der Liste mit „Schon gefragt“ markiert und bringt beim zweiten Mal zweimal Karten.
- **Antwortzeit abgelaufen:** Stell bei offener Frage den Zeitraffer auf 60×. Nach fünf Sekunden steht dort „Zeit um“, die gezählte Zeit hält an, und Karten gibt es keine mehr.

## 3. Mit echten Handys

Alles geht auch im WLAN, wie in [Etappe 2](etappe-2.md#3-mit-echten-handys-im-wlan) mit Standorten von Hand.

- **Foto:** Stell eine Foto-Frage und nimm das Bild direkt in der App auf. Mit echten Kameras konnte ich das nicht prüfen. Sag mir bitte, ob Aufnahme und Galerie auf euren Handys klappen und das Bild richtig herum ankommt, vor allem auf dem iPhone.
- **Funkloch:** Schalte beim versteckten Team den Flugmodus ein, beantworte eine offene Frage und schalte ihn wieder aus. Die Antwort kommt nach. War sie rechtzeitig getippt, gibt es auch die Karten.

## 4. Mit euren Karten abgleichen

Die Regelseiten nennen nur Meilen, die Kilometer sind gerundete Umrechnungen. Vergleich deshalb `config/fragen.yaml` mit euren Karten, vor allem die Entfernungen und die Orte bei „Welcher Ort?“. Nach einer Änderung startest du den Server neu, sie gilt für neue Spiele. Für ein einzelnes Spiel geht es in der Lobby unter „Einstellungen ändern“.

## Gut zu wissen

- **Das versteckte Team sieht, von wo ihr fragt,** auch wenn die Suchenden sonst unsichtbar sind. Ohne diesen Ort ließe sich die Frage nicht beantworten.
- **Welche Haltestellen ausscheiden, rechnet die App genauer, als sie zeichnet.** In Stichproben lag der gezeichnete Rand in Karlsruhe bis zu 70 m daneben, in ganz Baden-Württemberg an verwinkelten Stellen rund 400 m. Auf die Zahl der Haltestellen wirkt sich das nicht aus. Bei „Ausschlüsse“ bleibt im Zweifel eher zu viel frei. In 100 ausgedachten Karlsruher Spielständen lagen 19 von 28.100 Haltestellen auf der falschen Seite des Rands, höchstens 117 m weit. In 80 für ganz Baden-Württemberg waren es 225 von 85.280, manche davon mehrere Kilometer. Sicher sind die Punkte: Grau heißt ausgeschlossen.
- **Fotos** löscht der Server am Ende der Runde. Fragen bleiben gespeichert, auch der Ort, an dem sie gestellt wurden, bis 24 Stunden nach dem Ende des Spiels. Auf der Startseite kannst du ein Spiel auch sofort löschen.

## Wenn etwas nicht klappt

| Problem | Abhilfe |
|---|---|
| Ein Ortstyp fehlt in der Liste | Im geladenen Gebiet gibt es keinen solchen Ort, oder er ist abgewählt: für dieses Spiel in den Einstellungen, für alle in `config/fragen.yaml`. |
| „Hier gibt es dafür nichts Passendes“ | Bei „Welcher Ort?“ liegt keiner dieser Orte im Umkreis. Fragt von woanders oder etwas anderes. |
| Die App vergleicht mit dem falschen Ort oder Stadtteil | Tippe beim Fragen auf „Stimmt das nicht? Ändern“. Das versteckte Team kann bei jeder Antwort von sich aus eine andere wählen als die vorgeschlagene. |
| Beim Antworten fehlt der Vorschlag | Die App kennt deinen Standort nicht. Setz ihn im selben Fenster über „Ich bin an einer Haltestelle“. |
| Eine Haltestelle ist grau, und du weißt nicht, warum | Tippe sie an. Dort steht, welche Frage sie ausgeschlossen hat. |
| Es bleiben viele Nachbarn übrig | In der Stadt ist das normal, denn dort überlappen sich fast alle Zonen. |
