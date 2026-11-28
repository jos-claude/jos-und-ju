// Prüfliste: sucht Auffälliges in den Daten. Rot = bitte korrigieren, Gelb = bitte prüfen.
// Reine Funktion ohne Seiteneffekte – läuft im Browser und in den Server-Tests.
(function (root) {
  "use strict";

  const INCOME = ["rent", "operating_costs"];
  const DAY = 86400000;

  function norm(s) { return String(s || "").toLowerCase().replace(/\s+/g, " ").trim(); }
  function median(a) { const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }
  function euro(c) { return (c / 100).toLocaleString("de-DE", { style: "currency", currency: "EUR" }); }
  function dateDe(iso) { const [y, m, d] = String(iso).split("-"); return `${d}.${m}.${y}`; }

  // state: { taxYear, properties[], bank?: { unassigned, conflicts } }; Afa: Modul aus afa.js
  function computeChecks(state, Afa) {
    const items = [];
    const add = (level, title, detail, href) => items.push({ level, title, detail, href });
    const year = String(state.taxYear);
    const bank = state.bank || {};

    if (bank.conflicts) add("red", `${bank.conflicts} Umsatz/Umsätze mit widersprüchlichen Regeln`,
      "Mehrere Regeln passen und zeigen auf verschiedene Häuser oder Arten. Bitte von Hand zuordnen oder eine Regel löschen.", "#import");
    if (bank.unassigned) add("yellow", `${bank.unassigned} Kontoumsatz/-umsätze noch keinem Haus zugeordnet`,
      "Solange sie nicht zugeordnet sind, fehlen sie in den Summen.", "#import");

    for (const p of state.properties) {
      const id = p.id;
      const bs = p.bookings || [];

      // Offene Buchungen
      const open = bs.filter(b => b.status === "open");
      const rates = open.filter(b => b.category === "loan_rate").length;
      if (open.length) add("yellow", `${p.name}: ${open.length} offene Buchung(en)`,
        "Zählen erst nach „Stimmt“." + (rates ? ` Davon ${rates} Darlehensrate(n), die noch in Zins und Tilgung aufgeteilt werden müssen.` : ""),
        `#objekt-${id}-offen`);

      // Vorzeichen passt nicht zur Art
      for (const b of bs) {
        const isIncomeCat = INCOME.includes(b.category);
        if ((isIncomeCat && b.amount < 0) || (!isIncomeCat && b.amount > 0)) {
          add("red", `${p.name}: Vorzeichen passt nicht zur Art`,
            `${dateDe(b.date)} „${b.text}“ (${euro(b.amount)}) ist als ${isIncomeCat ? "Einnahme" : "Ausgabe"} eingetragen. Erstattung oder falsche Zuordnung?`,
            `#objekt-${id}${b.status === "open" ? "-offen" : ""}`);
        }
      }

      // Mögliche Doppelbuchung: gleicher Betrag, gleicher Partner, höchstens 5 Tage auseinander
      const seen = new Set();
      for (let i = 0; i < bs.length; i++) {
        for (let j = i + 1; j < bs.length; j++) {
          const a = bs[i], b = bs[j];
          if (a.amount !== b.amount || norm(a.counterparty) !== norm(b.counterparty)) continue;
          if (a.transactionId && a.transactionId === b.transactionId) continue; // aufgeteilte Rate
          if (Math.abs(Date.parse(a.date) - Date.parse(b.date)) > 5 * DAY) continue;
          const key = [a.id, b.id].sort().join("|");
          if (seen.has(key)) continue; seen.add(key);
          add("red", `${p.name}: Mögliche Doppelbuchung`,
            `${euro(a.amount)} an/von „${a.counterparty}“ am ${dateDe(a.date)} und am ${dateDe(b.date)}.`, `#objekt-${id}`);
        }
      }

      // Ungewöhnlich hoher Betrag im Vergleich zu früheren Buchungen desselben Partners und derselben Art
      const groups = {};
      for (const b of bs) { const k = norm(b.counterparty) + "|" + b.category; (groups[k] = groups[k] || []).push(b); }
      for (const list of Object.values(groups)) {
        if (list.length < 3) continue;
        const sorted = [...list].sort((a, b) => a.date.localeCompare(b.date));
        for (let i = 2; i < sorted.length; i++) {
          const prev = sorted.slice(0, i).map(b => Math.abs(b.amount));
          const m = median(prev);
          if (m > 0 && Math.abs(sorted[i].amount) > 3 * m) {
            add("yellow", `${p.name}: Ungewöhnlich hoher Betrag`,
              `${dateDe(sorted[i].date)} „${sorted[i].text}“: ${euro(sorted[i].amount)}, sonst meist etwa ${euro(Math.sign(sorted[i].amount) * m)}.`, `#objekt-${id}`);
          }
        }
      }

      // Buchungen außerhalb des Steuerjahres
      const outside = bs.filter(b => !String(b.date).startsWith(year)).length;
      if (outside) add("yellow", `${p.name}: ${outside} Buchung(en) außerhalb ${year}`,
        `Sie zählen nicht für die Auswertung ${year}.`, `#objekt-${id}`);

      // Darlehen eingetragen, aber keine Zinsen im Jahr
      const interest = bs.some(b => b.category === "loan_interest" && String(b.date).startsWith(year));
      if ((p.loans || []).length && !interest) add("yellow", `${p.name}: Darlehen ohne Zinsen in ${year}`,
        "Es ist ein Darlehen eingetragen, aber keine Zinsen gebucht. Die Zinsen sind absetzbar – bitte nachtragen.", `#objekt-${id}`);

      // AfA
      if (Afa) {
        const r = Afa.calc(p, state.taxYear);
        if (r.missing.length) add("red", `${p.name}: Angaben für die AfA fehlen`, `Es fehlt: ${r.missing.join(", ")}.`, `#objekt-${id}-daten`);
        if (p.afa && p.afa.landShareSource === "estimate") add("yellow", `${p.name}: Grund-und-Boden-Anteil ist geschätzt`,
          "Besser: Wert aus dem Kaufvertrag oder der Arbeitshilfe des Bundesfinanzministeriums.", `#objekt-${id}-daten`);
      }
    }
    // Rot zuerst
    return items.sort((a, b) => (a.level === b.level ? 0 : a.level === "red" ? -1 : 1));
  }

  const api = { computeChecks };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Checks = api;
})(typeof window !== "undefined" ? window : globalThis);
