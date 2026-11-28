"use strict";
const path = require("node:path");
module.exports = {
  port: Number(process.env.PORT) || 3000,
  // Standard: nur lokal erreichbar. Auf dem Server liegt Caddy (HTTPS) davor.
  host: process.env.HOST || "127.0.0.1",
  dbPath: process.env.DB_PATH || path.join(__dirname, "..", "data", "immo.db"),
  // Unveränderte Originale (Kontoauszüge, später Belege)
  originalsDir: process.env.ORIGINALS_DIR || path.join(__dirname, "..", "data", "originals"),
  backupDir: process.env.BACKUP_DIR || path.join(__dirname, "..", "data", "backups"),
  // Welche Proxys der Adresse der Besucher vertrauen dürfen (Docker: "uniquelocal")
  trustProxy: process.env.TRUST_PROXY || "loopback",
  // Cookie nur über HTTPS senden. Nur für lokale Tests ohne HTTPS auf "false" setzen.
  secureCookies: process.env.SECURE_COOKIES !== "false"
};
