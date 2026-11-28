# Immobilien-App (Einnahmen/Ausgaben → Anlage V)

**Projekt von Ju (GitHub `jummp7`).** Gehört nicht zu den gemeinsamen Spielen – Jos ist nicht beteiligt. Der Ordner liegt nur im selben Repo. Bitte hier nichts ändern, ohne Ju zu fragen.

Web-App für PC und Handy: Einnahmen und Ausgaben vermieteter Objekte erfassen und daraus eine druckfertige Anlage-V-Auswertung erzeugen. Keine Übermittlung ans Finanzamt, keine Steuerberatung.

- **Anforderungen:** `startnachricht-bau-chat.md` (ausführlich) und `startprompt-neuer-chat.md`
- **Stand und nächste Schritte:** `STATUS.md`
- **Oberfläche:** `prototype/` – läuft als Prototyp (Daten im Browser) oder über den Server.
- **Server (Etappe 2):** `server/` – Login, Datenbank, Sparkassen-Import, Zuordnung. Siehe `server/README.md`.
- **Eigenen Server einrichten:** `ANLEITUNG-SERVER.md` (Docker + Caddy/HTTPS + Backup)
- **Entscheidungen:** `ENTSCHEIDUNGEN.md`

## Prototyp lokal öffnen
`prototype/index.html` im Browser öffnen (Doppelklick genügt). Kein Server, keine Installation.
Änderungen bleiben nur im eigenen Browser gespeichert.

## Wichtig
Nie echte Finanzdaten, Kontoauszüge oder Belege in dieses Repo legen.
