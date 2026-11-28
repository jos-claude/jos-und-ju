"use strict";
const test = require("node:test");
const assert = require("node:assert");
const store = require("../src/db");
const { seed } = require("../src/seed");
const { createApp } = require("../src/server");

async function start() {
  const db = store.open(":memory:");
  seed(db);
  const server = createApp(db).listen(0, "127.0.0.1");
  await new Promise(r => server.once("listening", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, url, body) => {
    const res = await fetch(base + url, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, body: await res.json().catch(() => null), headers: res.headers };
  };
  return { db, server, call, base };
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
  assert.equal((await fetch(base + "/api/gibtsnicht")).status, 404);
  const broken = await fetch(base + "/api/properties", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{kaputt" });
  assert.equal(broken.status, 400);
  server.close();
});
