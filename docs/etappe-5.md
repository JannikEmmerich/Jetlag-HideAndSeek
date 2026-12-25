# Etappe 5: Eigener Server mit HTTPS

Danach läuft die App unter eurer eigenen Adresse, und die Handys geben ihren Standort heraus. Dafür gibt es zwei Wege:

| | A: Caddy | B: Tunnel über Cloudflare |
|---|---|---|
| Du brauchst | einen Mietserver und eine Domain | eine Domain bei Cloudflare. Statt eines Mietservers reicht auch ein Rechner zu Hause |
| Offene Ports | 80 und 443 | keine |
| Wer mitlesen könnte | niemand unterwegs | Cloudflare, auch Standorte und Fotos. Die Verschlüsselung der Handys endet dort |
| Was ich testen konnte | alles außer dem echten Zertifikat | alles bis auf die Strecke über Cloudflare |

Mietest du einen Server, nimm Caddy. Der Tunnel lohnt sich, wenn die App zu Hause laufen soll. Wechseln kannst du später jederzeit. Docker Desktop und Server mit ARM-Prozessor müssten auch gehen, ausprobieren konnte ich beides nicht.

Willst du nur einmal kurz mit echten Handys testen, reicht der [schnelle Tunnel aus Etappe 2](etappe-2.md#4-mit-gps-draußen-ohne-eigenen-server), ohne Server und Domain.

## 1. Server vorbereiten

**Zu Hause** entfällt dieser Schritt. Du brauchst nur [Docker Desktop](https://docs.docker.com/get-started/get-docker/) und den Ordner, in dem die App schon läuft, samt deiner `.env`. Der Rechner darf während des Spiels nicht einschlafen.

1. Miete einen kleinen Server mit Debian 13 oder Ubuntu 26.04. Ein Kern, 2 GB Arbeitsspeicher und 10 GB freier Platz reichen, auch für ganz Baden-Württemberg. Hinterleg beim Bestellen deinen SSH-Schlüssel. Backups und Snapshots des Anbieters lass aus, darin würden Standorte länger als 24 Stunden liegen. [Sichern](#sichern) geht anders.
2. Melde dich mit `ssh root@SERVER` an und installier Docker:

   ```sh
   apt update
   apt install -y curl git nano unattended-upgrades
   curl -fsSL https://get.docker.com | sh
   ```

3. Das Repository ist privat. Leg deshalb einen Schlüssel an, mit dem der Server es lesen darf:

   ```sh
   ssh-keygen -t ed25519 -N '' -f ~/.ssh/id_ed25519
   cat ~/.ssh/id_ed25519.pub
   ```

   Die ausgegebene Zeile kommt auf GitHub ins Repository, unter „Settings“, „Deploy keys“, „Add deploy key“. „Allow write access“ bleibt aus.
4. Hol die App:

   ```sh
   git clone git@github.com:JannikEmmerich/Jetlag-HideAndSeek.git spiel
   cd spiel
   ```

5. Leg die Einstellungen an und öffne sie:

   ```sh
   cp .env.example .env
   nano .env
   ```

   Trag ein langes Passwort ein, denn die Seite steht im Internet. Die Ortssuche schaltest du ein wie am Rechner.

## 2. Ins Netz

### Weg A: Caddy

1. Leg bei deinem Domain-Anbieter einen A-Eintrag an, zum Beispiel `spiel.example.org`, der auf die IPv4-Adresse des Servers zeigt.
2. Hat dein Anbieter eine Firewall, öffne dort 22, 80 und 443.
3. Ergänze in `.env`:

   ```
   HTTPS_WEG=caddy
   DOMAIN=spiel.example.org
   ```

4. Starte die App. Beim ersten Mal dauert das ein, zwei Minuten.

   ```sh
   docker compose up -d
   ```

5. Öffne `https://spiel.example.org`. Das Zertifikat holt Caddy in den ersten Sekunden und erneuert es von selbst.

### Weg B: Tunnel über Cloudflare

1. Deine Domain muss bei Cloudflare liegen. Kauf sie dort oder [zieh sie um](https://developers.cloudflare.com/fundamentals/manage-domains/add-site/). Der kostenlose Tarif reicht.
2. Öffne im [Dashboard](https://dash.cloudflare.com/) „Networking“, „Tunnels“, „Create Tunnel“ und gib ihm einen Namen. Danach zeigt Cloudflare Befehle zum Installieren. Davon brauchst du nur das Token, die lange Zeichenkette, die mit `eyJ` beginnt.
3. Ergänze in `.env`:

   ```
   HTTPS_WEG=cloudflare
   TUNNEL_TOKEN=eyJ…
   ```

   Behandle das Token wie ein Passwort. Wer es hat, kann sich als euer Server ausgeben.
4. Starte die App. Beim ersten Mal dauert das ein, zwei Minuten, danach steht der Tunnel bei Cloudflare auf „Healthy“.

   ```sh
   docker compose up -d
   ```

5. Öffne den Tunnel bei Cloudflare und wähl „Routes“, „Add route“, „Published application“. Als Hostname nimmst du zum Beispiel `spiel` und deine Domain, als „Service URL“ genau `http://app:3000`.
6. Öffne die neue Adresse mit `https://` davor.

## 3. Gebiete mitnehmen

Unter der neuen Adresse fängt die App leer an. Deine fertigen Gebiete nimmst du mit: Öffne in der bisherigen App ein Gebiet und tippe ganz unten auf „Gebietsdatei sichern“. In der neuen meldest du dich als Host an und tippst auf „Gebietsdatei hochladen“. Deine Änderungen sind dabei.

Neue Gebiete legst du an wie bisher. Manche Overpass-Server sperren Mietserver, dann kopierst du einen OSM-Auszug hinein. Er steht beim Anlegen eines Gebiets zur Wahl.

```sh
docker compose cp baden-wuerttemberg-latest.osm.pbf app:/app/daten/auszuege/
```

## 4. Mit echten Handys draußen

Leg ein Spiel ohne Testmodus an und spielt eine kurze Runde in der Nachbarschaft, mit 5 Minuten Versteckzeit. **Diese Punkte kann ich nicht prüfen. Sag mir bitte, was nicht klappt, und mit welchem Handy:**

- [ ] **Beitritt:** Der QR-Code öffnet das Spiel. Auf dem iPhone kommt es auf den Home-Bildschirm, und dort bist du gleich wieder dieselbe Person.
- [ ] **GPS:** Der Punkt „Du“ steht richtig und wandert mit. Auf dem anderen Handy steht bei dir „gerade eben“.
- [ ] **Wach bleiben:** Leg das Handy fünf Minuten hin, ohne es zu berühren. Das Display bleibt an.
- [ ] **Push:** Sperr das Handy und lass dir eine Frage stellen. Die Nachricht kommt an, und ein Tipp darauf öffnet das Spiel.
- [ ] **Foto:** Stell eine Foto-Frage und beantworte sie mit der Kamera.
- [ ] **Funkloch:** Schalte den Flugmodus ein, beantworte eine Frage und schalte ihn wieder aus. Die Antwort kommt nach, die Uhr stimmt.
- [ ] **App schließen:** Öffne sie wieder. Du bist sofort zurück im Spiel.
- [ ] **Akku:** Wie viel Prozent kostet eine Stunde mit offener App?

## 5. Im Betrieb

Alle Befehle gelten im Ordner `spiel`.

| Vorhaben | Befehl |
|---|---|
| Änderungen in `.env` oder `config/` übernehmen | `docker compose up -d --build` |
| Zwischen Caddy und Tunnel wechseln | `HTTPS_WEG` ändern, dann `docker compose up -d --remove-orphans` |
| Nachsehen, ob alles läuft | `docker compose ps` |
| Meldungen lesen | `docker compose logs` |
| Anhalten und wieder starten | `docker compose stop` und `docker compose start` |

Nach einem Neustart des Servers startet die App von selbst. Eine laufende Runde geht dann weiter, auch die Uhren.

### Aktualisieren

```sh
git pull
docker compose up -d --build --pull always
docker image prune -f
docker builder prune -f
```

Das bringt die App, Node.js, Caddy und den Tunnel auf den neuesten Stand und löscht danach, was vom alten übrig ist. Den Rest des Servers aktualisierst du mit `apt update && apt upgrade -y`, am besten einmal im Monat.

### Sichern

```sh
docker compose exec -T app npm run -s sichern > sicherung.db
```

Hol die Datei danach auf deinen Rechner, dort mit `scp root@SERVER:spiel/sicherung.db .`

Darin stecken die Gebiete mit allen Änderungen und die Ergebnisse früherer Spiele. Laufende Spiele fehlen mit Absicht, sonst blieben Standorte länger als 24 Stunden liegen.

### Wiederherstellen oder umziehen

Bring die Datei mit `scp sicherung.db root@SERVER:spiel/` auf den Server, auf dem die App schon läuft. Dort:

```sh
docker compose exec -T app npm run -s wiederherstellen < sicherung.db
```

Das ergänzt, was fehlt. Was schon da ist, bleibt unverändert.

Nimm für beide Befehle unter Windows die Eingabeaufforderung. PowerShell beschädigt die Datei.

### Alles löschen

`docker compose down -v` löscht Gebiete, Spiele und Ergebnisse endgültig. Ohne `-v` bleiben sie erhalten.

## Wenn etwas nicht klappt

| Problem | Abhilfe |
|---|---|
| „fehlt in der Datei .env“ | Davor steht, welcher Wert fehlt. Vor der Zeile darf kein `#` mehr stehen. |
| „no such file or directory“ mit `https/` davor | In `HTTPS_WEG` ist ein Tippfehler. Es gibt `caddy` und `cloudflare`. |
| „container spiel-app-1 is unhealthy“ | `docker compose logs app` nennt den Grund, zum Beispiel ein zu kurzes Passwort oder einen Fehler in `config/`. |
| A: Die Seite lädt nicht oder gilt als unsicher | Zeigt der A-Eintrag schon auf den Server? Das kann eine Stunde dauern. Sind 80 und 443 offen? `docker compose logs caddy` nennt den Grund. |
| A: Die Domain liegt bei Cloudflare | Stell den A-Eintrag dort auf „DNS only“, die graue Wolke. |
| B: „Error 1033“ | Der Tunnel läuft nicht. `docker compose logs cloudflared` zeigt, ob das Token stimmt. Nach außen muss Port 7844 offen sein. |
| B: „502 Bad Gateway“ | Bei Cloudflare steht die falsche „Service URL“. Es muss `http://app:3000` sein. |
| B: Es gibt schon einen Eintrag mit diesem Namen | Lösch ihn bei Cloudflare unter „DNS“ und leg die Route noch einmal an. |
| B: Die Seite lädt, aber die App meldet Fehler | Schalte bei Cloudflare den „Bot Fight Mode“ aus, falls er für die Domain an ist. |
| Kein Standort | Erlaub ihn in den Einstellungen des Browsers für diese Seite, und dem Browser in den Einstellungen des Handys. |
| `git pull` bricht ab, weil Änderungen verloren gingen | Du hast auf dem Server etwas in `config/` geändert. Leg es mit `git stash` beiseite und hol es nach dem `git pull` mit `git stash pop` zurück. |
| Passwort vergessen | Trag in `.env` ein neues ein und starte `docker compose up -d`. Wer als Host angemeldet war, meldet sich neu an. |
