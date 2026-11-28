// AfA-Berechnung (lineare Gebäude-AfA für Wohnzwecke, § 7 Abs. 4 EStG) – vereinfacht.
// KEINE Steuerberatung. Jedes Ergebnis trägt Hinweise ("checks"), was geprüft werden muss.
// Beträge in Cent.
(function () {
  "use strict";

  // Satz nach Fertigstellungsjahr (Baujahr dient als Näherung für das Fertigstellungsjahr).
  function rateFor(buildYear) {
    if (!buildYear) return null;
    if (buildYear < 1925) return { percent: 2.5, reason: "Fertigstellung vor 1925: 2,5 % pro Jahr (40 Jahre)" };
    if (buildYear <= 2022) return { percent: 2, reason: "Fertigstellung 1925 bis 2022: 2 % pro Jahr (50 Jahre)" };
    return { percent: 3, reason: "Fertigstellung ab 2023: 3 % pro Jahr (33 Jahre)" };
  }

  // p: Objekt mit p.afa = { purchaseDate, purchasePrice, incidentalCosts, buildYear, landSharePercent, landShareSource }
  function calc(p, taxYear) {
    const a = p.afa || {};
    const checks = [];
    const missing = [];
    const unpaid = p.acquisition === "inheritance" || p.acquisition === "gift";

    const cost = (a.purchasePrice || 0) + (a.incidentalCosts || 0);
    if (!a.purchasePrice) missing.push(unpaid ? "Anschaffungskosten des Vorbesitzers" : "Kaufpreis");
    if (!a.purchaseDate) missing.push(unpaid ? "Datum des Übergangs" : "Kaufdatum");
    if (!a.buildYear) missing.push("Baujahr");
    if (a.landSharePercent == null || a.landSharePercent === "") missing.push("Anteil Grund und Boden");

    const rate = rateFor(a.buildYear);
    const landShare = Number(a.landSharePercent) || 0;
    const basis = Math.round(cost * (100 - landShare) / 100);
    const yearly = rate ? Math.round(basis * rate.percent / 100) : 0;

    // Anteil im Steuerjahr: im Jahr der Anschaffung nur ab dem Anschaffungsmonat (monatsgenau).
    let months = 12;
    const start = a.purchaseDate ? new Date(a.purchaseDate + "T00:00:00") : null;
    if (start) {
      const y = start.getFullYear();
      if (y > taxYear) months = 0;
      else if (y === taxYear) months = 12 - start.getMonth();
    }
    const thisYear = Math.round(yearly * months / 12);
    const ownShare = Number(p.ownershipShare) || 100;
    const thisYearOwn = Math.round(yearly * months / 12 * ownShare / 100);

    if (a.landShareSource === "estimate") checks.push("Der Anteil für Grund und Boden ist geschätzt. Besser: Wert aus dem Kaufvertrag oder die Arbeitshilfe des Bundesfinanzministeriums.");
    if (unpaid) checks.push("Bei Erbe oder Schenkung wird die AfA des Vorbesitzers fortgeführt. Bitte bereits abgeschriebene Jahre mit dem Steuerberater klären.");
    if (a.buildYear) checks.push("Das Baujahr wird als Jahr der Fertigstellung angenommen.");
    if (a.buildYear >= 2023) checks.push("Für Neubauten gibt es eventuell Sonderregeln (degressive AfA, Sonder-AfA). Bitte prüfen lassen.");
    if (p.usage === "partly_rented") checks.push("Teilweise selbst genutzt: Nur der vermietete Anteil darf abgeschrieben werden. Das ist hier noch nicht berücksichtigt.");
    if (months > 0 && months < 12) checks.push(`Anschaffung im Steuerjahr: AfA nur für ${months} von 12 Monaten.`);

    return {
      cost, landShare, basis, rate, yearly, months, thisYear, ownShare, thisYearOwn,
      checks, missing, complete: missing.length === 0 && !!rate
    };
  }

  const api = { calc, rateFor };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else window.Afa = api;
})();
