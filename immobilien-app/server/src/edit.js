// Bearbeiten und Löschen von Objekten und Buchungen, Buchungen von Hand anlegen.
// Regeln: Jede Änderung wird mit altem und neuem Wert protokolliert. Gelöscht wird nur ausgeblendet
// (deleted_at). Bei Buchungen aus dem Kontoauszug sind Datum und Betrag Bankdaten und nicht änderbar.
"use strict";

const store = require("./db");

function err(msg, status = 400) { const e = new Error(msg); e.status = status; return e; }
function now() { return new Date().toISOString(); }
function str(v, max) { return typeof v === "string" ? v.trim().slice(0, max) : ""; }
const INCOME = ["rent", "operating_costs"];
// Von Hand nicht wählbar: die noch aufzuteilende Darlehensrate
const MANUAL_CATEGORIES = store.CATEGORIES.filter(c => c !== "loan_rate");

function getProperty(db, id) {
  const p = db.prepare("SELECT * FROM properties WHERE id = ? AND deleted_at IS NULL").get(id);
  if (!p) throw err("Objekt nicht gefunden", 404);
  return p;
}
function getBooking(db, id) {
  const b = db.prepare("SELECT * FROM bookings WHERE id = ? AND deleted_at IS NULL").get(id);
  if (!b) throw err("Buchung nicht gefunden", 404);
  return b;
}
function changes(before, after, keys) {
  const diff = {};
  for (const k of keys) if (before[k] !== after[k]) diff[k] = { from: before[k], to: after[k] };
  return diff;
}

// ---------- Objekte ----------
function updateProperty(db, id, input, user) {
  const before = getProperty(db, id);
  const { errors, value: p } = store.validateProperty(input);
  if (errors.length) throw err(errors.join(", "));
  const after = {
    name: p.name, street: p.street, zip: p.zip, city: p.city, kind: p.kind, ownership: p.ownership,
    ownership_share: p.ownershipShare, acquisition: p.acquisition, building_age: p.buildingAge, usage: p.usage,
    purchase_date: p.afa.purchaseDate, purchase_price: p.afa.purchasePrice, incidental_costs: p.afa.incidentalCosts,
    build_year: p.afa.buildYear, land_share_percent: p.afa.landSharePercent, land_share_source: p.afa.landShareSource
  };
  const oldLoans = db.prepare("SELECT bank, number, interest_manual FROM loans WHERE property_id = ? ORDER BY rowid").all(id);
  db.transaction(() => {
    const keys = Object.keys(after);
    db.prepare(`UPDATE properties SET ${keys.map(k => k + " = ?").join(", ")} WHERE id = ?`).run(...keys.map(k => after[k]), id);
    db.prepare("DELETE FROM loans WHERE property_id = ?").run(id);
    for (const l of p.loans) {
      db.prepare("INSERT INTO loans (id, property_id, bank, number, interest_manual) VALUES (?,?,?,?,?)")
        .run(store.newId("l"), id, l.bank, l.number, l.interestManual ? 1 : 0);
    }
    store.audit(db, "updated", "property", id, id, {
      changes: changes(before, after, Object.keys(after)),
      loans: { from: oldLoans, to: p.loans }, user: user || null
    });
  })();
}

// Objekt löschen: wird ausgeblendet, Buchungen ebenso. Kontoumsätze gehen zurück zu "nicht zugeordnet",
// Regeln für dieses Objekt werden gelöscht. Alles steht im Protokoll.
function deleteProperty(db, id, user) {
  const p = getProperty(db, id);
  const t = now();
  db.transaction(() => {
    const bookings = db.prepare("SELECT id, transaction_id FROM bookings WHERE property_id = ? AND deleted_at IS NULL").all(id);
    db.prepare("UPDATE bookings SET deleted_at = ? WHERE property_id = ? AND deleted_at IS NULL").run(t, id);
    const txIds = [...new Set(bookings.map(b => b.transaction_id).filter(Boolean))];
    for (const tx of txIds) db.prepare("UPDATE bank_transactions SET status = 'unassigned', booking_id = NULL WHERE id = ?").run(tx);
    const rules = db.prepare("SELECT id FROM assignment_rules WHERE property_id = ?").all(id).map(r => r.id);
    db.prepare("DELETE FROM assignment_rules WHERE property_id = ?").run(id);
    db.prepare("UPDATE properties SET deleted_at = ? WHERE id = ?").run(t, id);
    store.audit(db, "deleted", "property", id, id, {
      name: p.name, bookingsHidden: bookings.length, transactionsReleased: txIds.length, rulesDeleted: rules, user: user || null
    });
  })();
}

// ---------- Buchungen ----------
function validateManual(b) {
  const category = b.category;
  if (!MANUAL_CATEGORIES.includes(category)) throw err("Bitte eine Art auswählen.");
  const amount = b.amount;
  if (!Number.isInteger(amount) || amount <= 0 || amount >= 1e11) throw err("Bitte einen Betrag größer als 0 eingeben.");
  if (!require("./bank-import").isRealDate(b.date)) throw err("Bitte ein gültiges Datum eingeben.");
  if (b.date > now().slice(0, 10)) throw err("Das Datum liegt in der Zukunft.");
  const text = str(b.text, 300);
  if (!text) throw err("Bitte eine kurze Beschreibung eingeben.");
  // Vorzeichen ergibt sich aus der Art: Einnahmen positiv, Ausgaben negativ
  if (!["cash", "bank"].includes(b.payment)) throw err("Bitte angeben, ob bar oder per Überweisung bezahlt wurde.");
  return { category, date: b.date, amount: INCOME.includes(category) ? amount : -amount, text, counterparty: str(b.counterparty, 200), payment: b.payment };
}
function manualSource(payment) { return payment === "cash" ? "Von Hand (bar)" : "Von Hand (Überweisung)";
}

// Von Hand eingetragen = vom Nutzer selbst bestätigt
function createManualBooking(db, propertyId, input, user) {
  getProperty(db, propertyId);
  const v = validateManual(input);
  const id = store.newId("b");
  db.transaction(() => {
    db.prepare(`INSERT INTO bookings (id, property_id, date, amount, category, counterparty, text, status, source, original, created_at)
      VALUES (?,?,?,?,?,?,?,'confirmed',?,?,?)`)
      .run(id, propertyId, v.date, v.amount, v.category, v.counterparty, v.text, manualSource(v.payment), JSON.stringify({ ...v, user: user || null }), now());
    store.audit(db, "created", "booking", id, propertyId, { source: manualSource(v.payment), ...v, user: user || null });
  })();
  return id;
}

// input: { category, text, counterparty, date?, amount? (positiv, Cent) }
function updateBooking(db, id, input, user) {
  const b = getBooking(db, id);
  let after;
  if (b.transaction_id) {
    // Aus dem Kontoauszug: nur Art und Beschreibung änderbar
    if (input.date && input.date !== b.date) throw err("Das Datum stammt aus dem Kontoauszug und kann nicht geändert werden.");
    if (input.amount != null && input.amount !== Math.abs(b.amount)) throw err("Der Betrag stammt aus dem Kontoauszug und kann nicht geändert werden.");
    if (!store.CATEGORIES.includes(input.category)) throw err("Bitte eine Art auswählen.");
    if (input.category === "loan_rate" && b.category !== "loan_rate") throw err("Bitte Zinsen oder Tilgung wählen.");
    if (b.category === "loan_rate" && input.category !== "loan_rate") throw err("Darlehensraten bitte über „Stimmt, aufteilen“ bestätigen.");
    const text = str(input.text, 300) || b.text;
    after = { ...b, category: input.category, text };
  } else {
    const v = validateManual(input);
    after = { ...b, ...v, source: b.source.startsWith("Von Hand") ? manualSource(v.payment) : b.source };
  }
  const diff = changes(b, after, ["date", "amount", "category", "counterparty", "text", "source"]);
  if (!Object.keys(diff).length) return false;
  db.transaction(() => {
    db.prepare("UPDATE bookings SET date = ?, amount = ?, category = ?, counterparty = ?, text = ?, source = ? WHERE id = ?")
      .run(after.date, after.amount, after.category, after.counterparty, after.text, after.source, id);
    store.audit(db, "updated", "booking", id, b.property_id, { changes: diff, user: user || null });
  })();
  return true;
}

// Buchung löschen. Stammt sie aus dem Kontoauszug, werden alle Buchungen dieses Umsatzes
// (z. B. Zins + Tilgung) ausgeblendet und der Umsatz geht zurück zu "nicht zugeordnet".
function deleteBooking(db, id, user) {
  const b = getBooking(db, id);
  const t = now();
  db.transaction(() => {
    const ids = b.transaction_id
      ? db.prepare("SELECT id FROM bookings WHERE transaction_id = ? AND deleted_at IS NULL").all(b.transaction_id).map(r => r.id)
      : [id];
    for (const x of ids) db.prepare("UPDATE bookings SET deleted_at = ? WHERE id = ?").run(t, x);
    if (b.transaction_id) db.prepare("UPDATE bank_transactions SET status = 'unassigned', booking_id = NULL WHERE id = ?").run(b.transaction_id);
    store.audit(db, "deleted", "booking", id, b.property_id, {
      date: b.date, amount: b.amount, category: b.category, text: b.text, status: b.status,
      alsoDeleted: ids.filter(x => x !== id), transactionReleased: b.transaction_id || null, user: user || null
    });
  })();
  return b.transaction_id ? "released" : "deleted";
}

module.exports = { updateProperty, deleteProperty, createManualBooking, updateBooking, deleteBooking, MANUAL_CATEGORIES };
