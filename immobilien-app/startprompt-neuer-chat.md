# Startprompt für den neuen Chat (zum Kopieren)

---

Hallo! Wir wollen zusammen eine Web-App bauen, die Einnahmen und Ausgaben von vermieteten Immobilien erfasst und daraus eine fast fertige **Anlage V** für das Finanzamt erzeugt. Die Anforderungen wurden in einem vorherigen Chat ausführlich besprochen. Hier ist der Stand. Bitte lies alles, bevor du anfängst, und fang dann nur mit **Etappe 1** an.

Die ausführliche Fassung steht im Repo `jos-und-ju` unter `immobilien-app/startnachricht-bau-chat.md`. Bitte lies sie zuerst. Wenn dort etwas anderes steht als hier, gilt diese Nachricht, weil sie neuer ist.

## Ziel
- Eine Web-App für **PC und Handy**, mit Haus-Symbolen auf der Startseite (Name, Straße, Ort). Ein Klick auf ein Haus zeigt dessen Einnahmen und Ausgaben.
- Ausgaben (Handwerker, Strom, Versorger usw.) und Mieteinnahmen kommen aus **Kontoauszügen** und werden dem Objekt zugeordnet.
- Papierrechnungen werden zusätzlich **eingescannt** und den Objekten zugeordnet. Die KI hilft beim Auslesen.
- Am Ende steht eine druckfertige **Anlage-V-Auswertung als PDF** für die Übernahme in ELSTER. Keine direkte Übermittlung ans Finanzamt.

## Bedienung
Klassische Farben, sehr einfach, **große Symbole und große Schrift**, wenig Information pro Bildschirm, nur Deutsch. Ein Einrichtungs-Assistent fragt Schritt für Schritt mit einer Frage pro Bildschirm und kurzen Erklärtexten an jedem Feld.

## Entschieden
- Eigene Website mit Login auf eigenem Server in der EU, damit alle Geräte dieselben Daten sehen.
- **Keine Zwei-Faktor-Anmeldung.** Trotzdem: Passwörter nur als Hash, HTTPS, Sperre nach Fehlversuchen, tägliche Backups.
- **Die KI macht beim Scannen nur Vorschläge.** Gebucht wird erst nach Bestätigung durch den Nutzer. Genauigkeit hat Vorrang, damit Statistiken und das Dokument nicht verfälscht werden.
- Kontoauszug-Import als **CSV oder CAMT**, ohne KI.
- Eigentumsform: allein, gemeinsam oder GbR. Eine GmbH wird nicht unterstützt (nur Hinweis).
- Der Objekt-Assistent fragt Anzahl, Art, Eigentumsform, Kauf/Erbe/Schenkung, Alt-/Neubau, Nutzung, Finanzierung und AfA-Daten ab (Kaufdatum, Kaufpreis, Nebenkosten, Baujahr, Aufteilung Grund und Boden zu Gebäude).
- Darlehen: Nur der **Zinsanteil** ist absetzbar. Die Raten werden zugeordnet, Zins und Tilgung können auch manuell eingetragen werden.
- Die Nebenkostenabrechnung ist ein späteres, eigenes Modul und wird jetzt nicht eingeplant.

## Genauigkeit beim Einlesen (sehr wichtig)
1. Original und Auslesung nebeneinander anzeigen. Gebucht wird erst nach „Stimmt“.
2. Automatische Rechenproben (Netto + MwSt = Brutto, Datum plausibel, Vergleich mit früheren Belegen). Auffälliges wird rot markiert.
3. Unsichere Felder gelb markieren, sie müssen aktiv bestätigt werden.
4. Doppelte Belege erkennen.
5. Belege mit dem Kontoauszug abgleichen. Abweichungen und Belege ohne Zahlung kommen in eine Prüfliste.
6. PDF-Kontoauszug (falls umgesetzt): Anfangssaldo + Buchungen muss den Endsaldo ergeben, sonst wird abgelehnt.
7. Das Original bleibt unverändert gespeichert, jede Änderung wird protokolliert.
8. Nur bestätigte Buchungen zählen in Statistik und Anlage V. Unbestätigte stehen als „offen“ da.
9. In der Anlage V ist bei jeder Zahl der Weg zu den Belegen sichtbar.

## Noch offen (bitte bei Bedarf bei mir nachfragen, nicht selbst entscheiden)
- PDF-Kontoauszug mit KI als Zusatzoption (Vorschlag: ja, mit Saldo-Prüfung).
- KI-Anbieter für die Belege: OpenAI oder Anthropic (Vorschlag: austauschbar bauen). Dafür braucht es eine API mit eigener Abrechnung. Das Chat-Abo reicht nicht. Der Schlüssel liegt nur auf dem Server, mit monatlichem Limit.
- Steuerjahr für die erste Auswertung, Altdaten-Import, Anzahl der Objekte, Bank.
- Für den Bank-Import brauche ich später eine **anonymisierte Beispieldatei** von mir.

## Etappen (bitte nicht alles auf einmal)
1. **Prototyp mit Beispieldaten:** Haus-Startseite, Einrichtungs-Assistent mit AfA-Abfrage, Objektansicht. Noch ohne echten Login, Import und KI. Ich will ihn auf PC und Handy anklicken können.
2. Echter Betrieb nur für uns: Login, CSV/CAMT-Import, Zuordnungsregeln, Prüfliste.
3. Beleg-Scan mit KI und Anlage V als PDF.
4. Öffnung für weitere Nutzer, erst nach Steuer- und Sicherheitsprüfung.

## Hosting und Kosten
- Der Prototyp läuft zuerst lokal. Wenn möglich, bring ihn danach kostenlos online, damit ich ihn auf dem Handy testen kann. **Nur mit Beispieldaten, nie mit echten Finanzdaten.**
- Echter Betrieb braucht einen EU-Server (grob 8 bis 15 € im Monat) und eine Domain (wenige Euro im Jahr). Erkläre mir das Einrichten Schritt für Schritt. Verträge und Zahlung mache ich selbst.

## Grenzen
- Das ist keine Steuerberatung. Ein Steuerberater sollte die Ergebnisse an einem Beispiel prüfen, bevor etwas ans Finanzamt geht.
- Schätzwerte (z. B. Grund-und-Boden-Anteil) immer als „bitte prüfen“ markieren und die Herkunft anzeigen.
- Sag mir ehrlich, wenn etwas nicht sicher ist oder ich etwas selbst tun muss. Bau nichts, was ich nicht bestätigt habe.

Bitte fang mit Etappe 1 an. Frag mich zuerst kurz, falls dir etwas fehlt.
