# Server der Immobilien-App

Node.js + Express + SQLite. Liefert die Oberfläche aus `../prototype/` und die API unter `/api`.

**Noch ohne Login** (kommt in Etappe 2, Schritt 2). Deshalb nur lokal und nur mit Beispieldaten starten.

## Lokal starten
```bash
cd immobilien-app/server
npm install
npm start -- --seed     # beim ersten Mal: Beispieldaten einspielen
```
Dann im Browser: http://127.0.0.1:3000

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

## API (Stand Schritt 1)
| Methode | Pfad | Zweck |
|---|---|---|
| GET | `/api/state` | Alle Objekte mit Buchungen, Darlehen und Bestätigungs-Protokoll |
| POST | `/api/properties` | Objekt aus dem Assistenten anlegen (wird auf dem Server geprüft) |
| POST | `/api/bookings/:id/confirm` | Buchung bestätigen („Stimmt“), wird protokolliert |

## Datenbank
Tabellen: `properties`, `loans`, `bookings` (mit `original` = unveränderte Rohdaten), `audit_log` (jede Änderung), `settings` (Steuerjahr).
