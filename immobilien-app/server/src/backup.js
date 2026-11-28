// Tägliches Backup: konsistente Kopie der Datenbank + neue Originaldateien.
// Aufruf: node src/backup.js   (auf dem Server per cron, siehe ANLEITUNG-SERVER.md)
// Behält die Datenbank-Backups der letzten 30 Tage. Originale werden nie gelöscht (sie ändern sich nicht).
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const Database = require("better-sqlite3");
const config = require("./config");

const KEEP_DAYS = 30;

async function backup({ dbPath = config.dbPath, originalsDir = config.originalsDir, backupDir = config.backupDir } = {}) {
  fs.mkdirSync(backupDir, { recursive: true, mode: 0o700 });
  const stamp = new Date().toISOString().slice(0, 10);
  const target = path.join(backupDir, `immo-${stamp}.db`);
  const db = new Database(dbPath, { readonly: true, fileMustExist: true });
  await db.backup(target + ".tmp");             // sicher auch während die App läuft
  db.close();
  fs.renameSync(target + ".tmp", target);

  // Prüfen, ob das Backup lesbar ist
  const check = new Database(target, { readonly: true });
  const ok = check.pragma("integrity_check", { simple: true });
  const props = check.prepare("SELECT COUNT(*) AS n FROM properties").get().n;
  check.close();
  if (ok !== "ok") throw new Error("Backup ist beschädigt: " + ok);

  // Originale: nur neue Dateien kopieren
  let copied = 0;
  if (fs.existsSync(originalsDir)) {
    const dest = path.join(backupDir, "originals");
    fs.mkdirSync(dest, { recursive: true });
    for (const f of fs.readdirSync(originalsDir)) {
      if (!fs.existsSync(path.join(dest, f))) { fs.copyFileSync(path.join(originalsDir, f), path.join(dest, f)); copied++; }
    }
  }

  // Alte Datenbank-Backups löschen
  const limit = Date.now() - KEEP_DAYS * 86400000;
  let removed = 0;
  for (const f of fs.readdirSync(backupDir)) {
    const m = /^immo-(\d{4}-\d{2}-\d{2})\.db$/.exec(f);
    if (m && Date.parse(m[1]) < limit) { fs.unlinkSync(path.join(backupDir, f)); removed++; }
  }
  return { file: target, properties: props, originalsCopied: copied, removed };
}

module.exports = { backup };

if (require.main === module) {
  backup().then(r => {
    console.log(`${new Date().toISOString()} Backup OK: ${r.file} (${r.properties} Objekte, ${r.originalsCopied} neue Originale, ${r.removed} alte Backups gelöscht)`);
  }).catch(e => { console.error(`${new Date().toISOString()} BACKUP FEHLGESCHLAGEN: ${e.message}`); process.exit(1); });
}
