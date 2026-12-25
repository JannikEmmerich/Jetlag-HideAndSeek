# Etappe 4 ausprobieren

Eine Runde lässt sich jetzt von Anfang bis Ende spielen, mit Flüchen, Umzug, Endphase, „Gefunden“ und Rangliste. Auf Wunsch meldet sich das Handy, wenn etwas passiert. Den eigenen Server mit HTTPS richtest du in [Etappe 5](etappe-5.md) ein.

Starte die App wie in der [README](../README.md#starten) beschrieben, auch `npm install` ist wieder nötig. Gebiete und Spiele aus Etappe 3 bleiben erhalten, sogar eine laufende Runde geht weiter. Vergessene Spiele räumt der Server jetzt von selbst weg, Näheres steht [unten](#gut-zu-wissen). Zurück zu Etappe 3 geht es mit denselben Daten nicht mehr. Kopier vorher den Ordner `daten`, falls du dort noch weitertesten willst.

## 1. Eine ganze Runde am Rechner

Das geht mit zwei Fenstern wie in [Etappe 2](etappe-2.md#1-allein-mit-zwei-fenstern). Das normale Fenster sucht, das private versteckt sich.

1. Leg ein Spiel im Testmodus an, tritt im privaten Fenster mit einem zweiten Team bei und starte die Runde. Das zweite Team wählt eine Haltestelle.
2. Wähl in beiden Fenstern „sofort“ und setz den Standort: das versteckte Team in seine Zone, das suchende ein paar Kilometer weiter weg. Stell den Zeitraffer auf 60×, bis die Suche beginnt, und dann zurück auf 1×.
3. **Fluch:** Tippe beim versteckten Team auf „Fluch schicken“ und schalte „Mit Zeitlimit“ ein. Bei den Suchenden steht er oben, bis sie ihn unter „Flüche“ abhaken.
4. **Frage:** Stell eine Frage und beantworte sie. Karte und Zahl ändern sich wie in Etappe 3.
5. **Endphase:** Geh mit dem suchenden Team in die Zone, am schnellsten über „Ich bin an einer Haltestelle“. Die App meldet sich erst, wenn alle seit 90 Sekunden dort sind, denn vorher könnten sie auch nur durchfahren. Stell den Zeitraffer deshalb auf 20×, bis beim versteckten Team „Die Suchenden sind da“ steht. Stell zurück auf 1× und tippe auf „Endphase starten“.
6. **Fragen in der Endphase:** Stell noch zwei, zum Beispiel „Im Umkreis?“ mit 0,2 km als eigener Entfernung. Hellgrün ist auf der Karte der Suchenden alles, wo sämtliche Antworten seit Beginn der Endphase stimmen.
7. **Gefunden:** Tippe bei den Suchenden auf „Gefunden“. Die Zeit steht sofort. Das versteckte Team bestätigt mit „Stimmt“.
8. **Wertung:** Beide sehen jetzt die Haltestelle. Das versteckte Team trägt seine Zeitboni ein, darunter steht die Rangliste.
9. Starte die nächste Runde, das andere Team ist schon vorgeschlagen. Nach der letzten tippt der Host auf „Spiel beenden“. Dann steht fest, wer gewonnen hat.

Achte wieder darauf, dass das suchende Fenster vor dem „Stimmt“ nirgends verrät, wo sich das andere Team versteckt.

## 2. Was ihr sonst noch testen könnt

- **Umziehen:** Der Knopf steht in der Suchzeit unter „Eure Haltestelle“. Die Suchenden erfahren sofort, wo das Team war, und bleiben stehen, bis die Umzugszeit um ist. Ihre Antworten von vorher zählen danach nicht mehr.
- **Endphase aus Versehen gestartet:** „Doch keine Endphase“ führt zurück zur Suche.
- **„Gefunden“ stimmt nicht:** Nach „Stimmt nicht“ läuft die Zeit weiter, als hätte sie nie gestanden. Wer sich vertippt hat, nimmt es selbst zurück.
- **Falsche Antwort in der Endphase:** Wähl absichtlich eine, die nicht stimmen kann. Gibt es keinen Ort, an dem alles passt, sagt die App das und nennt die Antworten, die falsch sein könnten.
- **Funkloch:** Schalte ein Handy in den Flugmodus und tippe auf „Gefunden“ oder schick einen Fluch. Beides kommt nach, und bei „Gefunden“ zählt der Moment, in dem du getippt hast.
- **Alle Ausschlüsse auf der Karte:** Den Knopf gibt es weiter. Antworten aus der Endphase zählen dort gemeinsam, Antworten von vor einem Umzug gar nicht.

## 3. Benachrichtigungen

Jede Person schaltet sie auf ihrem Gerät ein: in der Lobby unter „Handy vorbereiten“, während der Runde im Menü. „Probe schicken“ zeigt, ob es klappt.

**Am Rechner** reicht <http://localhost:3000> im normalen Fenster. Private Fenster bekommen keine.

**Auf Handys** geht es nur über HTTPS. Nimm den Server aus [Etappe 5](etappe-5.md) oder den [Tunnel aus Etappe 2](etappe-2.md#4-mit-gps-draußen-ohne-eigenen-server). Mit einem Spiel im Testmodus könnt ihr dabei auf dem Sofa bleiben:

1. Tretet mit zwei Handys bei. Auf dem iPhone kommt das Spiel zuerst auf den Home-Bildschirm, die Lobby erklärt den Weg. Öffnet es ab dann nur noch dort.
2. Tippt auf „Benachrichtigungen einschalten“, erlaubt sie und schickt eine Probe.
3. Startet die Runde, sperrt das Handy des versteckten Teams und stellt mit dem anderen eine Frage.

**Mit echten Handys konnte ich das nicht prüfen. Sag mir bitte, ob es klappt, vor allem auf dem iPhone:**

- Kommt die Nachricht auch bei gesperrtem Display an, und wie schnell?
- Öffnet ein Tipp darauf das Spiel?

## Gut zu wissen

- **Was der Server löscht:** Standorte und Fotos am Ende jeder Runde. 24 Stunden nach „Spiel beenden“ auch alles andere, also Fragen samt Ort, Haltestellen, Flüche, Namen und die Adressen für Benachrichtigungen. Auf der Startseite bleiben unter „Frühere Spiele“ nur Gebiet, Datum, Teamnamen und Zeiten. Gelöschte Spiele verschwinden auch auf den Handys aus „Weiterspielen“, sobald dort jemand die Startseite öffnet.
- **Vergessene Spiele** enden von selbst, wenn zwei Tage lang nichts passiert. Vor der ersten Runde sind es zwei Wochen, damit du früh einladen kannst.
- **Benachrichtigungen nennen nur das Ereignis,** zum Beispiel „Neue Antwort“. Sie laufen je nach Browser über Google, Apple, Mozilla oder Microsoft und sind verschlüsselt. Außer Fragen, Antworten und Flüchen meldet die App auch den Wechsel der Spielphasen, Pausen, „Gefunden?“ und eine abgelaufene Antwortzeit.
- **Umzugszeit:** Die 10, 20 und 60 Minuten für S, M und L sind geschätzt. Steht auf eurer Karte etwas anderes, ändere es in `config/startwerte.yaml` oder für ein einzelnes Spiel in den Einstellungen.
- **Geht auf einer Seite kein Handy mehr,** kann der Host „Gefunden“ für sie bestätigen.

## Wenn etwas nicht klappt

| Problem | Abhilfe |
|---|---|
| „Die Suchenden sind da“ erscheint nicht | Alle mit aktuellem Standort müssen seit 90 Sekunden in der Zone und langsamer als 9 km/h sein. „Endphase starten“ geht auch ohne den Hinweis. |
| „Umziehen“ ist grau oder fehlt | Grau ist es bei offener Frage, Pause und „Gefunden“. In der Endphase fehlt es, ebenso wenn die Karte in den Einstellungen abgeschaltet ist. |
| „Benachrichtigungen sind für diese Seite gesperrt“ | Erlaub sie in den Einstellungen des Browsers für diese Seite. In einem privaten Fenster geht es nicht. |
| Die Probe kommt nicht an | Schau nach, ob „Nicht stören“ an ist und ob dein Gerät dem Browser Mitteilungen erlaubt. Der Rechner mit der App braucht Internet. |
