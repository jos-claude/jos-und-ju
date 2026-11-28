// Beispieldaten für den Prototyp. Alles erfunden – keine echten Personen, Adressen oder Beträge.
// Beträge in Cent (Ganzzahlen), damit keine Rundungsfehler entstehen.
// status: "confirmed" = bestätigt (zählt in Summen), "open" = offen (zählt nicht).

window.SAMPLE_DATA = {
  taxYear: 2025,
  properties: [
    {
      id: "p1",
      name: "Wohnung Lindenweg",
      street: "Lindenweg 12",
      zip: "12345",
      city: "Musterstadt",
      kind: "apartment",          // apartment | house | multi_family
      ownership: "sole",          // sole | joint | gbr
      ownershipShare: 100,         // eigener Anteil in Prozent
      acquisition: "purchase",    // purchase | inheritance | gift
      buildingAge: "old",         // old (Altbau) | new (Neubau)
      usage: "rented",            // rented | partly_rented
      afa: {
        purchaseDate: "2019-04-01",
        purchasePrice: 21000000,
        incidentalCosts: 1890000,
        buildYear: 1965,
        landSharePercent: 25,
        landShareSource: "estimate" // estimate | appraisal | contract
      },
      loans: [
        { bank: "Beispielbank", number: "XXXX-1001", interestManual: false }
      ],
      bookings: [
        b("2025-01-03", 75000, "rent", "Mieter A. Beispiel", "Miete Januar", "confirmed"),
        b("2025-02-03", 75000, "rent", "Mieter A. Beispiel", "Miete Februar", "confirmed"),
        b("2025-03-03", 75000, "rent", "Mieter A. Beispiel", "Miete März", "confirmed"),
        b("2025-01-15", -42000, "loan_interest", "Beispielbank", "Darlehen Zinsanteil Q1", "confirmed"),
        b("2025-02-20", -18450, "repairs", "Sanitär Muster GmbH", "Reparatur Wasserhahn", "confirmed"),
        b("2025-03-10", -6200, "utilities", "Stadtwerke Musterstadt", "Strom Treppenhaus", "open"),
        b("2025-03-28", -31000, "administration", "Hausverwaltung Beispiel", "Hausgeld Q1 (nicht umlagefähig)", "open")
      ]
    },
    {
      id: "p2",
      name: "Haus am Bach",
      street: "Bachstraße 3",
      zip: "54321",
      city: "Beispieldorf",
      kind: "house",
      ownership: "joint",
      ownershipShare: 50,
      acquisition: "inheritance",
      buildingAge: "old",
      usage: "rented",
      afa: {
        purchaseDate: "2021-09-15",
        purchasePrice: 0,
        incidentalCosts: 0,
        buildYear: 1932,
        landSharePercent: 30,
        landShareSource: "estimate"
      },
      loans: [],
      bookings: [
        b("2025-01-01", 110000, "rent", "Familie Muster", "Miete Januar", "confirmed"),
        b("2025-02-01", 110000, "rent", "Familie Muster", "Miete Februar", "confirmed"),
        b("2025-03-01", 110000, "rent", "Familie Muster", "Miete März", "open"),
        b("2025-01-20", -29870, "insurance", "Versicherung Beispiel AG", "Wohngebäudeversicherung 2025", "confirmed"),
        b("2025-02-14", -48500, "property_tax", "Gemeinde Beispieldorf", "Grundsteuer 2025", "confirmed"),
        b("2025-03-05", -126000, "repairs", "Dachdecker Muster", "Dachrinne erneuert", "open")
      ]
    },
    {
      id: "p3",
      name: "Mehrfamilienhaus Ring",
      street: "Am Ring 40",
      zip: "67890",
      city: "Beispielheim",
      kind: "multi_family",
      ownership: "gbr",
      ownershipShare: 33,
      acquisition: "purchase",
      buildingAge: "new",
      usage: "rented",
      afa: {
        purchaseDate: "2023-07-01",
        purchasePrice: 89000000,
        incidentalCosts: 8010000,
        buildYear: 2023,
        landSharePercent: 20,
        landShareSource: "contract"
      },
      loans: [
        { bank: "Musterkasse", number: "XXXX-2002", interestManual: true },
        { bank: "Förderbank Beispiel", number: "XXXX-2003", interestManual: false }
      ],
      bookings: [
        b("2025-01-02", 98000, "rent", "Wohnung 1", "Miete Januar", "confirmed"),
        b("2025-01-02", 87000, "rent", "Wohnung 2", "Miete Januar", "confirmed"),
        b("2025-01-02", 105000, "rent", "Wohnung 3", "Miete Januar", "confirmed"),
        b("2025-01-02", 45000, "operating_costs", "Wohnung 1–3", "Nebenkosten-Vorauszahlung Januar", "confirmed"),
        b("2025-01-30", -210000, "loan_interest", "Musterkasse", "Zinsanteil Januar (manuell eingetragen)", "confirmed"),
        b("2025-01-30", -150000, "loan_repayment", "Musterkasse", "Tilgung Januar (nicht absetzbar)", "confirmed"),
        b("2025-02-11", -38900, "maintenance", "Gartenbau Beispiel", "Gartenpflege", "confirmed"),
        b("2025-02-25", -9990, "utilities", "Wasserwerk Beispielheim", "Wasser Abschlag", "open")
      ]
    }
  ]
};

function b(date, amount, category, counterparty, text, status) {
  b.n = (b.n || 0) + 1;
  return { id: "b" + b.n, date, amount, category, counterparty, text, status, source: "Beispieldaten" };
}
