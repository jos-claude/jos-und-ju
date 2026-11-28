// Benutzer verwalten (auf dem Server in der Konsole):
//   npm run user -- anlegen <name>
//   npm run user -- passwort <name>
// Das Passwort wird verdeckt abgefragt (oder für Skripte aus der Variable IMMO_PASSWORD gelesen).
"use strict";

const readline = require("node:readline");
const store = require("./db");
const auth = require("./auth");
const config = require("./config");

function askHidden(question) {
  if (process.env.IMMO_PASSWORD) return Promise.resolve(process.env.IMMO_PASSWORD);
  return new Promise(resolve => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl.stdoutMuted = false;
    rl._writeToOutput = s => { if (!rl.stdoutMuted) rl.output.write(s); };
    rl.question(question, answer => { rl.close(); process.stdout.write("\n"); resolve(answer); });
    rl.stdoutMuted = true;
  });
}

async function main() {
  const [cmd, name] = process.argv.slice(2);
  if (!["anlegen", "passwort"].includes(cmd) || !name) {
    console.log("Aufruf: npm run user -- anlegen <name>   oder   npm run user -- passwort <name>");
    process.exit(1);
  }
  const db = store.open(config.dbPath);
  const pw = await askHidden(`Neues Passwort für ${name} (mind. ${auth.MIN_PASSWORD_LENGTH} Zeichen): `);
  const pw2 = process.env.IMMO_PASSWORD ? pw : await askHidden("Passwort wiederholen: ");
  if (pw !== pw2) { console.log("Die Passwörter stimmen nicht überein."); process.exit(1); }
  if (cmd === "anlegen") await auth.addUser(db, name, pw);
  else await auth.setPassword(db, name, pw);
  console.log(cmd === "anlegen" ? `Benutzer ${name} angelegt.` : `Passwort für ${name} geändert. Alle Geräte wurden abgemeldet.`);
}

main().catch(e => { console.error("Fehler: " + e.message); process.exit(1); });
