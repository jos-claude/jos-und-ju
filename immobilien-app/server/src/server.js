// Webserver: liefert die Oberfläche aus prototype/ und die API unter /api.
// Noch OHNE Login (kommt in Etappe 2, Schritt 2) – daher nur lokal und nur mit Beispieldaten nutzen.
"use strict";

const express = require("express");
const path = require("node:path");
const store = require("./db");

function createApp(db) {
  const app = express();
  app.disable("x-powered-by");
  app.use((req, res, next) => {
    res.set({
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "same-origin",
      "X-Frame-Options": "DENY",
      "Content-Security-Policy": "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; frame-ancestors 'none'"
    });
    next();
  });
  app.use(express.json({ limit: "100kb" }));

  // Schaltet die Oberfläche in den Server-Modus (statt Speicherung im Browser)
  app.get("/config.js", (req, res) => {
    res.type("application/javascript").send("window.IMMO_API = true;\n");
  });

  app.get("/api/state", (req, res) => res.json(store.getState(db)));

  app.post("/api/properties", (req, res) => {
    const id = store.createProperty(db, req.body || {});
    res.status(201).json({ id });
  });

  app.post("/api/bookings/:id/confirm", (req, res) => {
    const changed = store.confirmBooking(db, req.params.id);
    res.json({ ok: true, changed });
  });

  app.use("/api", (req, res) => res.status(404).json({ error: "Nicht gefunden" }));

  app.use(express.static(path.join(__dirname, "..", "..", "prototype"), { index: "index.html" }));

  // Fehler: verständliche Meldung, keine internen Details
  app.use((err, req, res, next) => {
    const status = err.status || (err.type === "entity.parse.failed" ? 400 : 500);
    if (status >= 500) console.error(err);
    res.status(status).json({ error: status >= 500 ? "Interner Fehler" : err.message });
  });
  return app;
}

module.exports = { createApp };

if (require.main === module) {
  const config = require("./config");
  const db = store.open(config.dbPath);
  if (process.argv.includes("--seed")) require("./seed").seed(db);
  createApp(db).listen(config.port, config.host, () => {
    console.log(`Immobilien-App läuft auf http://${config.host}:${config.port}`);
  });
}
