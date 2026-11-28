# Status Immobilien-App

Stand: 28.11.2026 (Etappe 2 fertig + Bearbeiten/Löschen)

## Etappe 1: Prototyp mit Beispieldaten

| Schritt | Inhalt | Stand |
|---|---|---|
| 1 | Grundgerüst, Beispieldaten (3 erfundene Objekte), Startseite mit Haus-Symbolen | ✅ fertig |
| 2 | Objektansicht: Summen, Einnahmen/Ausgaben nach Kategorie, offene Buchungen mit „Stimmt“ bestätigen (mit Protokoll), Objektdaten, Beispieldaten zurücksetzen | ✅ fertig |
| 3 | Einrichtungs-Assistent (bis 18 Fragen, eine pro Bildschirm, Entwurf bleibt gespeichert), AfA-Berechnung mit sichtbarem Rechenweg und „bitte prüfen“-Hinweisen | ✅ fertig |
| 4 | Online stellen zum Testen auf dem Handy (privater claude.ai-Link) | ✅ Startseite online, wird nach jedem Schritt aktualisiert |

## Etappe 2: Echter Betrieb nur für uns

| Schritt | Inhalt | Stand |
|---|---|---|
| 1 | Server-Grundgerüst (`server/`): Node.js, Express 5, SQLite, API, Protokoll aller Änderungen, Tests | ✅ fertig |
| 2 | Login: Argon2id, Sperre nach 5 Fehlversuchen (15 Min.), IP-Bremse, Sitzungs-Cookie, Schutz gegen fremde Seiten, Benutzer per Konsole anlegen | ✅ fertig |
| 3 | Sparkassen-Import: CSV-CAMT/MT940 und CAMT.053 mit Saldo-Prüfung, Doppelte-Erkennung, Original gespeichert, Import-Seite | ✅ fertig – **mit echter anonymisierter Datei noch gegenprüfen** |
| 4 | Zuordnen von Umsätzen (Haus + Art), Regeln (IBAN / Name / Zweck, Eingang/Ausgang), automatische Anwendung beim Import, widersprüchliche Regeln → keine Automatik, Ignorieren/Zurückholen, Zuordnung lösen (nur solange offen), Darlehensrate beim Bestätigen in Zins + Tilgung aufteilen | ✅ fertig |
| 5 | Prüfliste (`prototype/checks.js`, läuft im Browser und in Tests): widersprüchliche Regeln, nicht zugeordnete Umsätze, offene Buchungen/Raten, Vorzeichen falsch, mögliche Doppelbuchung (±5 Tage), Ausreißer (>3× Median), Buchungen außerhalb des Jahres, Darlehen ohne Zinsen, fehlende/geschätzte AfA-Daten | ✅ fertig |
| 6 | Betrieb: `Dockerfile`, `docker-compose.yml` (App + Caddy/HTTPS), Backup-Skript (geprüfte DB-Kopie, 30 Tage, Originale), `ANLEITUNG-SERVER.md` Schritt für Schritt | ✅ fertig – lokal mit Docker getestet (HTTPS, Umleitung, Login, Secure-Cookie, Backup, Neustart). Auf echtem Hetzner-Server noch nicht ausprobiert. |

Die Oberfläche läuft in zwei Betriebsarten: über den Server (`config.js` vom Server: `IMMO_API = true`, Daten in SQLite) oder als Prototyp-Link (`prototype/config.js`: Daten im Browser).

## Link zum Testen
https://claude.ai/artifact/9KHMWGjhKZy7RYyu1GK7Cg (privat, nur für den Besitzer sichtbar)

Zum Veröffentlichen: `index.html` ohne `<!doctype>`, `<html>`, `<head>`, `<body>` und ohne die Meta-Zeilen für Zeichensatz und Viewport, plus alle `.js`- und `.css`-Dateien aus `prototype/` als zusätzliche Dateien. Der Link zeigt immer den Prototyp-Modus (ohne Server).

## Technik (Etappe 1)
- `prototype/`: HTML, CSS, JavaScript ohne Build und ohne Server.
- Beträge in Cent als Ganzzahl. Buchungsstatus `confirmed` (bestätigt) oder `open` (offen).
- Daten nur im Browser (localStorage), sonst Beispieldaten aus `sample-data.js`.
- AfA (`afa.js`): linear nach § 7 Abs. 4 EStG, Satz nach Baujahr (vor 1925: 2,5 %, 1925–2022: 2 %, ab 2023: 3 %), monatsgenau im Anschaffungsjahr. Bemessung = (Kaufpreis + Nebenkosten) × (1 − Grundanteil). Nicht abgebildet: degressive AfA/Sonder-AfA, Restwert-Grenze, teilweise Eigennutzung, bereits abgeschriebene Jahre bei Erbe/Schenkung – jeweils als „bitte prüfen“ markiert.
- Assistent (`wizard.js`): GmbH wird abgelehnt (nur Hinweis). Bei Erbe/Schenkung werden die Kosten des Vorbesitzers abgefragt.
- Tilgung wird angezeigt, zählt aber nicht als absetzbare Ausgabe. Überschuss wird vorerst ohne AfA gezeigt.
- Ab Etappe 2 kommen Server, Login und Datenbank dazu; die Oberfläche wird weiterverwendet.

## Annahmen (vom Nutzer nicht ausdrücklich bestätigt)
- Code liegt im Ordner `immobilien-app/` im Repo `jos-und-ju` (Branch `claude/sleepy-dirac-hjr2nn`) – so entschieden.
- Handy-Test über einen privaten claude.ai-Link.

## Nachtrag: Bearbeiten, Löschen, Buchungen von Hand (auf Wunsch)
- Objekt bearbeiten: Assistent startet bei der Zusammenfassung, „Ändern“ je Antwort, danach zurück zur Zusammenfassung. Ändert sich die Erwerbsart oder die Quelle des Grundstücksanteils, werden die abhängigen Fragen neu gestellt. Weitere Darlehen (ab dem 2.) bleiben erhalten.
- Objekt löschen: wird ausgeblendet (`deleted_at`), Buchungen ebenso, zugeordnete Kontoumsätze gehen zurück zu „nicht zugeordnet“, Regeln des Objekts werden gelöscht.
- Buchung von Hand (Kachel „Buchung eintragen“): Art, Betrag, Datum, **Bezahlt per Bar oder Überweisung**, Von/An, Beschreibung. Gilt sofort als bestätigt. Herkunft „Von Hand (bar)“ bzw. „Von Hand (Überweisung)“ – Barzahlungen fehlen später beim Abgleich mit dem Kontoauszug nicht fälschlich.
- Buchung bearbeiten/löschen: Bei Buchungen aus dem Kontoauszug sind Datum und Betrag gesperrt; Löschen gibt den Umsatz wieder frei (bei aufgeteilter Rate Zins + Tilgung zusammen).
- Alles mit altem und neuem Wert im Protokoll (`audit_log`). Fehler im Formular löschen die Eingaben nicht.

## Bekannte Grenzen (Etappe 2)
- Sicherheitshinweis: Wer Schreibrechte am Repo `jos-und-ju` hat, kann den Code ändern, der auf dem Server läuft. Updates nur nach Durchsicht einspielen.

## Noch offen (Nutzer entscheidet, nicht selbst festlegen)
- PDF-Kontoauszug mit KI als Zusatzoption (Vorschlag: ja, mit Saldo-Prüfung)
- KI-Anbieter für Belege: OpenAI oder Anthropic (Vorschlag: austauschbar)
- Altdaten-Import, Anzahl Objekte (Steuerjahr 2025 und Bank Sparkasse sind entschieden, siehe ENTSCHEIDUNGEN.md)
- Anonymisierte Beispieldatei für den Bank-Import (für Etappe 2)

## Grobe Planung bis zur fertigen Website (Schätzung)
- Etappe 1: 4 Schritte – alle fertig
- Etappe 2: 6 Schritte – alle fertig (Server + Datenbank, Login, CSV/CAMT-Import, Zuordnungsregeln, Prüfliste, Umzug auf EU-Server)
- Etappe 3: ca. 5 Schritte (Beleg-Upload, KI-Auslesung, Prüfansicht mit Rechenproben, Abgleich mit Kontoauszug, Anlage V als PDF)
- Etappe 4: offen, erst nach Steuer- und Sicherheitsprüfung

## Als Nächstes
Etappe 2 ist gebaut. Nächste Schritte:
1. Nutzer richtet den Server nach `ANLEITUNG-SERVER.md` ein (Verträge/Zahlung selbst).
2. Import mit echter, anonymisierter Sparkassen-Datei gegenprüfen.
3. Danach Etappe 3 (Beleg-Scan mit KI, Anlage V als PDF) – vorher KI-Anbieter entscheiden.

Offene Punkte:
- anonymisierte Sparkassen-Beispieldatei (CSV-CAMT)
- Steuerjahr: entschieden 2025
- Technik für den Server: entschieden (siehe ENTSCHEIDUNGEN.md)
- Repo: bleibt `jos-und-ju`, kein eigenes Repo (entschieden)
