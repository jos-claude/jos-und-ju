// Zuordnung von Kontoumsätzen zu Objekten und Kategorien – von Hand oder über Regeln.
// Eine Zuordnung erzeugt immer eine OFFENE Buchung. Sie zählt erst nach "Stimmt" (Bestätigung).
"use strict";

const store = require("./db");

const SCHEMA = `
CREATE TABLE IF NOT EXISTS assignment_rules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  property_id TEXT NOT NULL REFERENCES properties(id),
  category TEXT NOT NULL,
  field TEXT NOT NULL CHECK (field IN ('iban','name','purpose')),
  pattern TEXT NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('in','out','any')),
  created_at TEXT NOT NULL,
  created_by TEXT
);
`;
function init(db) { db.exec(SCHEMA); }

const FIELD_LABEL = { iban: "IBAN", name: "Name", purpose: "Verwendungszweck" };
const INCOME = ["rent", "operating_costs"];

function err(msg, status = 400) { const e = new Error(msg); e.status = status; return e; }
function norm(s) { return String(s || "").toLowerCase().replace(/\s+/g, " ").trim(); }

function ruleMatches(rule, tx) {
  if (rule.direction === "in" && tx.amount < 0) return false;
  if (rule.direction === "out" && tx.amount > 0) return false;
  const p = norm(rule.pattern);
  if (!p) return false;
  if (rule.field === "iban") return norm(tx.counterparty_iban).replace(/ /g, "") === p.replace(/ /g, "");
  if (rule.field === "name") return norm(tx.counterparty).includes(p);
  return norm(tx.purpose).includes(p);
}

function checkTarget(db, propertyId, category) {
  if (!db.prepare("SELECT 1 FROM properties WHERE id = ? AND deleted_at IS NULL").get(propertyId)) throw err("Objekt nicht gefunden", 404);
  if (!store.CATEGORIES.includes(category)) throw err("Unbekannte Kategorie");
}

// Umsatz → offene Buchung
function assignTransaction(db, txId, propertyId, category, meta = {}) {
  const tx = db.prepare("SELECT * FROM bank_transactions WHERE id = ?").get(txId);
  if (!tx) throw err("Umsatz nicht gefunden", 404);
  if (tx.status !== "unassigned") throw err("Dieser Umsatz ist bereits erledigt.");
  checkTarget(db, propertyId, category);
  const bookingId = store.newId("b");
  const now = new Date().toISOString();
  db.transaction(() => {
    db.prepare(`INSERT INTO bookings (id, property_id, date, amount, category, counterparty, text, status, source,
        original, created_at, transaction_id) VALUES (?,?,?,?,?,?,?,'open',?,?,?,?)`)
      .run(bookingId, propertyId, tx.booking_date, tx.amount, category, tx.counterparty,
        tx.purpose || tx.booking_text, meta.ruleId ? `Kontoauszug (Regel ${meta.ruleId})` : "Kontoauszug",
        tx.raw, now, tx.id);
    db.prepare("UPDATE bank_transactions SET status = 'assigned', booking_id = ? WHERE id = ?").run(bookingId, tx.id);
    store.audit(db, "assigned", "transaction", tx.id, propertyId,
      { bookingId, category, ruleId: meta.ruleId || null, user: meta.user || null });
  })();
  return bookingId;
}

function ignoreTransaction(db, txId, user) {
  const tx = db.prepare("SELECT * FROM bank_transactions WHERE id = ?").get(txId);
  if (!tx) throw err("Umsatz nicht gefunden", 404);
  if (tx.status !== "unassigned") throw err("Dieser Umsatz ist bereits erledigt.");
  db.transaction(() => {
    db.prepare("UPDATE bank_transactions SET status = 'ignored' WHERE id = ?").run(txId);
    store.audit(db, "ignored", "transaction", txId, null, { user: user || null });
  })();
}

function restoreTransaction(db, txId, user) {
  const tx = db.prepare("SELECT * FROM bank_transactions WHERE id = ?").get(txId);
  if (!tx) throw err("Umsatz nicht gefunden", 404);
  if (tx.status !== "ignored") throw err("Nur ignorierte Umsätze können zurückgeholt werden.");
  db.transaction(() => {
    db.prepare("UPDATE bank_transactions SET status = 'unassigned' WHERE id = ?").run(txId);
    store.audit(db, "restored", "transaction", txId, null, { user: user || null });
  })();
}

// Falsche Zuordnung lösen – nur solange die Buchung noch offen ist
function unassignBooking(db, bookingId, user) {
  const b = db.prepare("SELECT * FROM bookings WHERE id = ? AND deleted_at IS NULL").get(bookingId);
  if (!b) throw err("Buchung nicht gefunden", 404);
  if (!b.transaction_id) throw err("Diese Buchung stammt nicht aus einem Kontoauszug.");
  if (b.status !== "open") throw err("Bestätigte Buchungen können nicht mehr gelöst werden.");
  db.transaction(() => {
    db.prepare("DELETE FROM bookings WHERE id = ?").run(bookingId);
    db.prepare("UPDATE bank_transactions SET status = 'unassigned', booking_id = NULL WHERE id = ?").run(b.transaction_id);
    store.audit(db, "unassigned", "transaction", b.transaction_id, b.property_id,
      { bookingId, category: b.category, amount: b.amount, user: user || null });
  })();
}

// ---------- Regeln ----------
function addRule(db, r, user) {
  const field = r.field, direction = r.direction || "any";
  const pattern = String(r.pattern || "").trim().slice(0, 140);
  if (!["iban", "name", "purpose"].includes(field)) throw err("Ungültiges Merkmal");
  if (!["in", "out", "any"].includes(direction)) throw err("Ungültige Richtung");
  if (pattern.length < 3) throw err("Der Suchtext muss mindestens 3 Zeichen haben.");
  checkTarget(db, r.propertyId, r.category);
  const info = db.prepare(`INSERT INTO assignment_rules (property_id, category, field, pattern, direction, created_at, created_by)
    VALUES (?,?,?,?,?,?,?)`).run(r.propertyId, r.category, field, pattern, direction, new Date().toISOString(), user || null);
  store.audit(db, "created", "rule", String(info.lastInsertRowid), r.propertyId, { field, pattern, category: r.category, direction });
  return Number(info.lastInsertRowid);
}

function deleteRule(db, id, user) {
  const r = db.prepare("SELECT * FROM assignment_rules WHERE id = ?").get(id);
  if (!r) throw err("Regel nicht gefunden", 404);
  db.prepare("DELETE FROM assignment_rules WHERE id = ?").run(id);
  store.audit(db, "deleted", "rule", String(id), r.property_id, { field: r.field, pattern: r.pattern, user: user || null });
}

function listRules(db) {
  return db.prepare(`SELECT r.id, r.property_id AS propertyId, p.name AS propertyName, r.category, r.field, r.pattern,
      r.direction FROM assignment_rules r JOIN properties p ON p.id = r.property_id ORDER BY r.id`).all();
}

// Alle offenen Umsätze gegen die Regeln prüfen. Erste passende Regel gewinnt.
// Passen mehrere Regeln mit VERSCHIEDENEM Ziel, wird nichts automatisch zugeordnet (kommt in die Prüfliste).
function applyRules(db, user) {
  const rules = db.prepare("SELECT * FROM assignment_rules ORDER BY id").all();
  if (!rules.length) return { assigned: 0, conflicts: 0 };
  const txs = db.prepare("SELECT * FROM bank_transactions WHERE status = 'unassigned' ORDER BY booking_date").all();
  let assigned = 0, conflicts = 0;
  for (const tx of txs) {
    const hits = rules.filter(r => ruleMatches(r, tx));
    if (!hits.length) continue;
    const targets = new Set(hits.map(r => r.property_id + "|" + r.category));
    if (targets.size > 1) { conflicts++; continue; }
    assignTransaction(db, tx.id, hits[0].property_id, hits[0].category, { ruleId: hits[0].id, user });
    assigned++;
  }
  return { assigned, conflicts };
}

// Für die Prüfliste: Umsätze, auf die widersprüchliche Regeln passen
function conflictingTransactions(db) {
  const rules = db.prepare("SELECT * FROM assignment_rules").all();
  return db.prepare("SELECT * FROM bank_transactions WHERE status = 'unassigned'").all()
    .filter(tx => new Set(rules.filter(r => ruleMatches(r, tx)).map(r => r.property_id + "|" + r.category)).size > 1)
    .map(tx => tx.id);
}

module.exports = { init, assignTransaction, ignoreTransaction, restoreTransaction, unassignBooking,
  addRule, deleteRule, listRules, applyRules, conflictingTransactions, ruleMatches, FIELD_LABEL, INCOME };
