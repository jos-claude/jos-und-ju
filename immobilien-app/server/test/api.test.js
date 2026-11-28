"use strict";
const test = require("node:test");
const assert = require("node:assert");
const store = require("../src/db");
const { seed } = require("../src/seed");
const { createApp } = require("../src/server");

const os = require("node:os");
const fs = require("node:fs");
const path = require("node:path");
const auth = require("../src/auth");
const PASSWORD = "richtig-langes-passwort";
const openServers = [];
test.afterEach(() => { while (openServers.length) { const s = openServers.pop(); s.closeAllConnections(); s.close(); } });

async function start({ login = true } = {}) {
  const db = store.open(":memory:");
  seed(db);
  await auth.addUser(db, "test", PASSWORD);
  const originalsDir = fs.mkdtempSync(path.join(os.tmpdir(), "immo-orig-"));
  const server = createApp(db, { secureCookies: false, originalsDir }).listen(0, "127.0.0.1");
  openServers.push(server);
  await new Promise(r => server.once("listening", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  let cookie = "";
  const call = async (method, url, body, headers = {}) => {
    const isBuf = Buffer.isBuffer(body);
    const res = await fetch(base + url, {
      method,
      headers: { "Content-Type": isBuf ? "application/octet-stream" : "application/json", ...(cookie ? { Cookie: cookie } : {}), ...headers },
      body: body == null ? undefined : isBuf ? body : JSON.stringify(body)
    });
    const set = res.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0];
    return { status: res.status, body: await res.json().catch(() => null), headers: res.headers };
  };
  if (login) assert.equal((await call("POST", "/api/login", { username: "test", password: PASSWORD })).status, 200);
  return { db, server, call, base, originalsDir, logout: () => { cookie = ""; } };
}

const validProperty = {
  name: "Test", street: "Weg 1", zip: "12345", city: "Ort", kind: "house", ownership: "joint",
  ownershipShare: 50, acquisition: "purchase", buildingAge: "old", usage: "rented",
  afa: { purchaseDate: "2025-04-15", purchasePrice: 30000000, incidentalCosts: 3000000, buildYear: 1910,
         landSharePercent: 25, landShareSource: "estimate" },
  loans: [{ bank: "Testbank", number: "X-1", interestManual: true }]
};

test("Beispieldaten werden eingespielt und im Oberflächen-Format geliefert", async () => {
  const { server, call } = await start();
  const r = await call("GET", "/api/state");
  assert.equal(r.status, 200);
  assert.equal(r.body.taxYear, 2025);
  assert.equal(r.body.properties.length, 3);
  const p1 = r.body.properties[0];
  assert.equal(p1.name, "Wohnung Lindenweg");
  assert.equal(p1.bookings.length, 7);
  assert.equal(p1.bookings.filter(b => b.status === "open").length, 2);
  assert.equal(p1.afa.purchasePrice, 21000000);
  server.close();
});

test("Seed läuft nicht ein zweites Mal", async () => {
  const { db, server } = await start();
  assert.equal(seed(db), false);
  server.close();
});

test("Buchung bestätigen ändert Status und schreibt Protokoll", async () => {
  const { db, server, call } = await start();
  const open = (await call("GET", "/api/state")).body.properties[0].bookings.find(b => b.status === "open");
  const r = await call("POST", `/api/bookings/${open.id}/confirm`);
  assert.deepEqual(r.body, { ok: true, changed: true });
  const again = await call("POST", `/api/bookings/${open.id}/confirm`);
  assert.equal(again.body.changed, false);
  const state = (await call("GET", "/api/state")).body;
  assert.equal(state.properties[0].bookings.find(b => b.id === open.id).status, "confirmed");
  assert.equal(state.log.length, 1);
  assert.equal(state.log[0].bookingId, open.id);
  const original = db.prepare("SELECT original FROM bookings WHERE id = ?").get(open.id).original;
  assert.equal(JSON.parse(original).status, "open", "Original bleibt unverändert");
  assert.equal((await call("POST", "/api/bookings/gibtsnicht/confirm")).status, 404);
  server.close();
});

test("Objekt anlegen: gültig wird gespeichert, ungültig abgelehnt", async () => {
  const { server, call } = await start();
  const ok = await call("POST", "/api/properties", validProperty);
  assert.equal(ok.status, 201);
  assert.match(ok.body.id, /^p[0-9a-f]+$/);
  const p = (await call("GET", "/api/state")).body.properties.find(x => x.id === ok.body.id);
  assert.equal(p.ownershipShare, 50);
  assert.equal(p.loans[0].bank, "Testbank");

  for (const bad of [
    { ...validProperty, zip: "123" },
    { ...validProperty, ownership: "gmbh" },
    { ...validProperty, afa: { ...validProperty.afa, purchaseDate: "2999-01-01" } },
    { ...validProperty, afa: { ...validProperty.afa, purchasePrice: -5 } },
    { ...validProperty, name: "" }
  ]) {
    const r = await call("POST", "/api/properties", bad);
    assert.equal(r.status, 400, JSON.stringify(r.body));
  }
  server.close();
});

test("Oberfläche wird ausgeliefert, Server-Modus aktiv, Sicherheits-Header gesetzt", async () => {
  const { server, base } = await start();
  const html = await fetch(base + "/");
  assert.equal(html.status, 200);
  assert.match(await html.text(), /Meine Mietobjekte/);
  assert.match(html.headers.get("content-security-policy"), /default-src 'self'/);
  assert.equal(await (await fetch(base + "/config.js")).text(), "window.IMMO_API = true;\n");
  assert.equal((await fetch(base + "/api/gibtsnicht")).status, 401, "ohne Anmeldung verrät der Server nicht, welche Adressen es gibt");
  const broken = await fetch(base + "/api/properties", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{kaputt" });
  assert.equal(broken.status, 400);
  server.close();
});

// ---------- Login ----------
test("Ohne Anmeldung keine Daten, mit Anmeldung schon", async () => {
  const { server, call } = await start({ login: false });
  assert.equal((await call("GET", "/api/state")).status, 401);
  assert.equal((await call("POST", "/api/properties", validProperty)).status, 401);
  assert.equal((await call("GET", "/api/me")).status, 401);
  const r = await call("POST", "/api/login", { username: "test", password: PASSWORD });
  assert.equal(r.status, 200);
  assert.match(r.headers.get("set-cookie"), /HttpOnly; SameSite=Strict/);
  assert.equal((await call("GET", "/api/me")).body.user.username, "test");
  assert.equal((await call("GET", "/api/state")).status, 200);
  await call("POST", "/api/logout");
  assert.equal((await call("GET", "/api/state")).status, 401, "nach Abmelden gesperrt");
  server.close();
});

test("Passwort wird nur als Argon2-Hash gespeichert", async () => {
  const { db, server } = await start({ login: false });
  const row = db.prepare("SELECT password_hash FROM users WHERE username = 'test'").get();
  assert.match(row.password_hash, /^\$argon2id\$/);
  assert.ok(!row.password_hash.includes(PASSWORD));
  await assert.rejects(auth.addUser(db, "kurz", "zu-kurz"), /mindestens 12/);
  server.close();
});

test("Gleiche Meldung bei falschem Namen und falschem Passwort; Sperre nach 5 Fehlversuchen", async () => {
  const { server, call } = await start({ login: false });
  const a = await call("POST", "/api/login", { username: "gibtsnicht", password: "x" });
  const b = await call("POST", "/api/login", { username: "test", password: "falsch" });
  assert.equal(a.status, 401); assert.equal(b.status, 401);
  assert.equal(a.body.error, b.body.error);
  for (let i = 0; i < 3; i++) await call("POST", "/api/login", { username: "test", password: "falsch" });
  const locked = await call("POST", "/api/login", { username: "test", password: "falsch" });
  assert.equal(locked.status, 429);
  const evenCorrect = await call("POST", "/api/login", { username: "test", password: PASSWORD });
  assert.equal(evenCorrect.status, 429, "auch richtiges Passwort während der Sperre abgelehnt");
  server.close();
});

test("Ändernde Anfragen von fremden Seiten werden abgelehnt", async () => {
  const { server, call } = await start();
  const r = await call("POST", "/api/properties", validProperty, { Origin: "https://boese.example" });
  assert.equal(r.status, 403);
  server.close();
});

// ---------- Import ----------
const fx = name => fs.readFileSync(path.join(__dirname, "fixtures", name));

test("Sparkassen CSV-CAMT: Umlaute, Beträge, vorgemerkte übersprungen, Original gespeichert", async () => {
  const { server, call, originalsDir } = await start();
  const r = await call("POST", "/api/import", fx("sparkasse-csv-camt-v2.csv"), { "X-Filename": encodeURIComponent("Umsätze.csv") });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.format, "CSV-CAMT");
  assert.equal(r.body.added, 4);
  assert.equal(r.body.pendingSkipped, 1);
  assert.equal(r.body.balanceCheck, "none");
  const tx = (await call("GET", "/api/transactions")).body;
  assert.equal(tx.length, 4);
  const repair = tx.find(t => t.amount === -18450);
  assert.equal(repair.counterparty, "Sanitär Müller GmbH");
  assert.equal(repair.bookingDate, "2025-02-20");
  assert.equal(fs.readdirSync(originalsDir).length, 1);
  // gleiche Datei nochmal → abgelehnt
  const again = await call("POST", "/api/import", fx("sparkasse-csv-camt-v2.csv"));
  assert.equal(again.status, 400);
  assert.match(again.body.error, /bereits/);
  server.close();
});

test("Überlappender Auszug: Doppelte werden erkannt, Neues übernommen", async () => {
  const { server, call } = await start();
  await call("POST", "/api/import", fx("sparkasse-csv-camt-v2.csv"));
  const r = await call("POST", "/api/import", fx("sparkasse-csv-camt-v2-teil2.csv"));
  assert.equal(r.body.added, 1);
  assert.equal(r.body.duplicates, 1);
  assert.equal((await call("GET", "/api/transactions")).body.length, 5);
  server.close();
});

test("CAMT.053: Saldo stimmt → übernommen, Saldo falsch → abgelehnt ohne Änderung", async () => {
  const { server, call } = await start();
  const bad = await call("POST", "/api/import", fx("camt053-saldo-falsch.xml"));
  assert.equal(bad.status, 400);
  assert.match(bad.body.error, /Saldo-Prüfung fehlgeschlagen/);
  assert.equal((await call("GET", "/api/transactions")).body.length, 0);
  const ok = await call("POST", "/api/import", fx("camt053-saldo-ok.xml"));
  assert.equal(ok.status, 201, JSON.stringify(ok.body));
  assert.equal(ok.body.balanceCheck, "ok");
  assert.equal(ok.body.added, 2);
  assert.equal(ok.body.pendingSkipped, 1);
  const tx = (await call("GET", "/api/transactions")).body;
  const rent = tx.find(t => t.amount === 98000);
  assert.equal(rent.counterparty, "Wohnung 1 Mieterin");
  assert.equal(rent.purpose, "Miete April Am Ring 40 W1");
  assert.equal(tx.find(t => t.amount === -9990).counterparty, "Wasserwerk Beispielheim");
  server.close();
});

test("Falsche Dateien werden verständlich abgelehnt", async () => {
  const { server, call } = await start();
  const cases = [
    [Buffer.from("PK\x03\x04abc"), /ZIP/],
    [Buffer.from("%PDF-1.7 ..."), /PDF/],
    [Buffer.from("a;b;c\n1;2;3\n"), /Format wurde nicht erkannt/],
    [Buffer.from('"Buchungstag";"Betrag"\n"31.02.25";"1,00"\n'), /kein gültiges Datum/],
    [Buffer.from('"Buchungstag";"Betrag"\n"01.02.25";"abc"\n'), /Betrag/]
  ];
  for (const [buf, re] of cases) {
    const r = await call("POST", "/api/import", buf);
    assert.equal(r.status, 400, String(buf));
    assert.match(r.body.error, re);
  }
  assert.equal((await call("POST", "/api/import", fx("sparkasse-csv-camt-v2.csv"), { Cookie: "" })).status, 401);
  server.close();
});

// ---------- Zuordnung ----------
test("Umsatz zuordnen mit Regel: offene Buchung, Regel greift auch für weitere und künftige Umsätze", async () => {
  const { server, call } = await start();
  await call("POST", "/api/import", fx("sparkasse-csv-camt-v2.csv"));
  const state = (await call("GET", "/api/state")).body;
  const p1 = state.properties[0];
  assert.equal(state.bank.unassigned, 4);
  const tx = (await call("GET", "/api/transactions")).body;
  const rentJan = tx.find(t => t.purpose.includes("Januar"));
  const r = await call("POST", `/api/transactions/${rentJan.id}/assign`, {
    propertyId: p1.id, category: "rent", rule: { field: "iban", pattern: "DE02100100100006820101", direction: "in" }
  });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.autoAssigned, 1, "Februar-Miete automatisch über die Regel");
  const after = (await call("GET", "/api/state")).body;
  const fromBank = after.properties[0].bookings.filter(b => b.transactionId);
  assert.equal(fromBank.length, 2);
  assert.ok(fromBank.every(b => b.status === "open" && b.category === "rent"), "nur offen, zählt erst nach Bestätigung");
  assert.equal(after.bank.unassigned, 2);
  // künftiger Import: Regel greift sofort
  const imp = await call("POST", "/api/import", fx("sparkasse-csv-camt-v2-teil2.csv"));
  assert.equal(imp.body.autoAssigned, 0, "Februar-Miete war doppelt, Strom passt zu keiner Regel");
  // Zuordnung lösen
  const un = await call("POST", `/api/bookings/${fromBank[0].id}/unassign`);
  assert.equal(un.status, 200);
  assert.equal((await call("GET", "/api/state")).body.bank.unassigned, 4);
  // zweimal zuordnen geht nicht
  const r2 = await call("POST", `/api/transactions/${rentJan.id}/assign`, { propertyId: p1.id, category: "rent" });
  assert.equal(r2.status, 201);
  assert.equal((await call("POST", `/api/transactions/${rentJan.id}/assign`, { propertyId: p1.id, category: "rent" })).status, 400);
  server.close();
});

test("Darlehensrate: Bestätigen nur mit Zinsanteil, wird in Zins und Tilgung aufgeteilt", async () => {
  const { server, call } = await start();
  await call("POST", "/api/import", fx("sparkasse-csv-camt-v2.csv"));
  const p1 = (await call("GET", "/api/state")).body.properties[0];
  const rate = (await call("GET", "/api/transactions")).body.find(t => t.amount === -70000);
  const { bookingId } = (await call("POST", `/api/transactions/${rate.id}/assign`, { propertyId: p1.id, category: "loan_rate" })).body;
  assert.equal((await call("POST", `/api/bookings/${bookingId}/confirm`)).status, 400, "ohne Zinsanteil abgelehnt");
  assert.equal((await call("POST", `/api/bookings/${bookingId}/confirm`, { interest: 80000 })).status, 400, "Zins größer als Rate abgelehnt");
  assert.equal((await call("POST", `/api/bookings/${bookingId}/confirm`, { interest: 41250 })).status, 200);
  const bs = (await call("GET", "/api/state")).body.properties[0].bookings.filter(b => b.transactionId === rate.id);
  assert.deepEqual(bs.map(b => [b.category, b.amount, b.status]).sort(),
    [["loan_interest", -41250, "confirmed"], ["loan_repayment", -28750, "confirmed"]]);
  assert.equal((await call("POST", `/api/bookings/${bs[0].id}/unassign`)).status, 400, "bestätigt → nicht mehr lösbar");
  server.close();
});

test("Ignorieren, zurückholen, Regeln löschen, widersprüchliche Regeln", async () => {
  const { server, call } = await start();
  await call("POST", "/api/import", fx("sparkasse-csv-camt-v2.csv"));
  const [p1, p2] = (await call("GET", "/api/state")).body.properties;
  const tx = (await call("GET", "/api/transactions")).body;
  const repair = tx.find(t => t.amount === -18450);
  assert.equal((await call("POST", `/api/transactions/${repair.id}/ignore`)).status, 200);
  assert.equal((await call("GET", "/api/transactions?status=ignored")).body.length, 1);
  assert.equal((await call("POST", `/api/transactions/${repair.id}/restore`)).status, 200);
  // zwei Regeln für denselben Mieter mit verschiedenen Häusern → Konflikt, nichts automatisch
  const jan = tx.find(t => t.purpose.includes("Januar"));
  const feb = tx.find(t => t.purpose.includes("Februar"));
  await call("POST", `/api/transactions/${jan.id}/assign`, { propertyId: p1.id, category: "rent", rule: { field: "name", pattern: "Mieter A." } });
  // Februar wurde von Regel 1 übernommen; jetzt lösen und eine widersprechende Regel anlegen
  const febBooking = (await call("GET", "/api/state")).body.properties[0].bookings.find(b => b.transactionId === feb.id);
  await call("POST", `/api/bookings/${febBooking.id}/unassign`);
  const other = tx.find(t => t.amount === -18450);
  await call("POST", `/api/transactions/${other.id}/assign`, { propertyId: p2.id, category: "repairs", rule: { field: "purpose", pattern: "Miete Februar" } });
  assert.equal((await call("GET", "/api/state")).body.bank.conflicts, 1);
  const rules = (await call("GET", "/api/rules")).body;
  assert.equal(rules.length, 2);
  assert.equal((await call("DELETE", `/api/rules/${rules[1].id}`)).status, 200);
  assert.equal((await call("GET", "/api/state")).body.bank.conflicts, 0);
  assert.equal((await call("POST", `/api/transactions/${jan.id}/assign`, { propertyId: "gibtsnicht", category: "rent" })).status, 400);
  server.close();
});

// ---------- Prüfliste ----------
const { computeChecks } = require("../../prototype/checks.js");
const Afa = require("../../prototype/afa.js");

test("Prüfliste findet offene Buchungen, Doppelbuchungen, falsches Vorzeichen, Ausreißer, fehlende AfA-Daten", () => {
  const p = {
    id: "p1", name: "Haus", ownershipShare: 100, acquisition: "inheritance", usage: "rented",
    afa: { purchaseDate: "2020-01-01", purchasePrice: 0, buildYear: 1950, landSharePercent: 20, landShareSource: "estimate" },
    loans: [{ bank: "B", number: "1" }],
    bookings: [
      { id: "a", date: "2025-01-02", amount: 50000, category: "rent", counterparty: "Mieter", text: "Miete", status: "confirmed" },
      { id: "b", date: "2025-01-04", amount: 50000, category: "rent", counterparty: "Mieter ", text: "Miete", status: "confirmed" },
      { id: "c", date: "2025-02-02", amount: 50000, category: "rent", counterparty: "Mieter", text: "Miete", status: "confirmed" },
      { id: "d", date: "2025-03-02", amount: 500000, category: "rent", counterparty: "Mieter", text: "Miete?", status: "open" },
      { id: "e", date: "2025-03-05", amount: 3000, category: "repairs", counterparty: "Handwerker", text: "Gutschrift", status: "confirmed" },
      { id: "f", date: "2024-12-30", amount: -1000, category: "utilities", counterparty: "Stadtwerke", text: "Strom", status: "confirmed" }
    ]
  };
  const items = computeChecks({ taxYear: 2025, properties: [p], bank: { unassigned: 2, conflicts: 1 } }, Afa);
  const titles = items.map(i => i.level + ": " + i.title).join("\n");
  for (const re of [/red: .*widersprüchlichen Regeln/, /yellow: 2 Kontoumsatz/, /yellow: Haus: 1 offene/, /red: Haus: Mögliche Doppelbuchung/,
    /red: Haus: Vorzeichen passt nicht/, /yellow: Haus: Ungewöhnlich hoher Betrag/, /yellow: Haus: 1 Buchung\(en\) außerhalb 2025/,
    /yellow: Haus: Darlehen ohne Zinsen/, /red: Haus: Angaben für die AfA fehlen/, /yellow: Haus: Grund-und-Boden-Anteil ist geschätzt/]) {
    assert.match(titles, re);
  }
  assert.equal(items[0].level, "red", "Rot steht oben");
  assert.equal(items.filter(i => /Doppelbuchung/.test(i.title)).length, 1, "a/b doppelt, c ist 4 Wochen später");
});

test("Prüfliste: aufgeteilte Darlehensrate gilt nicht als Doppelbuchung; saubere Daten → leer", () => {
  const p = {
    id: "p1", name: "Haus", ownershipShare: 100, acquisition: "purchase", usage: "rented",
    afa: { purchaseDate: "2020-01-01", purchasePrice: 20000000, incidentalCosts: 0, buildYear: 1990, landSharePercent: 20, landShareSource: "contract" },
    loans: [{ bank: "B", number: "1" }],
    bookings: [
      { id: "a", date: "2025-01-15", amount: -35000, category: "loan_interest", counterparty: "Bank", text: "Rate", status: "confirmed", transactionId: "t1" },
      { id: "b", date: "2025-01-15", amount: -35000, category: "loan_repayment", counterparty: "Bank", text: "Rate", status: "confirmed", transactionId: "t1" }
    ]
  };
  assert.deepEqual(computeChecks({ taxYear: 2025, properties: [p] }, Afa), []);
});

// ---------- Bearbeiten / Löschen ----------
test("Objekt bearbeiten: Änderung gespeichert und mit altem/neuem Wert protokolliert; ungültig abgelehnt", async () => {
  const { db, server, call } = await start();
  const p1 = (await call("GET", "/api/state")).body.properties[0];
  const upd = { ...p1, name: "Wohnung Lindenweg (neu)", afa: { ...p1.afa, landSharePercent: 22, landShareSource: "contract" } };
  assert.equal((await call("PUT", `/api/properties/${p1.id}`, upd)).status, 200);
  const after = (await call("GET", "/api/state")).body.properties[0];
  assert.equal(after.name, "Wohnung Lindenweg (neu)");
  assert.equal(after.afa.landSharePercent, 22);
  assert.equal(after.bookings.length, p1.bookings.length, "Buchungen bleiben");
  const log = JSON.parse(db.prepare("SELECT details FROM audit_log WHERE action = 'updated' AND entity = 'property'").get().details);
  assert.deepEqual(log.changes.name, { from: "Wohnung Lindenweg", to: "Wohnung Lindenweg (neu)" });
  assert.equal((await call("PUT", `/api/properties/${p1.id}`, { ...upd, zip: "1" })).status, 400);
  assert.equal((await call("PUT", "/api/properties/gibtsnicht", upd)).status, 404);
  server.close();
});

test("Buchung von Hand: anlegen (sofort bestätigt, Vorzeichen aus der Art), bearbeiten, löschen", async () => {
  const { db, server, call } = await start();
  const p1 = (await call("GET", "/api/state")).body.properties[0];
  const bad = await call("POST", `/api/properties/${p1.id}/bookings`, { category: "repairs", amount: -5, date: "2025-05-01", text: "x" });
  assert.equal(bad.status, 400);
  assert.equal((await call("POST", `/api/properties/${p1.id}/bookings`, { category: "loan_rate", amount: 100, date: "2025-05-01", text: "x" })).status, 400);
  const r = await call("POST", `/api/properties/${p1.id}/bookings`, { category: "repairs", amount: 12345, date: "2025-05-01", text: "Tür repariert", counterparty: "Tischler", payment: "cash" });
  assert.equal(r.status, 201);
  let b = (await call("GET", "/api/state")).body.properties[0].bookings.find(x => x.id === r.body.id);
  assert.equal(b.amount, -12345); assert.equal(b.status, "confirmed"); assert.equal(b.source, "Von Hand (bar)");
  assert.equal((await call("PUT", `/api/bookings/${b.id}`, { category: "rent", amount: 50000, date: "2025-05-02", text: "Miete Mai", counterparty: "Mieter", payment: "bank" })).status, 200);
  b = (await call("GET", "/api/state")).body.properties[0].bookings.find(x => x.id === r.body.id);
  assert.equal(b.amount, 50000, "Einnahme → positiv");
  assert.equal(b.source, "Von Hand (Überweisung)");
  assert.equal((await call("POST", `/api/properties/${p1.id}/bookings`, { category: "repairs", amount: 100, date: "2025-05-01", text: "ohne Zahlungsart" })).status, 400);
  assert.equal((await call("DELETE", `/api/bookings/${b.id}`)).body.result, "deleted");
  assert.ok(!(await call("GET", "/api/state")).body.properties[0].bookings.some(x => x.id === b.id), "ausgeblendet");
  assert.ok(db.prepare("SELECT deleted_at FROM bookings WHERE id = ?").get(b.id).deleted_at, "nur ausgeblendet, nicht entfernt");
  assert.equal((await call("PUT", `/api/bookings/${b.id}`, { category: "rent", amount: 1, date: "2025-05-02", text: "x" })).status, 404);
  server.close();
});

test("Buchung aus Kontoauszug: Datum/Betrag gesperrt; Löschen gibt Umsatz frei (auch aufgeteilte Rate)", async () => {
  const { server, call } = await start();
  await call("POST", "/api/import", fx("sparkasse-csv-camt-v2.csv"));
  const p1 = (await call("GET", "/api/state")).body.properties[0];
  const rate = (await call("GET", "/api/transactions")).body.find(t => t.amount === -70000);
  const { bookingId } = (await call("POST", `/api/transactions/${rate.id}/assign`, { propertyId: p1.id, category: "loan_rate" })).body;
  await call("POST", `/api/bookings/${bookingId}/confirm`, { interest: 40000 });
  const bs = (await call("GET", "/api/state")).body.properties[0].bookings.filter(b => b.transactionId === rate.id);
  assert.equal(bs.length, 2);
  const interest = bs.find(b => b.category === "loan_interest");
  assert.equal((await call("PUT", `/api/bookings/${interest.id}`, { category: "loan_interest", amount: 1, text: "x" })).status, 400);
  assert.equal((await call("PUT", `/api/bookings/${interest.id}`, { category: "loan_interest", date: "2025-01-01", text: "x" })).status, 400);
  assert.equal((await call("PUT", `/api/bookings/${interest.id}`, { category: "loan_interest", text: "Zinsen Januar" })).status, 200);
  assert.equal((await call("DELETE", `/api/bookings/${interest.id}`)).body.result, "released");
  const st = (await call("GET", "/api/state")).body;
  assert.equal(st.properties[0].bookings.filter(b => b.transactionId === rate.id).length, 0, "Zins und Tilgung beide weg");
  assert.equal(st.bank.unassigned, 4, "Umsatz wieder offen");
  server.close();
});

test("Objekt löschen: ausgeblendet, Umsätze frei, Regeln weg, keine neuen Zuordnungen mehr", async () => {
  const { server, call } = await start();
  await call("POST", "/api/import", fx("sparkasse-csv-camt-v2.csv"));
  const p1 = (await call("GET", "/api/state")).body.properties[0];
  const tx = (await call("GET", "/api/transactions")).body.find(t => t.purpose.includes("Januar"));
  await call("POST", `/api/transactions/${tx.id}/assign`, { propertyId: p1.id, category: "rent", rule: { field: "name", pattern: "Mieter A." } });
  assert.equal((await call("GET", "/api/rules")).body.length, 1);
  assert.equal((await call("DELETE", `/api/properties/${p1.id}`)).status, 200);
  const st = (await call("GET", "/api/state")).body;
  assert.equal(st.properties.length, 2);
  assert.equal(st.bank.unassigned, 4);
  assert.equal((await call("GET", "/api/rules")).body.length, 0);
  assert.equal((await call("POST", `/api/transactions/${tx.id}/assign`, { propertyId: p1.id, category: "rent" })).status, 404);
  assert.equal((await call("DELETE", `/api/properties/${p1.id}`)).status, 404);
  server.close();
});
