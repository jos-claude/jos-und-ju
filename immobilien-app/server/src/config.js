"use strict";
const path = require("node:path");
module.exports = {
  port: Number(process.env.PORT) || 3000,
  // Standard: nur lokal erreichbar. Auf dem Server liegt Caddy (HTTPS) davor.
  host: process.env.HOST || "127.0.0.1",
  dbPath: process.env.DB_PATH || path.join(__dirname, "..", "data", "immo.db")
};
