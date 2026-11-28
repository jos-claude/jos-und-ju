# Status Immobilien-App

Stand: 28.11.2026

## Etappe 1: Prototyp mit Beispieldaten

| Schritt | Inhalt | Stand |
|---|---|---|
| 1 | Grundgerüst, Beispieldaten (3 erfundene Objekte), Startseite mit Haus-Symbolen | ✅ fertig |
| 2 | Objektansicht: Einnahmen/Ausgaben, nur bestätigte Buchungen zählen, offene getrennt | ⏳ als Nächstes |
| 3 | Einrichtungs-Assistent (eine Frage pro Bildschirm) inkl. AfA-Abfrage | offen |
| 4 | Online stellen zum Testen auf dem Handy (privater claude.ai-Link) | ✅ Startseite online, wird nach jedem Schritt aktualisiert |

## Link zum Testen
https://claude.ai/artifact/9KHMWGjhKZy7RYyu1GK7Cg (privat, nur für den Besitzer sichtbar)

Zum Veröffentlichen: `index.html` ohne `<!doctype>`, `<html>`, `<head>`, `<body>` und ohne die Meta-Zeilen für Zeichensatz und Viewport, plus `style.css`, `app.js` und `sample-data.js` als zusätzliche Dateien.

## Technik (Etappe 1)
- `prototype/`: HTML, CSS, JavaScript ohne Build und ohne Server.
- Beträge in Cent als Ganzzahl. Buchungsstatus `confirmed` (bestätigt) oder `open` (offen).
- Daten nur im Browser (localStorage), sonst Beispieldaten aus `sample-data.js`.
- Ab Etappe 2 kommen Server, Login und Datenbank dazu; die Oberfläche wird weiterverwendet.

## Annahmen (vom Nutzer nicht ausdrücklich bestätigt)
- Code liegt im Ordner `immobilien-app/` im Repo `jos-und-ju` (Branch `claude/sleepy-dirac-hjr2nn`). Für den echten Betrieb ist ein eigenes, privates Repo sauberer.
- Handy-Test über einen privaten claude.ai-Link.

## Noch offen (Nutzer entscheidet, nicht selbst festlegen)
- PDF-Kontoauszug mit KI als Zusatzoption (Vorschlag: ja, mit Saldo-Prüfung)
- KI-Anbieter für Belege: OpenAI oder Anthropic (Vorschlag: austauschbar)
- Steuerjahr der ersten Auswertung, Altdaten-Import, Anzahl Objekte, Bank
- Anonymisierte Beispieldatei für den Bank-Import (für Etappe 2)
