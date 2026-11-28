# Startnachricht für den Bau-Chat: Immobilien-Einnahmen-/Ausgaben-App

Diese Nachricht in einen neuen Chat kopieren. Gebaut wird zuerst nur **Etappe 1**.

---

## Ziel
Eine Web-App (läuft auf PC und Handy), die Einnahmen und Ausgaben von vermieteten Immobilien erfasst, den Objekten zuordnet und am Ende eine fast fertige **Anlage V** als PDF erzeugt, die in ELSTER übernommen werden kann. Keine direkte Übermittlung ans Finanzamt.

## Bedienung
- Startseite mit **Haus-Symbolen** (Name, Straße, Ort). Ein Klick öffnet die Einnahmen und Ausgaben des Objekts.
- Klassische Farben, sehr einfach, **große Symbole und Schrift**, wenig Information pro Bildschirm, nur Deutsch.
- Einrichtungs-Assistent, eine Frage pro Bildschirm, mit kurzen Erklärtexten an jedem Feld.

## Entschieden
- Eigene Website auf eigenem Server (EU) mit Login, damit PC und Handy dieselben Daten sehen.
- **Keine Zwei-Faktor-Anmeldung.**
- Die KI hilft beim Einscannen von Papierrechnungen.
- **Genauigkeit hat Vorrang** (siehe unten): Die KI macht nur Vorschläge, gebucht wird erst nach Bestätigung durch den Nutzer.
- Kontoauszug-Import als **CSV oder CAMT**, ohne KI.
- Eigentumsform: allein, gemeinsam oder GbR. GmbH wird zunächst nicht unterstützt (nur Hinweis).
- Objekt-Assistent fragt ab: Anzahl Objekte, Art, Eigentumsform, Kauf/Erbe/Schenkung, Alt-/Neubau, Finanzierung, AfA-Daten (Kaufdatum, Kaufpreis, Nebenkosten, Baujahr, Aufteilung Grund und Boden zu Gebäude).
- Finanzierung: Darlehen mit Bank und Nummer, die Raten werden zugeordnet, nur der **Zinsanteil** ist absetzbar (auch manuell eintragbar).
- Nebenkostenabrechnung ist ein späteres, eigenes Modul. Jetzt nicht einplanen.

## Genauigkeit beim Einlesen (sehr wichtig)
1. Original und Auslesung nebeneinander. Gebucht wird erst nach „Stimmt“.
2. Automatische Rechenproben: Netto + MwSt = Brutto, Datum plausibel, Vergleich mit früheren Belegen desselben Ausstellers. Auffälliges wird rot markiert.
3. Unsichere Felder werden gelb markiert und müssen aktiv bestätigt werden.
4. Doppelte Belege erkennen.
5. Belege mit Kontoauszug abgleichen. Abweichungen und Belege ohne Zahlung kommen in eine Prüfliste.
6. PDF-Kontoauszug: Anfangssaldo + Buchungen muss den Endsaldo ergeben, sonst wird der Auszug abgelehnt.
7. Original bleibt unverändert gespeichert, jede Änderung wird protokolliert.
8. Nur bestätigte Buchungen zählen in Statistik und Anlage V. Unbestätigte stehen als „offen“ da.
9. In der Anlage V ist bei jeder Zahl der Weg zu den Belegen sichtbar.

## Noch offen (Vorschlag in Klammern, bitte bestätigen)
- PDF-Kontoauszug mit KI als Zusatzoption (Vorschlag: ja, mit Saldo-Prüfung).
- KI-Anbieter für die Belege: OpenAI oder Anthropic (Vorschlag: austauschbar bauen). Der Zugang ist eine API mit eigener Abrechnung, das Chat-Abo reicht nicht. Der Schlüssel liegt nur auf dem Server, mit monatlichem Limit.
- Steuerjahr für die erste Auswertung (Standard: letztes abgeschlossenes Jahr).
- Altdaten-Import (optional).
- Anzahl Objekte, Einheiten und Bank: noch nicht genannt. Beispieldatei (anonymisiert) für den Bank-Import wird gebraucht.

## Etappen
1. **Prototyp mit Beispieldaten:** Haus-Startseite, Einrichtungs-Assistent mit AfA-Abfrage, Objektansicht. Noch ohne echten Login, Import und KI.
2. Echter Betrieb nur für uns: Login, CSV/CAMT-Import mit Zuordnungsregeln, Prüfliste.
3. Beleg-Scan mit KI und Anlage V als PDF.
4. Öffnung für weitere Nutzer, erst nach Steuer- und Sicherheitsprüfung.

## Grenzen
- Keine Steuerberatung. Ergebnisse sollte ein Steuerberater an einem Beispiel gegenprüfen, bevor etwas ans Finanzamt geht.
- Vor dem Betrieb mit echten Finanzdaten: HTTPS, Passwörter nur als Hash, Sperre nach Fehlversuchen, tägliche Backups, Hosting in der EU.
- Schätzwerte (z. B. Grund-und-Boden-Anteil) immer als „bitte prüfen“ markieren und die Herkunft anzeigen.

## Kosten (grobe Schätzung)
- Dauerbetrieb nur für uns: ca. 11 bis 16 € im Monat (Server, Domain, Backup, KI).
- Einmalig: Steuerberater-Prüfung ca. 150 bis 500 €. Sicherheitsprüfung erst, wenn Fremde die App nutzen.
