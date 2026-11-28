// Webserver: liefert die Oberfläche aus prototype/ und die API unter /api.
// Alle Daten-Adressen (/api/...) brauchen eine Anmeldung. Nur Login und Abfrage "wer bin ich" sind offen.
"use strict";

const express = require("express");
const path = require("node:path");
const store = require("./db");
const auth = require("./auth");
const bankImport = require("./bank-import");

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
  if (opts.trustProxy) app.set("trust proxy", "loopback"); // hinter Caddy auf demselben Server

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

  app.post("/api/bookings/:id/confirm", (req, res) => {
    const changed = store.confirmBooking(db, req.params.id);
    res.json({ ok: true, changed });
  });

  // ---------- Kontoauszug-Import ----------
  app.post("/api/import", express.raw({ type: "application/octet-stream", limit: "5mb" }), (req, res) => {
    const filename = decodeURIComponent(req.get("x-filename") || "auszug");
    const result = bankImport.importFile(db, req.body, filename, { originalsDir: opts.originalsDir, user: req.user.username });
    res.status(201).json(result);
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
    console.log("Hinweis: Es gibt noch keinen Benutzer. Anlegen mit: npm run user -- anlegen <name>");
  }
  createApp(db, { originalsDir: config.originalsDir, secureCookies: config.secureCookies, trustProxy: true })
    .listen(config.port, config.host, () => {
      console.log(`Immobilien-App läuft auf http://${config.host}:${config.port}`);
    });
}
