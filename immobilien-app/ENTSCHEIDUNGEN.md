# Entscheidungen Immobilien-App

Verbindlich beschlossen. Nicht Beschlossenes steht in `STATUS.md` unter „Noch offen“.

| Datum | Entscheidung | Warum |
|---|---|---|
| vor Bau | Eigene Website mit Login auf eigenem EU-Server, keine Zwei-Faktor-Anmeldung | Alle Geräte sehen dieselben Daten |
| vor Bau | KI macht beim Beleg-Scan nur Vorschläge, gebucht wird erst nach „Stimmt“ | Genauigkeit hat Vorrang |
| vor Bau | Kontoauszug-Import als CSV oder CAMT, ohne KI | Zuverlässig und nachprüfbar |
| vor Bau | Eigentumsform allein, gemeinsam oder GbR; GmbH nur Hinweis | GmbH gehört nicht in die Anlage V |
| vor Bau | Nebenkostenabrechnung später als eigenes Modul | Umfang begrenzen |
| 28.11.2026 | Etappe 1 (Prototyp mit Beispieldaten) abgeschlossen und vom Nutzer freigegeben („Passt so, weiter“) | – |
| 28.11.2026 | ~~Echter Betrieb kommt in ein eigenes privates Repo~~ – am selben Tag zurückgenommen, siehe unten | – |
| 28.11.2026 | Erste Anlage-V-Auswertung für **Steuerjahr 2025** | Letztes abgeschlossenes Jahr |
| 28.11.2026 | Bank: **Sparkasse** – Import zuerst für Sparkassen-Formate (CSV-CAMT, CAMT.053) | Dort laufen Mieten und Ausgaben |
| 28.11.2026 | **Kein eigenes Repo.** Die App bleibt im Ordner `immobilien-app/` im Repo `jos-und-ju` (der Name „Tatta“ entfällt damit) | Entscheidung von Ju. Die App ist allein Jus Projekt, Jos ist nicht beteiligt (liegt nur im selben Repo). Echte Finanzdaten, Datenbank, Belege und Schlüssel kommen nie ins Repo. |
| 28.11.2026 | Server-Technik: Node.js, SQLite, Login mit Argon2-Hash und Sperre nach 5 Fehlversuchen, Caddy für HTTPS, Docker auf Hetzner Cloud (Deutschland), tägliches Backup | Gleiche Sprache wie der Prototyp, einfach, günstig, EU |
