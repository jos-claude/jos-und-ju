# Anleitung: Eigenen Server einrichten

Diese Anleitung bringt die Immobilien-App auf einen eigenen Server in Deutschland, mit HTTPS, Login und täglichem Backup. Dauer: etwa 1 bis 2 Stunden. Du brauchst einen PC mit Internet. Verträge und Zahlung machst du selbst.

> **Wichtig:** Erst wenn alle Punkte der Checkliste am Ende erledigt sind, echte Daten eingeben.

## Was du brauchst und was es kostet (grob, bitte beim Bestellen prüfen)

| Was | Wo | Kosten |
|---|---|---|
| Server (kleinster Typ reicht) | Hetzner Cloud, Standort Deutschland | ca. 4–6 € im Monat |
| Server-Backups (Hetzner-Funktion) | beim Server zuschalten | ca. 20 % vom Serverpreis |
| Domain (z. B. `immo-meinname.de`) | beliebiger Anbieter, z. B. Hetzner, INWX, IONOS | wenige Euro im Jahr |

---

## Schritt 1: SSH-Schlüssel auf dem PC erzeugen

Damit meldest du dich später ohne Passwort, aber sicher am Server an.

Windows: „PowerShell“ öffnen. Mac: „Terminal“ öffnen. Dann eingeben:

```bash
ssh-keygen -t ed25519
```

Alle Fragen mit Enter bestätigen (ein Passwort für den Schlüssel ist möglich und sicherer). Dann den **öffentlichen** Schlüssel anzeigen:

```bash
cat ~/.ssh/id_ed25519.pub
```

Die ausgegebene Zeile (beginnt mit `ssh-ed25519`) kopieren. Die Datei **ohne** `.pub` niemals weitergeben.

## Schritt 2: Server bei Hetzner bestellen

1. Auf hetzner.com/cloud ein Konto anlegen und ein Projekt erstellen (z. B. „Immobilien“).
2. **Server hinzufügen**:
   - Standort: **Nürnberg** oder **Falkenstein** (Deutschland)
   - Image: **Ubuntu 24.04**
   - Typ: kleinster Typ mit **x86** (Intel/AMD), „Shared vCPU“. 2 vCPU und 2–4 GB RAM reichen.
   - Netzwerk: IPv4 und IPv6 aktiviert lassen
   - SSH-Key: den Schlüssel aus Schritt 1 einfügen
   - **Backups: einschalten**
   - Name: z. B. `immo`
3. Unter **Firewalls** eine Firewall anlegen, eingehend nur erlauben: TCP **22**, TCP **80**, TCP **443** (und UDP 443). Die Firewall dem Server zuweisen.
4. Die **IP-Adresse** des Servers notieren (steht in der Übersicht, z. B. `203.0.113.10`).

## Schritt 3: Domain einrichten

1. Domain bei einem Anbieter kaufen.
2. In der DNS-Verwaltung der Domain einen Eintrag anlegen:
   - Typ **A**, Name `@` (oder ein Unterbereich wie `immo`), Wert: die IPv4-Adresse des Servers
   - optional Typ **AAAA** mit der IPv6-Adresse
3. 10 bis 60 Minuten warten. Prüfen am PC: `ping immo-meinname.de` zeigt die Server-IP.

## Schritt 4: Am Server anmelden und absichern

Am PC (PowerShell/Terminal), IP ersetzen:

```bash
ssh root@203.0.113.10
```

Beim ersten Mal die Frage mit `yes` beantworten. Dann auf dem Server:

```bash
apt update && apt upgrade -y
```

```bash
apt install -y unattended-upgrades && dpkg-reconfigure -plow unattended-upgrades
```

(Bei der Frage „Ja“ wählen. Damit spielt der Server Sicherheitsupdates selbst ein.)

## Schritt 5: Docker installieren

```bash
curl -fsSL https://get.docker.com | sh
```

Prüfen:

```bash
docker compose version
```

## Schritt 6: Programm-Code holen

Der Code liegt im Repo `jos-claude/jos-und-ju` auf dem Branch `claude/sleepy-dirac-hjr2nn`. Zum Herunterladen meldest du dich einmal mit deinem GitHub-Konto (`jummp7`) an:

```bash
apt install -y gh git
```

```bash
gh auth login
```

Antworten: GitHub.com → HTTPS → „Login with a web browser“. Den angezeigten Code auf dem PC unter github.com/login/device eingeben. Dann:

```bash
cd /opt && gh repo clone jos-claude/jos-und-ju -- --branch claude/sleepy-dirac-hjr2nn --depth 1
```

```bash
cd /opt/jos-und-ju/immobilien-app
```

> **Sicherheitshinweis:** Jeder mit Schreibrechten am Repo `jos-und-ju` (also auch Jos) kann Code ändern, der später auf deinem Server mit deinen Finanzdaten läuft. Spiele Updates daher nur ein, wenn du (oder dein Claude) die Änderungen vorher angesehen hast. Langfristig ist ein eigenes privates Repo sicherer.

## Schritt 7: Einstellungen und Start

Domain eintragen (Beispiel ersetzen):

```bash
cp .env.example .env && nano .env
```

In der Datei `DOMAIN=immo-meinname.de` eintragen, speichern mit `Strg+O`, Enter, `Strg+X`.

Datenordner anlegen (gehört dem Benutzer, unter dem die App läuft):

```bash
mkdir -p daten && chown 1000:1000 daten && chmod 700 daten
```

Starten (dauert beim ersten Mal einige Minuten):

```bash
docker compose up -d --build
```

Prüfen, ob beide Teile laufen:

```bash
docker compose ps
```

## Schritt 8: Benutzer anlegen

Für jede Person einen eigenen Benutzer. Das Passwort wird verdeckt abgefragt, mindestens 12 Zeichen:

```bash
docker compose exec app node src/user.js anlegen ju
```

Passwort später ändern (meldet alle Geräte ab):

```bash
docker compose exec app node src/user.js passwort ju
```

## Schritt 9: Testen

1. Am PC und am Handy `https://immo-meinname.de` öffnen. Das Schloss-Symbol muss erscheinen.
2. Mit falschem Passwort anmelden → Fehlermeldung. Mit richtigem → Startseite.
3. Ein Testobjekt mit dem Assistenten anlegen, abmelden, wieder anmelden → Objekt ist noch da.
4. Das Testobjekt kann vorerst nicht gelöscht werden. Wer es sauber will: vor echten Daten die Datenbank leeren (siehe „Neu anfangen“ unten).

## Schritt 10: Tägliches Backup einrichten

```bash
crontab -e
```

(Beim ersten Mal Editor `nano` wählen.) Ganz unten diese Zeile einfügen, speichern:

```
15 3 * * * cd /opt/jos-und-ju/immobilien-app && docker compose exec -T app node src/backup.js >> /var/log/immo-backup.log 2>&1
```

Das macht jede Nacht um 3:15 Uhr eine geprüfte Kopie der Datenbank nach `daten/backups/` (30 Tage aufbewahrt) und sichert neue Originaldateien. Einmal sofort testen:

```bash
docker compose exec -T app node src/backup.js
```

Es muss „Backup OK“ erscheinen.

**Zusätzlich außer Haus sichern:** Die Hetzner-Backups (Schritt 2) sichern den ganzen Server. Ab und zu (z. B. monatlich) eine Kopie auf den eigenen PC holen. Am PC:

```bash
scp -r root@203.0.113.10:/opt/jos-und-ju/immobilien-app/daten/backups ./immo-backups
```

Diese Kopie enthält deine Finanzdaten: auf dem PC sicher aufbewahren.

---

## Updates einspielen

Erst ansehen, was sich geändert hat (siehe Sicherheitshinweis in Schritt 6), dann:

```bash
cd /opt/jos-und-ju/immobilien-app && docker compose exec -T app node src/backup.js && git pull && docker compose up -d --build
```

## Backup zurückspielen

```bash
cd /opt/jos-und-ju/immobilien-app && docker compose stop app
```

```bash
ls daten/backups/
```

Das gewünschte Datum wählen (Beispiel ersetzen):

```bash
cp daten/backups/immo-2026-01-15.db daten/immo.db && rm -f daten/immo.db-wal daten/immo.db-shm && chown 1000:1000 daten/immo.db
```

```bash
docker compose start app
```

## Neu anfangen (alle Daten löschen)

Nur vor dem Start mit echten Daten sinnvoll:

```bash
cd /opt/jos-und-ju/immobilien-app && docker compose down && rm -rf daten/* && docker compose up -d
```

Danach Benutzer neu anlegen (Schritt 8).

## Wenn etwas nicht geht

| Problem | Lösung |
|---|---|
| Seite lädt nicht | `docker compose ps` – laufen `app` und `caddy`? Firewall: Ports 80 und 443 offen? |
| Kein Schloss / Zertifikatsfehler | DNS zeigt noch nicht auf den Server (Schritt 3). `docker compose logs caddy` ansehen. |
| „Interner Fehler“ | `docker compose logs app --tail 50` und die Meldung deinem Claude zeigen (keine Passwörter mitschicken). |
| Ausgesperrt nach Fehlversuchen | 15 Minuten warten oder Passwort neu setzen (Schritt 8). |

---

## Checkliste vor echten Daten

- [ ] `https://` mit Schloss funktioniert am PC und am Handy
- [ ] `http://` leitet automatisch auf `https://` um
- [ ] Jede Person hat einen eigenen Benutzer mit starkem Passwort (mind. 12 Zeichen, nirgends sonst benutzt)
- [ ] Backup-Test zeigt „Backup OK“, Cron-Zeile ist eingetragen
- [ ] Hetzner-Backups sind eingeschaltet
- [ ] Sicherheitsupdates laufen automatisch (Schritt 4)
- [ ] Testobjekte entfernt („Neu anfangen“) oder bewusst behalten
- [ ] Mit einer echten, **anonymisierten** Sparkassen-Datei getestet, dass der Import die Umsätze richtig liest

Hinweis: Die App ist keine Steuerberatung. Die Ergebnisse sollte ein Steuerberater an einem Beispiel prüfen, bevor etwas ans Finanzamt geht.
