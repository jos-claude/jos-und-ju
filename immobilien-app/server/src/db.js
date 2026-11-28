// Datenbank (SQLite). Beträge immer in Cent (Ganzzahl).
// Jede Änderung wird im audit_log festgehalten. Originaldaten (z. B. aus dem Import) bleiben in
// bookings.original unverändert gespeichert.
"use strict";

const Database = require("better-sqlite3");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const SCHEMA = `
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS properties (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  street TEXT NOT NULL,
  zip TEXT NOT NULL,
  city TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('apartment','house','multi_family')),
  ownership TEXT NOT NULL CHECK (ownership IN ('sole','joint','gbr')),
  ownership_share REAL NOT NULL CHECK (ownership_share > 0 AND ownership_share <= 100),
  acquisition TEXT NOT NULL CHECK (acquisition IN ('purchase','inheritance','gift')),
  building_age TEXT NOT NULL CHECK (building_age IN ('old','new')),
  usage TEXT NOT NULL CHECK (usage IN ('rented','partly_rented')),
  purchase_date TEXT,
  purchase_price INTEGER NOT NULL DEFAULT 0,
  incidental_costs INTEGER NOT NULL DEFAULT 0,
  build_year INTEGER,
  land_share_percent REAL,
  land_share_source TEXT CHECK (land_share_source IN ('estimate','appraisal','contract')),
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS loans (
  id TEXT PRIMARY KEY,
  property_id TEXT NOT NULL REFERENCES properties(id),
  bank TEXT NOT NULL,
  number TEXT NOT NULL DEFAULT '',
  interest_manual INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS bookings (
  id TEXT PRIMARY KEY,
  property_id TEXT NOT NULL REFERENCES properties(id),
  date TEXT NOT NULL,
  amount INTEGER NOT NULL,
  category TEXT NOT NULL,
  counterparty TEXT NOT NULL DEFAULT '',
  text TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL CHECK (status IN ('open','confirmed')),
  source TEXT NOT NULL,
  original TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  action TEXT NOT NULL,
  entity TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  property_id TEXT,
  details TEXT
);
CREATE INDEX IF NOT EXISTS idx_bookings_property ON bookings(property_id);
CREATE INDEX IF NOT EXISTS idx_audit_property ON audit_log(property_id);
`;

function newId(prefix) {
  // Nur Buchstaben und Ziffern (die Oberfläche trennt Adressen am Bindestrich)
  return prefix + crypto.randomBytes(6).toString("hex");
}
function now() { return new Date().toISOString(); }

function open(dbPath) {
  if (dbPath !== ":memory:") fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new Database(dbPath);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.exec(SCHEMA);
  // Nachrüsten älterer Datenbanken
  const cols = db.prepare("PRAGMA table_info(bookings)").all().map(c => c.name);
  if (!cols.includes("transaction_id")) db.exec("ALTER TABLE bookings ADD COLUMN transaction_id TEXT");
  if (!cols.includes("deleted_at")) db.exec("ALTER TABLE bookings ADD COLUMN deleted_at TEXT");
  const pcols = db.prepare("PRAGMA table_info(properties)").all().map(c => c.name);
  if (!pcols.includes("deleted_at")) db.exec("ALTER TABLE properties ADD COLUMN deleted_at TEXT");
  require("./auth").init(db);
  require("./bank-import").init(db);
  require("./assign").init(db);
  db.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES ('taxYear', '2025')").run();
  return db;
}

function audit(db, action, entity, entityId, propertyId, details) {
  db.prepare(`INSERT INTO audit_log (at, action, entity, entity_id, property_id, details)
              VALUES (?, ?, ?, ?, ?, ?)`)
    .run(now(), action, entity, entityId, propertyId || null, details ? JSON.stringify(details) : null);
}

// ---------- Prüfung der Eingaben ----------
const ENUMS = {
  kind: ["apartment", "house", "multi_family"],
  ownership: ["sole", "joint", "gbr"],
  acquisition: ["purchase", "inheritance", "gift"],
  buildingAge: ["old", "new"],
  usage: ["rented", "partly_rented"],
  landShareSource: ["estimate", "appraisal", "contract"]
};
// loan_rate = Darlehensrate, deren Aufteilung in Zins und Tilgung noch fehlt (wird beim Bestätigen aufgeteilt)
const CATEGORIES = ["rent", "operating_costs", "loan_interest", "loan_repayment", "loan_rate", "repairs",
  "maintenance", "utilities", "insurance", "property_tax", "administration"];

function str(v, max) { return typeof v === "string" ? v.trim().slice(0, max) : ""; }
function isCents(v) { return Number.isInteger(v) && v >= 0 && v < 1e12; }
function isIsoDate(v) { return require("./bank-import").isRealDate(v); }

function validateProperty(p) {
  const errors = [];
  const out = {
    name: str(p.name, 100), street: str(p.street, 150), zip: str(p.zip, 10), city: str(p.city, 100),
    kind: p.kind, ownership: p.ownership, acquisition: p.acquisition,
    buildingAge: p.buildingAge, usage: p.usage
  };
  if (!out.name) errors.push("Name fehlt");
  if (!out.street || !out.city) errors.push("Adresse unvollständig");
  if (!/^\d{5}$/.test(out.zip)) errors.push("Postleitzahl muss 5 Ziffern haben");
  for (const k of ["kind", "ownership", "acquisition", "buildingAge", "usage"]) {
    if (!ENUMS[k].includes(out[k])) errors.push(`Ungültiger Wert für ${k}`);
  }
  out.ownershipShare = out.ownership === "sole" ? 100 : Number(p.ownershipShare);
  if (!(out.ownershipShare > 0 && out.ownershipShare <= 100)) errors.push("Anteil muss zwischen 1 und 100 liegen");

  const a = p.afa || {};
  const year = new Date().getFullYear();
  out.afa = {
    purchaseDate: a.purchaseDate || null,
    purchasePrice: a.purchasePrice ?? 0,
    incidentalCosts: a.incidentalCosts ?? 0,
    buildYear: a.buildYear == null ? null : Number(a.buildYear),
    landSharePercent: a.landSharePercent == null ? null : Number(a.landSharePercent),
    landShareSource: a.landShareSource || null
  };
  if (out.afa.purchaseDate && !isIsoDate(out.afa.purchaseDate)) errors.push("Datum ungültig");
  if (out.afa.purchaseDate && out.afa.purchaseDate > now().slice(0, 10)) errors.push("Datum liegt in der Zukunft");
  if (!isCents(out.afa.purchasePrice) || !isCents(out.afa.incidentalCosts)) errors.push("Beträge ungültig");
  if (out.afa.buildYear != null && !(out.afa.buildYear >= 1800 && out.afa.buildYear <= year)) errors.push("Baujahr ungültig");
  if (out.afa.landSharePercent != null && !(out.afa.landSharePercent >= 0 && out.afa.landSharePercent < 100)) errors.push("Anteil Grund und Boden ungültig");
  if (out.afa.landShareSource && !ENUMS.landShareSource.includes(out.afa.landShareSource)) errors.push("Ungültige Quelle für Grund und Boden");

  out.loans = (Array.isArray(p.loans) ? p.loans : []).slice(0, 20).map(l => ({
    bank: str(l.bank, 100), number: str(l.number, 50), interestManual: !!l.interestManual
  }));
  if (out.loans.some(l => !l.bank)) errors.push("Bank des Darlehens fehlt");
  return { errors, value: out };
}

// ---------- Schreiben ----------
function createProperty(db, input, opts = {}) {
  const { errors, value: p } = validateProperty(input);
  if (errors.length) { const e = new Error(errors.join(", ")); e.status = 400; throw e; }
  const id = opts.id || newId("p");
  const tx = db.transaction(() => {
    db.prepare(`INSERT INTO properties (id, name, street, zip, city, kind, ownership, ownership_share,
        acquisition, building_age, usage, purchase_date, purchase_price, incidental_costs, build_year,
        land_share_percent, land_share_source, created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(id, p.name, p.street, p.zip, p.city, p.kind, p.ownership, p.ownershipShare,
        p.acquisition, p.buildingAge, p.usage, p.afa.purchaseDate, p.afa.purchasePrice,
        p.afa.incidentalCosts, p.afa.buildYear, p.afa.landSharePercent, p.afa.landShareSource, now());
    for (const l of p.loans) {
      db.prepare("INSERT INTO loans (id, property_id, bank, number, interest_manual) VALUES (?,?,?,?,?)")
        .run(newId("l"), id, l.bank, l.number, l.interestManual ? 1 : 0);
    }
    audit(db, "created", "property", id, id, { name: p.name, source: opts.source || "Assistent" });
  });
  tx();
  return id;
}

function addBooking(db, propertyId, b, source) {
  if (!isIsoDate(b.date) || !Number.isInteger(b.amount) || !CATEGORIES.includes(b.category)) {
    const e = new Error("Buchung ungültig"); e.status = 400; throw e;
  }
  const id = newId("b");
  db.prepare(`INSERT INTO bookings (id, property_id, date, amount, category, counterparty, text, status,
      source, original, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
    .run(id, propertyId, b.date, b.amount, b.category, str(b.counterparty, 200), str(b.text, 300),
      b.status === "confirmed" ? "confirmed" : "open", source, JSON.stringify(b), now());
  audit(db, "created", "booking", id, propertyId, { source });
  return id;
}

// opts.interest: bei Darlehensraten (loan_rate) der Zinsanteil in Cent (positiv). Die Rate wird dann in
// eine Zins-Buchung (absetzbar) und eine Tilgungs-Buchung (nicht absetzbar) aufgeteilt.
function confirmBooking(db, bookingId, opts = {}) {
  const b = db.prepare("SELECT * FROM bookings WHERE id = ? AND deleted_at IS NULL").get(bookingId);
  if (!b) { const e = new Error("Buchung nicht gefunden"); e.status = 404; throw e; }
  if (b.status === "confirmed") return false;
  if (b.category === "loan_rate") {
    const total = -b.amount;
    const interest = opts.interest;
    if (!Number.isInteger(interest) || interest < 0 || interest > total) {
      const e = new Error("Bitte den Zinsanteil angeben (zwischen 0 und dem Betrag der Rate)."); e.status = 400; throw e;
    }
    db.transaction(() => {
      if (interest > 0) {
        db.prepare("UPDATE bookings SET category = 'loan_interest', amount = ?, status = 'confirmed' WHERE id = ?").run(-interest, bookingId);
      }
      if (interest < total) {
        const repaymentId = interest > 0 ? newId("b") : bookingId;
        if (interest > 0) {
          db.prepare(`INSERT INTO bookings (id, property_id, date, amount, category, counterparty, text, status, source,
              original, created_at, transaction_id) VALUES (?,?,?,?,'loan_repayment',?,?,'confirmed',?,?,?,?)`)
            .run(repaymentId, b.property_id, b.date, -(total - interest), b.counterparty, b.text, b.source, b.original, now(), b.transaction_id);
        } else {
          db.prepare("UPDATE bookings SET category = 'loan_repayment', status = 'confirmed' WHERE id = ?").run(bookingId);
        }
      }
      audit(db, "confirmed", "booking", bookingId, b.property_id,
        { from: "open", to: "confirmed", text: b.text, amount: b.amount, split: { interest, repayment: total - interest } });
    })();
    return true;
  }
  db.transaction(() => {
    db.prepare("UPDATE bookings SET status = 'confirmed' WHERE id = ?").run(bookingId);
    audit(db, "confirmed", "booking", bookingId, b.property_id,
      { from: "open", to: "confirmed", text: b.text, amount: b.amount });
  })();
  return true;
}

// ---------- Lesen (gleiches Format wie die Beispieldaten der Oberfläche) ----------
function getState(db) {
  const taxYear = Number(db.prepare("SELECT value FROM settings WHERE key = 'taxYear'").get().value);
  const loans = db.prepare("SELECT * FROM loans").all();
  const bookings = db.prepare("SELECT * FROM bookings WHERE deleted_at IS NULL ORDER BY date, created_at").all();
  const properties = db.prepare("SELECT * FROM properties WHERE deleted_at IS NULL ORDER BY created_at, rowid").all().map(r => ({
    id: r.id, name: r.name, street: r.street, zip: r.zip, city: r.city,
    kind: r.kind, ownership: r.ownership, ownershipShare: r.ownership_share,
    acquisition: r.acquisition, buildingAge: r.building_age, usage: r.usage,
    afa: {
      purchaseDate: r.purchase_date, purchasePrice: r.purchase_price, incidentalCosts: r.incidental_costs,
      buildYear: r.build_year, landSharePercent: r.land_share_percent, landShareSource: r.land_share_source
    },
    loans: loans.filter(l => l.property_id === r.id)
      .map(l => ({ bank: l.bank, number: l.number, interestManual: !!l.interest_manual })),
    bookings: bookings.filter(b => b.property_id === r.id).map(b => ({
      id: b.id, date: b.date, amount: b.amount, category: b.category, counterparty: b.counterparty,
      text: b.text, status: b.status, source: b.source, transactionId: b.transaction_id || null
    }))
  }));
  const log = db.prepare("SELECT * FROM audit_log WHERE action = 'confirmed' ORDER BY id").all().map(e => {
    const d = e.details ? JSON.parse(e.details) : {};
    return {
      propertyId: e.property_id, bookingId: e.entity_id, action: e.action, at: e.at,
      when: new Date(e.at).toLocaleString("de-DE", { timeZone: "Europe/Berlin" }),
      text: d.text || "", amount: d.amount || 0
    };
  });
  const count = st => db.prepare("SELECT COUNT(*) AS n FROM bank_transactions WHERE status = ?").get(st).n;
  const bank = { unassigned: count("unassigned"), ignored: count("ignored"),
    conflicts: require("./assign").conflictingTransactions(db).length };
  return { taxYear, properties, log, bank };
}

module.exports = { open, getState, createProperty, addBooking, confirmBooking, validateProperty, audit, newId, CATEGORIES };
