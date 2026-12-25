# Etappe 2 ausprobieren

Ihr könnt jetzt ein Spiel anlegen, beitreten, euch verstecken und auf der Karte sehen, wo die Suchenden sind. Fragen stellt ihr in [Etappe 3](etappe-3.md), Flüche, „Gefunden“ und die Wertung kommen in [Etappe 4](etappe-4.md) dazu. Bis dahin beendest du eine Runde über „Runde abbrechen“ im Menü.

Starte die App wie in der [README](../README.md#starten) beschrieben. Deine Gebiete aus Etappe 1 bleiben erhalten. Zurück zu Etappe 1 geht es mit denselben Daten nicht mehr. Kopier vorher den Ordner `daten`, falls du dort noch weitertesten willst.

## 1. Allein mit zwei Fenstern

Im Testmodus sind die Standorte simuliert, so lässt sich alles am Rechner durchspielen. Das zweite Fenster muss ein privates sein, sonst sind beide dieselbe Person.

1. Öffne <http://localhost:3000>, melde dich als Host an und tippe auf „Neues Spiel“. Schalte „Testmodus“ ein und leg das Spiel an.
2. Öffne dieselbe Adresse im privaten Fenster, gib den Spielcode ein und tritt mit einem neuen Team bei.
3. Wähl als Host unter „Es versteckt sich“ das neue Team und tippe auf „Runde starten“.
4. Im privaten Fenster tippst du auf der Karte eine Haltestelle an und dann auf „Hier verstecken“. Der Kreis ist die Zone.
5. Im Fenster des Hosts tippst du auf die Karte und dann auf „Hierhin gehen“. Das versteckte Team sieht den Punkt wandern.
6. Stell den Zeitraffer auf 60×. Bei Größe S beginnt nach einer halben Minute die Suche, und die gezählte Zeit läuft.
7. Tippe auf „Pause“. In beiden Fenstern stehen alle Uhren still.

Achte darauf, dass das suchende Fenster nirgends verrät, wo sich das andere Team versteckt.

## 2. Neu laden und Neustart

- **Seite neu laden:** Du bist sofort wieder im Spiel.
- **Server neu starten:** Beende ihn mit Strg+C. Oben steht „Keine Verbindung“, die Uhr läuft weiter. Nach `npm start` geht es von selbst weiter, spätestens nach 15 Sekunden.

## 3. Mit echten Handys im WLAN

Öffne das Spiel am Rechner und scanne den QR-Code aus der Lobby. Er enthält schon die WLAN-Adresse deines Rechners.

Handys geben ihren Standort nur über HTTPS heraus, dafür gibt es den Server aus [Etappe 5](etappe-5.md). Ohne ihn setzt ihr den Standort von Hand: auf die Karte tippen, dann auf „Ich bin hier“. Auch das Display bleibt ohne HTTPS nicht von selbst an.

Probiert auch ein Funkloch aus: In der Versteckzeit schaltet die versteckte Person den Flugmodus ein, wählt eine andere Haltestelle und schaltet ihn wieder aus. Die Uhren laufen solange weiter, und die Wahl kommt nachträglich an.

## 4. Mit GPS draußen, ohne eigenen Server

Ein Tunnel von Cloudflare macht deinen Rechner vorübergehend über HTTPS erreichbar. Für einen Abend reicht das, für eine feste Adresse gibt es [Etappe 5](etappe-5.md).

1. [Installier `cloudflared`](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/) und starte es neben der App:

   ```sh
   cloudflared tunnel --url http://localhost:3000
   ```

2. Öffne die angezeigte Adresse, die auf `trycloudflare.com` endet. Melde dich dort an und leg ein Spiel ohne Testmodus an. QR-Code und Links enthalten dann diese Adresse.
3. Strg+C beendet den Tunnel, danach gilt die Adresse nicht mehr.

Solange er läuft, ist die App aus dem Internet erreichbar, und alle Daten gehen über Cloudflare, auch eure Standorte. Der Server selbst löscht sie am Ende der Runde, spätestens nach 24 Stunden.

Den Tunnel konnte ich nicht testen, die App hinter einem eigenen HTTPS-Proxy schon.

## 5. iPhone

Tritt in Safari bei. Die Lobby erklärt, wie das Spiel auf den Home-Bildschirm kommt. **Diese Punkte kann ich ohne echtes Gerät nicht prüfen. Sag mir bitte, was klappt:**

- Das neue Symbol öffnet das Spiel, und du bist gleich wieder dieselbe Person.
- Mit HTTPS fragt die App nach dem Standort und bekommt ihn.
- Mit HTTPS bleibt das Display während der Runde an, ab iOS 18.4.
- Was öffnet sich, wenn du den QR-Code danach noch einmal scannst, Safari oder die App?

## Wenn etwas nicht klappt

| Problem | Abhilfe |
|---|---|
| Das Handy erreicht die Adresse nicht | Beide Geräte müssen im selben WLAN sein, nicht im Gastnetz. Fragt die Firewall am Rechner nach Node.js, erlaub den Zugriff. |
| Beide Fenster zeigen dieselbe Person | Nimm für das zweite ein privates Fenster oder einen anderen Browser. |
| Kein Standort trotz HTTPS | Erlaub ihn in den Einstellungen des Browsers für diese Seite. Unter der Erde hilft „Ich bin an einer Haltestelle“. |
| Jemand hat seinen Zugang verloren | Mit dem Spielcode unter anderem Namen neu beitreten. Der Host entfernt den alten Eintrag unter „Teams“. |
