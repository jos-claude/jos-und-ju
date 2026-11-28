// Kontoauszug-Import (Sparkasse): CSV-CAMT (V2/V8), CSV-MT940 und CAMT.053 (XML). Ohne KI.
// Regeln: Originaldatei bleibt unverändert gespeichert; doppelte Umsätze werden erkannt;
// vorgemerkte Umsätze werden übersprungen; bei CAMT.053 muss Anfangssaldo + Umsätze = Endsaldo sein.
"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { XMLParser } = require("fast-xml-parser");

const SCHEMA = `
CREATE TABLE IF NOT EXISTS imports (
  id TEXT PRIMARY KEY,
  filename TEXT NOT NULL,
  format TEXT NOT NULL,
  file_sha256 TEXT NOT NULL UNIQUE,
  account TEXT,
  uploaded_at TEXT NOT NULL,
  uploaded_by TEXT,
  total INTEGER NOT NULL,
  added INTEGER NOT NULL,
  duplicates INTEGER NOT NULL,
  pending_skipped INTEGER NOT NULL,
  opening_balance INTEGER,
  closing_balance INTEGER,
  balance_check TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS bank_transactions (
  id TEXT PRIMARY KEY,
  import_id TEXT NOT NULL REFERENCES imports(id),
  account TEXT,
  booking_date TEXT NOT NULL,
  value_date TEXT,
  amount INTEGER NOT NULL,
  currency TEXT NOT NULL,
  counterparty TEXT NOT NULL DEFAULT '',
  counterparty_iban TEXT NOT NULL DEFAULT '',
  purpose TEXT NOT NULL DEFAULT '',
  booking_text TEXT NOT NULL DEFAULT '',
  reference TEXT NOT NULL DEFAULT '',
  raw TEXT NOT NULL,
  dedupe_key TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'unassigned' CHECK (status IN ('unassigned','assigned','ignored')),
  booking_id TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_tx_status ON bank_transactions(status);
`;
function init(db) { db.exec(SCHEMA); }

function fail(msg) { const e = new Error(msg); e.status = 400; return e; }
function sha256(x) { return crypto.createHash("sha256").update(x).digest("hex"); }

// ---------- Hilfen ----------
// "1.234,56" / "-62,00" / "1234.56" → Cent, ohne Fließkomma-Fehler
function toCents(s, decimalComma) {
  let t = String(s ?? "").trim().replace(/\s/g, "");
  if (!t) return NaN;
  if (decimalComma) t = t.replace(/\./g, "").replace(",", ".");
  const m = /^([+-]?)(\d+)(?:\.(\d{1,2}))?$/.exec(t);
  if (!m) return NaN;
  const cents = Number(m[2]) * 100 + Number((m[3] || "0").padEnd(2, "0"));
  return m[1] === "-" ? -cents : cents;
}
// "28.11.25" / "28.11.2025" → "2025-11-28"
function deDate(s) {
  const m = /^(\d{2})\.(\d{2})\.(\d{2}|\d{4})$/.exec(String(s || "").trim());
  if (!m) return null;
  const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
  const iso = `${y}-${m[2]}-${m[1]}`;
  return isRealDate(iso) ? iso : null;
}
// Streng: "2025-02-31" ist kein Datum (JavaScript würde es stillschweigend zum 3. März machen)
function isRealDate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || "");
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}
function decode(buf) {
  let text;
  try { text = new TextDecoder("utf-8", { fatal: true }).decode(buf); }
  catch (e) { text = new TextDecoder("windows-1252").decode(buf); } // Sparkassen-CSV ist meist Windows-1252
  return text.replace(/^﻿/, "");
}

// ---------- CSV ----------
function parseCsvRows(text) {
  const rows = []; let row = []; let field = ""; let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ";") { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.some(f => f.trim() !== "")) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some(f => f.trim() !== "")) rows.push(row);
  return rows;
}
function normHeader(h) {
  return h.trim().toLowerCase().replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss");
}
const CSV_COLUMNS = {
  account: ["auftragskonto"],
  bookingDate: ["buchungstag"],
  valueDate: ["valutadatum"],
  bookingText: ["buchungstext"],
  purpose: ["verwendungszweck"],
  counterparty: ["beguenstigter/zahlungspflichtiger"],
  iban: ["kontonummer/iban", "kontonummer"],
  amount: ["betrag"],
  currency: ["waehrung"],
  info: ["info"],
  reference: ["kundenreferenz (end-to-end)", "kundenreferenz"]
};

function parseCsv(buf) {
  const rows = parseCsvRows(decode(buf));
  if (rows.length < 1) throw fail("Die Datei ist leer.");
  const header = rows[0].map(normHeader);
  const col = {};
  for (const [key, names] of Object.entries(CSV_COLUMNS)) col[key] = header.findIndex(h => names.includes(h));
  if (col.bookingDate < 0 || col.amount < 0) {
    throw fail("Das Format wurde nicht erkannt. Bitte im Sparkassen-Online-Banking als „CSV-CAMT V2“ oder „CAMT“ exportieren.");
  }
  const format = header.includes("kontonummer/iban") ? "CSV-CAMT" : "CSV-MT940";
  const get = (r, k) => (col[k] >= 0 ? (r[col[k]] || "").trim() : "");
  const tx = []; let pending = 0;
  rows.slice(1).forEach((r, i) => {
    const line = i + 2;
    if (/vorgemerkt/i.test(get(r, "info"))) { pending++; return; }
    const bookingDate = deDate(get(r, "bookingDate"));
    const amount = toCents(get(r, "amount"), true);
    const currency = get(r, "currency") || "EUR";
    if (!bookingDate) throw fail(`Zeile ${line}: Buchungstag „${get(r, "bookingDate")}“ ist kein gültiges Datum.`);
    if (!Number.isInteger(amount)) throw fail(`Zeile ${line}: Betrag „${get(r, "amount")}“ ist ungültig.`);
    if (currency !== "EUR") throw fail(`Zeile ${line}: Nur Euro wird unterstützt (gefunden: ${currency}).`);
    const raw = {}; header.forEach((h, j) => { raw[rows[0][j]] = r[j]; });
    tx.push({
      account: get(r, "account"), bookingDate, valueDate: deDate(get(r, "valueDate")), amount, currency,
      counterparty: get(r, "counterparty"), counterpartyIban: get(r, "iban").replace(/\s/g, ""),
      purpose: get(r, "purpose"), bookingText: get(r, "bookingText"), reference: get(r, "reference"), raw
    });
  });
  return { format, transactions: tx, pending, balance: null };
}

// ---------- CAMT.053 ----------
const arr = x => (x == null ? [] : Array.isArray(x) ? x : [x]);
const txt = x => (x == null ? "" : typeof x === "object" ? String(x["#text"] ?? "") : String(x));
function signed(amtNode, ind) {
  const cents = toCents(txt(amtNode), false);
  return ind === "DBIT" ? -cents : cents;
}

function parseCamt(buf) {
  const parser = new XMLParser({ ignoreAttributes: false, removeNSPrefix: true, parseTagValue: false, trimValues: true });
  let doc;
  try { doc = parser.parse(decode(buf)); } catch (e) { throw fail("Die XML-Datei ist beschädigt."); }
  const root = doc.Document || {};
  if (root.BkToCstmrAcctRpt) throw fail("Das ist ein CAMT.052-Bericht (vorläufige Umsätze). Bitte den Tagesauszug CAMT.053 verwenden.");
  const stmts = arr(root.BkToCstmrStmt && root.BkToCstmrStmt.Stmt);
  if (!stmts.length) throw fail("Kein CAMT.053-Kontoauszug gefunden.");
  const tx = []; let pending = 0; const balances = [];
  for (const st of stmts) {
    const account = txt(st.Acct && st.Acct.Id && st.Acct.Id.IBAN);
    const bal = code => arr(st.Bal).find(b => {
      const c = b.Tp && b.Tp.CdOrPrtry && b.Tp.CdOrPrtry.Cd;
      return code.includes(txt(c));
    });
    const open = bal(["OPBD", "PRCD"]), close = bal(["CLBD"]);
    let sum = 0;
    for (const n of arr(st.Ntry)) {
      const sts = txt(n.Sts && n.Sts.Cd !== undefined ? n.Sts.Cd : n.Sts);
      if (sts && sts !== "BOOK") { pending++; continue; }
      const ccy = (n.Amt && n.Amt["@_Ccy"]) || "EUR";
      if (ccy !== "EUR") throw fail(`Nur Euro wird unterstützt (gefunden: ${ccy}).`);
      const ind = txt(n.CdtDbtInd);
      const amount = signed(n.Amt, ind);
      if (!Number.isInteger(amount)) throw fail("Ein Betrag im Auszug ist ungültig.");
      const d = arr(n.NtryDtls && n.NtryDtls.TxDtls)[0] || {};
      const rp = d.RltdPties || {};
      const other = ind === "CRDT" ? { p: rp.Dbtr, a: rp.DbtrAcct } : { p: rp.Cdtr, a: rp.CdtrAcct };
      const name = txt(other.p && (other.p.Nm ?? (other.p.Pty && other.p.Pty.Nm)));
      const iban = txt(other.a && other.a.Id && other.a.Id.IBAN);
      const bookingDate = txt(n.BookgDt && (n.BookgDt.Dt ?? n.BookgDt.DtTm)).slice(0, 10);
      if (!isRealDate(bookingDate)) throw fail("Ein Buchungsdatum im Auszug ist ungültig.");
      sum += amount;
      tx.push({
        account, bookingDate, valueDate: txt(n.ValDt && (n.ValDt.Dt ?? n.ValDt.DtTm)).slice(0, 10) || null,
        amount, currency: "EUR", counterparty: name, counterpartyIban: iban,
        purpose: arr(d.RmtInf && d.RmtInf.Ustrd).map(txt).join(" ").trim(),
        bookingText: txt(n.AddtlNtryInf), reference: txt(d.Refs && d.Refs.EndToEndId) || txt(n.AcctSvcrRef),
        raw: n
      });
    }
    if (open && close) {
      const o = signed(open.Amt, txt(open.CdtDbtInd)), c = signed(close.Amt, txt(close.CdtDbtInd));
      if (o + sum !== c) {
        throw fail(`Saldo-Prüfung fehlgeschlagen für ${account || "das Konto"}: Anfangssaldo ${fmt(o)} + Umsätze ${fmt(sum)} ergibt ${fmt(o + sum)}, laut Auszug aber ${fmt(c)}. Der Auszug wurde nicht übernommen.`);
      }
      balances.push({ account, opening: o, closing: c });
    }
  }
  return { format: "CAMT.053", transactions: tx, pending, balance: balances.length === stmts.length ? balances : null };
}
function fmt(c) { return (c / 100).toLocaleString("de-DE", { style: "currency", currency: "EUR" }); }

// ---------- Import ----------
function importFile(db, buf, filename, opts) {
  if (!buf || !buf.length) throw fail("Die Datei ist leer.");
  if (buf.length > 5 * 1024 * 1024) throw fail("Die Datei ist zu groß (höchstens 5 MB).");
  if (buf[0] === 0x50 && buf[1] === 0x4b) throw fail("Das ist eine ZIP-Datei. Bitte zuerst entpacken und die XML-Datei darin hochladen.");
  if (buf.slice(0, 5).toString() === "%PDF-") throw fail("PDF-Kontoauszüge werden (noch) nicht unterstützt. Bitte CSV oder CAMT verwenden.");

  const fileHash = sha256(buf);
  const earlier = db.prepare("SELECT uploaded_at FROM imports WHERE file_sha256 = ?").get(fileHash);
  if (earlier) throw fail(`Diese Datei wurde bereits am ${new Date(earlier.uploaded_at).toLocaleDateString("de-DE")} importiert.`);

  const head = decode(buf.slice(0, 2000)).trimStart();
  const parsed = head.startsWith("<") ? parseCamt(buf) : parseCsv(buf);
  if (!parsed.transactions.length && !parsed.pending) throw fail("In der Datei wurden keine Umsätze gefunden.");

  const id = "i" + crypto.randomBytes(6).toString("hex");
  const now = new Date().toISOString();
  const safeName = String(filename || "auszug").replace(/[^\w.\- äöüÄÖÜß]/g, "_").slice(0, 120);

  // Doppelte erkennen: gleicher Umsatz (Konto, Tag, Betrag, Gegenkonto, Zweck, Referenz).
  // Mehrere gleiche Umsätze in einer Datei werden durchgezählt, damit echte Wiederholungen nicht verloren gehen.
  const seen = {};
  const withKeys = parsed.transactions.map(t => {
    const base = [t.account, t.bookingDate, t.amount, t.counterpartyIban, t.counterparty, t.purpose, t.reference].join("|");
    seen[base] = (seen[base] || 0) + 1;
    return { ...t, key: sha256(base + "|" + seen[base]) };
  });

  // Original unverändert ablegen, bevor etwas in die Datenbank kommt (Name = Prüfsumme)
  if (opts.originalsDir) {
    fs.mkdirSync(opts.originalsDir, { recursive: true });
    const file = path.join(opts.originalsDir, fileHash + (parsed.format === "CAMT.053" ? ".xml" : ".csv"));
    if (!fs.existsSync(file)) fs.writeFileSync(file, buf, { flag: "wx" });
  }

  let added = 0, duplicates = 0;
  db.transaction(() => {
    const b = parsed.balance;
    db.prepare(`INSERT INTO imports (id, filename, format, file_sha256, account, uploaded_at, uploaded_by, total, added,
      duplicates, pending_skipped, opening_balance, closing_balance, balance_check) VALUES (?,?,?,?,?,?,?,?,0,0,?,?,?,?)`)
      .run(id, safeName, parsed.format, fileHash, withKeys[0] ? withKeys[0].account : null, now, opts.user || null,
        withKeys.length, parsed.pending,
        b && b.length === 1 ? b[0].opening : null, b && b.length === 1 ? b[0].closing : null, b ? "ok" : "none");
    const exists = db.prepare("SELECT 1 FROM bank_transactions WHERE dedupe_key = ?");
    const ins = db.prepare(`INSERT INTO bank_transactions (id, import_id, account, booking_date, value_date, amount,
      currency, counterparty, counterparty_iban, purpose, booking_text, reference, raw, dedupe_key, created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
    for (const t of withKeys) {
      if (exists.get(t.key)) { duplicates++; continue; }
      ins.run("t" + crypto.randomBytes(6).toString("hex"), id, t.account, t.bookingDate, t.valueDate, t.amount,
        t.currency, t.counterparty, t.counterpartyIban, t.purpose, t.bookingText, t.reference, JSON.stringify(t.raw), t.key, now);
      added++;
    }
    db.prepare("UPDATE imports SET added = ?, duplicates = ? WHERE id = ?").run(added, duplicates, id);
    db.prepare(`INSERT INTO audit_log (at, action, entity, entity_id, details) VALUES (?, 'imported', 'import', ?, ?)`)
      .run(now, id, JSON.stringify({ filename: safeName, format: parsed.format, added, duplicates, user: opts.user || null }));
  })();

  return {
    importId: id, format: parsed.format, total: withKeys.length, added, duplicates, pendingSkipped: parsed.pending,
    balanceCheck: parsed.balance ? "ok" : "none", balances: parsed.balance || []
  };
}

function listTransactions(db, status) {
  return db.prepare(`SELECT id, booking_date AS bookingDate, value_date AS valueDate, amount, counterparty,
      counterparty_iban AS counterpartyIban, purpose, booking_text AS bookingText, status, import_id AS importId
    FROM bank_transactions WHERE status = ? ORDER BY booking_date, created_at`).all(status);
}
function listImports(db) {
  return db.prepare(`SELECT id, filename, format, account, uploaded_at AS uploadedAt, total, added, duplicates,
      pending_skipped AS pendingSkipped, balance_check AS balanceCheck FROM imports ORDER BY uploaded_at DESC`).all();
}

module.exports = { init, importFile, listTransactions, listImports, toCents, deDate, isRealDate, parseCsv, parseCamt };
