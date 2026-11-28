// Login: Passwörter nur als Argon2id-Hash, Sperre nach Fehlversuchen, Sitzung per Cookie.
// Im Cookie steht nur eine Zufallszahl; in der Datenbank nur deren SHA-256-Hash.
"use strict";

const argon2 = require("argon2");
const crypto = require("node:crypto");

const MAX_FAILED = 5;                      // Fehlversuche bis zur Sperre
const LOCK_MINUTES = 15;                   // Dauer der Sperre
const SESSION_DAYS = 14;                   // Sitzung läuft ab, wenn so lange nicht benutzt
const MIN_PASSWORD_LENGTH = 12;
const COOKIE = "immo_sid";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
`;

function init(db) { db.exec(SCHEMA); }
function sha256(s) { return crypto.createHash("sha256").update(s).digest("hex"); }
function inMinutes(m) { return new Date(Date.now() + m * 60000).toISOString(); }

// Für unbekannte Benutzernamen trotzdem einen Hash prüfen, damit die Antwortzeit nichts verrät.
let dummyHash = null;
async function getDummyHash() { return dummyHash || (dummyHash = await argon2.hash(crypto.randomBytes(16).toString("hex"))); }

async function addUser(db, username, password) {
  username = String(username || "").trim();
  if (!/^[A-Za-z0-9._-]{2,40}$/.test(username)) throw new Error("Benutzername: 2 bis 40 Zeichen, nur Buchstaben, Ziffern, Punkt, Strich");
  if (String(password || "").length < MIN_PASSWORD_LENGTH) throw new Error(`Passwort muss mindestens ${MIN_PASSWORD_LENGTH} Zeichen haben`);
  const hash = await argon2.hash(password, { type: argon2.argon2id });
  db.prepare("INSERT INTO users (username, password_hash, created_at) VALUES (?, ?, ?)")
    .run(username, hash, new Date().toISOString());
}

async function setPassword(db, username, password) {
  if (String(password || "").length < MIN_PASSWORD_LENGTH) throw new Error(`Passwort muss mindestens ${MIN_PASSWORD_LENGTH} Zeichen haben`);
  const hash = await argon2.hash(password, { type: argon2.argon2id });
  const r = db.prepare("UPDATE users SET password_hash = ?, failed_attempts = 0, locked_until = NULL WHERE username = ?").run(hash, username);
  if (!r.changes) throw new Error("Benutzer nicht gefunden");
  const u = db.prepare("SELECT id FROM users WHERE username = ?").get(username);
  db.prepare("DELETE FROM sessions WHERE user_id = ?").run(u.id); // alle Geräte abmelden
}

// Ergebnis: { ok: true, token, user } oder { ok: false, error, status }
async function login(db, username, password) {
  const generic = { ok: false, status: 401, error: "Benutzername oder Passwort falsch." };
  const user = db.prepare("SELECT * FROM users WHERE username = ?").get(String(username || "").trim());
  if (!user) { await argon2.verify(await getDummyHash(), String(password || "")).catch(() => false); return generic; }

  if (user.locked_until && user.locked_until > new Date().toISOString()) {
    return { ok: false, status: 429, error: `Zu viele Fehlversuche. Die Anmeldung ist bis ${new Date(user.locked_until).toLocaleTimeString("de-DE", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit" })} Uhr gesperrt.` };
  }
  const valid = await argon2.verify(user.password_hash, String(password || "")).catch(() => false);
  if (!valid) {
    const failed = user.failed_attempts + 1;
    const lock = failed >= MAX_FAILED ? inMinutes(LOCK_MINUTES) : null;
    db.prepare("UPDATE users SET failed_attempts = ?, locked_until = ? WHERE id = ?")
      .run(lock ? 0 : failed, lock, user.id);
    if (lock) return { ok: false, status: 429, error: `Zu viele Fehlversuche. Die Anmeldung ist für ${LOCK_MINUTES} Minuten gesperrt.` };
    return generic;
  }
  db.prepare("UPDATE users SET failed_attempts = 0, locked_until = NULL WHERE id = ?").run(user.id);
  const token = crypto.randomBytes(32).toString("hex");
  db.prepare("INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)")
    .run(sha256(token), user.id, new Date().toISOString(), inMinutes(SESSION_DAYS * 24 * 60));
  db.prepare("DELETE FROM sessions WHERE expires_at < ?").run(new Date().toISOString());
  return { ok: true, token, user: { username: user.username } };
}

function readCookie(req) {
  const header = req.headers.cookie || "";
  for (const part of header.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === COOKIE) return v.join("=");
  }
  return null;
}

function sessionUser(db, req) {
  const token = readCookie(req);
  if (!token || !/^[0-9a-f]{64}$/.test(token)) return null;
  const row = db.prepare(`SELECT s.token_hash, s.expires_at, u.id, u.username FROM sessions s
    JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`).get(sha256(token));
  if (!row || row.expires_at < new Date().toISOString()) return null;
  // Gleitender Ablauf: bei Nutzung verlängern
  db.prepare("UPDATE sessions SET expires_at = ? WHERE token_hash = ?").run(inMinutes(SESSION_DAYS * 24 * 60), row.token_hash);
  return { id: row.id, username: row.username };
}

function logout(db, req) {
  const token = readCookie(req);
  if (token) db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(sha256(token));
}

function cookieHeader(token, secure) {
  const attrs = [`${COOKIE}=${token}`, "Path=/", "HttpOnly", "SameSite=Strict", `Max-Age=${token ? SESSION_DAYS * 86400 : 0}`];
  if (secure) attrs.push("Secure");
  return attrs.join("; ");
}

module.exports = { init, addUser, setPassword, login, logout, sessionUser, cookieHeader, MAX_FAILED, MIN_PASSWORD_LENGTH };
