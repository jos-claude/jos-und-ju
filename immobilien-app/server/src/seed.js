// Füllt eine LEERE Datenbank mit den erfundenen Beispieldaten aus prototype/sample-data.js.
// Nur zum Testen. Mit echten Daten nie ausführen (bricht ab, wenn schon Objekte da sind).
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const store = require("./db");

function loadSample() {
  const file = path.join(__dirname, "..", "..", "prototype", "sample-data.js");
  const ctx = { window: {} };
  vm.runInNewContext(fs.readFileSync(file, "utf8"), ctx);
  return ctx.window.SAMPLE_DATA;
}

function seed(db) {
  const count = db.prepare("SELECT COUNT(*) AS n FROM properties").get().n;
  if (count > 0) return false;
  const sample = loadSample();
  db.transaction(() => {
    for (const p of sample.properties) {
      const id = store.createProperty(db, p, { source: "Beispieldaten" });
      for (const b of p.bookings) store.addBooking(db, id, b, "Beispieldaten");
    }
  })();
  return true;
}

module.exports = { seed };

if (require.main === module) {
  const config = require("./config");
  const db = store.open(config.dbPath);
  console.log(seed(db) ? "Beispieldaten eingespielt." : "Datenbank ist nicht leer – nichts geändert.");
}
