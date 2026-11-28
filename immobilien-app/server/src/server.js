// Webserver: liefert die Oberfläche aus prototype/ und die API unter /api.
// Alle Daten-Adressen (/api/...) brauchen eine Anmeldung. Nur Login und Abfrage "wer bin ich" sind offen.
"use strict";

const express = require("express");
const path = require("node:path");
const store = require("./db");
const auth = require("./auth");
const bankImport = require("./bank-import");
const assign = require("./assign");
const edit = require("./edit");

// Einfache Bremse gegen Passwort-Raten von einer Adresse aus (zusätzlich zur Sperre pro Benutzer)
function ipLimiter(max, windowMs) {
  const hits = new Map();
  return (req, res, next) => {
    const now = Date.now();
    const list = (hits.get(req.ip) || []).filter(t => now - t < windowMs);
    if (list.length >= max) return res.status(429).json({ error: "Zu viele Anmeldeversuche. Bitte später erneut versuchen." });
    list.push(now); hits.set(req.ip, list);
    next();
  };
}

function createApp(db, opts = {}) {
  const secureCookies = opts.secureCookies !== false;
  const app = express();
  app.disable("x-powered-by");
  if (opts.trustProxy) app.set("trust proxy", opts.trustProxy); // Caddy sitzt davor

  app.use((req, res, next) => {
    res.set({
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "same-origin",
      "X-Frame-Options": "DENY",
      "Content-Security-Policy": "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; frame-ancestors 'none'; form-action 'self'"
    });
    if (req.path.startsWith("/api/")) res.set("Cache-Control", "no-store");
    next();
  });

  // Schutz vor Anfragen fremder Webseiten: ändernde Anfragen nur von der eigenen Adresse
  app.use("/api", (req, res, next) => {
    if (req.method === "GET") return next();
    const origin = req.get("origin");
    if (!origin) return next();
    let sameHost = false;
    try { sameHost = new URL(origin).host === req.get("host"); } catch (e) { /* ungültige Herkunft */ }
    if (!sameHost) return res.status(403).json({ error: "Nicht erlaubt" });
    next();
  });

  app.use("/api", express.json({ limit: "100kb" }));

  // Schaltet die Oberfläche in den Server-Modus (statt Speicherung im Browser)
  app.get("/config.js", (req, res) => {
    res.type("application/javascript").send("window.IMMO_API = true;\n");
  });

  // ---------- Anmeldung ----------
  app.post("/api/login", ipLimiter(20, 15 * 60 * 1000), async (req, res, next) => {
    try {
      const { username, password } = req.body || {};
      const r = await auth.login(db, username, password);
      if (!r.ok) return res.status(r.status).json({ error: r.error });
      res.set("Set-Cookie", auth.cookieHeader(r.token, secureCookies));
      res.json({ user: r.user });
    } catch (e) { next(e); }
  });
  app.post("/api/logout", (req, res) => {
    auth.logout(db, req);
    res.set("Set-Cookie", auth.cookieHeader("", secureCookies));
    res.json({ ok: true });
  });
  app.get("/api/me", (req, res) => {
    const user = auth.sessionUser(db, req);
    if (!user) return res.status(401).json({ error: "Nicht angemeldet" });
    res.json({ user: { username: user.username } });
  });

  // Ab hier nur mit Anmeldung
  app.use("/api", (req, res, next) => {
    const user = auth.sessionUser(db, req);
    if (!user) return res.status(401).json({ error: "Bitte anmelden." });
    req.user = user;
    next();
  });

  // ---------- Objekte und Buchungen ----------
  app.get("/api/state", (req, res) => res.json(store.getState(db)));

  app.post("/api/properties", (req, res) => {
    const id = store.createProperty(db, req.body || {});
    res.status(201).json({ id });
  });

  app.put("/api/properties/:id", (req, res) => {
    edit.updateProperty(db, req.params.id, req.body || {}, req.user.username);
    res.json({ ok: true });
  });
  app.delete("/api/properties/:id", (req, res) => {
    edit.deleteProperty(db, req.params.id, req.user.username);
    res.json({ ok: true });
  });
  app.post("/api/properties/:id/bookings", (req, res) => {
    const id = edit.createManualBooking(db, req.params.id, req.body || {}, req.user.username);
    res.status(201).json({ id });
  });
  app.put("/api/bookings/:id", (req, res) => {
    const changed = edit.updateBooking(db, req.params.id, req.body || {}, req.user.username);
    res.json({ ok: true, changed });
  });
  app.delete("/api/bookings/:id", (req, res) => {
    const result = edit.deleteBooking(db, req.params.id, req.user.username);
    res.json({ ok: true, result });
  });

  app.post("/api/bookings/:id/confirm", (req, res) => {
    const interest = req.body && req.body.interest != null ? req.body.interest : undefined;
    const changed = store.confirmBooking(db, req.params.id, { interest });
    res.json({ ok: true, changed });
  });
  app.post("/api/bookings/:id/unassign", (req, res) => {
    assign.unassignBooking(db, req.params.id, req.user.username);
    res.json({ ok: true });
  });

  // ---------- Zuordnung und Regeln ----------
  // body: { propertyId, category, rule?: { field: 'iban'|'name'|'purpose', pattern, direction } }
  app.post("/api/transactions/:id/assign", (req, res) => {
    const { propertyId, category, rule } = req.body || {};
    const user = req.user.username;
    const result = db.transaction(() => {
      const bookingId = assign.assignTransaction(db, req.params.id, propertyId, category, { user });
      let ruleId = null, auto = { assigned: 0, conflicts: 0 };
      if (rule) {
        ruleId = assign.addRule(db, { ...rule, propertyId, category }, user);
        auto = assign.applyRules(db, user);
      }
      return { bookingId, ruleId, autoAssigned: auto.assigned };
    })();
    res.status(201).json(result);
  });
  app.post("/api/transactions/:id/ignore", (req, res) => {
    assign.ignoreTransaction(db, req.params.id, req.user.username);
    res.json({ ok: true });
  });
  app.post("/api/transactions/:id/restore", (req, res) => {
    assign.restoreTransaction(db, req.params.id, req.user.username);
    res.json({ ok: true });
  });
  app.get("/api/rules", (req, res) => res.json(assign.listRules(db)));
  app.delete("/api/rules/:id", (req, res) => {
    assign.deleteRule(db, Number(req.params.id), req.user.username);
    res.json({ ok: true });
  });

  // ---------- Kontoauszug-Import ----------
  app.post("/api/import", express.raw({ type: "application/octet-stream", limit: "5mb" }), (req, res) => {
    const filename = decodeURIComponent(req.get("x-filename") || "auszug");
    const result = bankImport.importFile(db, req.body, filename, { originalsDir: opts.originalsDir, user: req.user.username });
    const auto = assign.applyRules(db, req.user.username);
    res.status(201).json({ ...result, autoAssigned: auto.assigned, ruleConflicts: auto.conflicts });
  });
  app.get("/api/imports", (req, res) => res.json(bankImport.listImports(db)));
  app.get("/api/transactions", (req, res) => {
    const status = ["unassigned", "assigned", "ignored"].includes(req.query.status) ? req.query.status : "unassigned";
    res.json(bankImport.listTransactions(db, status));
  });

  app.use("/api", (req, res) => res.status(404).json({ error: "Nicht gefunden" }));

  app.use(express.static(path.join(__dirname, "..", "..", "prototype"), { index: "index.html" }));

  // Fehler: verständliche Meldung, keine internen Details
  app.use((err, req, res, next) => {
    let status = err.status || err.statusCode || 500;
    if (err.type === "entity.parse.failed") status = 400;
    if (err.type === "entity.too.large") { status = 413; err.message = "Die Datei ist zu groß (höchstens 5 MB)."; }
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
  if (!db.prepare("SELECT COUNT(*) AS n FROM users").get().n) {
    console.log("Hinweis: Es gibt noch keinen Benutzer. Anlegen mit: npm run user -- anlegen <name>  (mit Docker: docker compose exec app node src/user.js anlegen <name>)");
  }
  const server = createApp(db, { originalsDir: config.originalsDir, secureCookies: config.secureCookies, trustProxy: config.trustProxy })
    .listen(config.port, config.host, () => {
      console.log(`Immobilien-App läuft auf http://${config.host}:${config.port}`);
    });
  // Sauber beenden (docker stop / Neustart): offene Anfragen fertig, Datenbank schließen
  const shutdown = () => { server.close(() => { db.close(); process.exit(0); }); setTimeout(() => process.exit(0), 5000).unref(); };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}
