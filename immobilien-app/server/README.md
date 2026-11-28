# Server der Immobilien-App

Node.js + Express + SQLite. Liefert die Oberfläche aus `../prototype/` und die API unter `/api`.

Mit Login (Argon2-Hash, Sperre nach 5 Fehlversuchen für 15 Minuten, Sitzungs-Cookie `HttpOnly; SameSite=Strict; Secure`).
Noch nicht im Internet betreiben, bevor HTTPS (Caddy) und Backup eingerichtet sind (Etappe 2, Schritt 6).

## Lokal starten
```bash
cd immobilien-app/server
npm install
npm run user -- anlegen anna          # Benutzer anlegen, Passwort wird verdeckt abgefragt (mind. 12 Zeichen)
SECURE_COOKIES=false npm start -- --seed   # lokal ohne HTTPS; --seed spielt einmalig die Beispieldaten ein
```
Dann im Browser: http://127.0.0.1:3000

Passwort ändern (meldet alle Geräte ab): `npm run user -- passwort anna`

## Betrieb auf dem eigenen Server
Siehe `../ANLEITUNG-SERVER.md` (Docker, Caddy für HTTPS, Backup per `node src/backup.js`).

## Tests
```bash
npm test
```

## Einstellungen (Umgebungsvariablen)
| Name | Standard | Bedeutung |
|---|---|---|
| `PORT` | 3000 | Port |
| `HOST` | 127.0.0.1 | Nur lokal erreichbar (auf dem Server liegt Caddy davor) |
| `DB_PATH` | `server/data/immo.db` | Datenbank-Datei (liegt nie im Repo, siehe `.gitignore`) |
| `ORIGINALS_DIR` | `server/data/originals` | Unveränderte Originaldateien (Kontoauszüge), Dateiname = SHA-256 |
| `SECURE_COOKIES` | true | Nur für lokale Tests ohne HTTPS auf `false` setzen |

## API
Alle Adressen außer Login/Logout/me brauchen eine Anmeldung. Ändernde Anfragen von fremden Seiten (anderer `Origin`) werden abgelehnt.

| Methode | Pfad | Zweck |
|---|---|---|
| POST | `/api/login` | Anmelden (`username`, `password`) |
| POST | `/api/logout` | Abmelden |
| GET | `/api/me` | Angemeldeter Benutzer |
| POST | `/api/import` | Kontoauszug hochladen (Rohdaten, Dateiname im Kopf `X-Filename`) |
| GET | `/api/imports` | Bisherige Importe |
| GET | `/api/transactions?status=unassigned` | Umsätze (noch nicht zugeordnet / zugeordnet / ignoriert) |
| GET | `/api/state` | Alle Objekte mit Buchungen, Darlehen und Bestätigungs-Protokoll |
| POST | `/api/properties` | Objekt aus dem Assistenten anlegen (wird auf dem Server geprüft) |
| POST | `/api/bookings/:id/confirm` | Buchung bestätigen („Stimmt“), wird protokolliert |

## Kontoauszug-Import (Sparkasse)
- **CSV-CAMT V2/V8 und CSV-MT940**: Spalten werden über die Überschriften erkannt. Zeichensatz UTF-8 oder Windows-1252. Vorgemerkte Umsätze („Umsatz vorgemerkt“) werden übersprungen. CSV enthält keinen Saldo, daher keine Saldo-Prüfung.
- **CAMT.053 (XML)**: Nur gebuchte Umsätze (`BOOK`). **Saldo-Prüfung**: Anfangssaldo + Umsätze muss den Endsaldo ergeben, sonst wird der ganze Auszug abgelehnt. ZIP bitte vorher entpacken. CAMT.052 wird abgelehnt.
- **Doppelte**: Gleiche Datei wird abgelehnt. Überlappende Zeiträume: gleiche Umsätze (Konto, Tag, Betrag, Gegenkonto, Name, Zweck, Referenz) werden übersprungen; echte Wiederholungen in einer Datei werden durchgezählt und bleiben erhalten.
- **Original**: Jede Datei wird unverändert unter ihrer SHA-256-Prüfsumme gespeichert, bevor etwas in die Datenbank kommt.
- **Wichtig**: Nach öffentlicher Formatbeschreibung gebaut und mit erfundenen Dateien getestet (`test/fixtures/`). Muss mit einer echten, anonymisierten Sparkassen-Datei gegengeprüft werden.

## Datenbank
Tabellen: `properties`, `loans`, `bookings` (mit `original` = unveränderte Rohdaten), `bank_transactions` (mit `raw`), `imports`, `users`, `sessions` (nur Hash des Tokens), `audit_log` (jede Änderung), `settings` (Steuerjahr).
