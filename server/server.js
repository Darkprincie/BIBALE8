#!/usr/bin/env node
/* BIBALE8 sync server v3 — SQLite database, per-owner accounts, email reset, admin control center.
 *
 * Run:  node server/server.js          (Node >= 22 recommended for built-in node:sqlite; Node 24 ideal)
 * Env:  PORT (8787)
 *       BIBALE8_DB (sqlite path, default server/bibale8.db; on Render mount a disk and set /data/bibale8.db)
 *       ADMIN_EMAILS (comma list — those emails get the admin/control-center role at registration)
 *       BIBALE8_APP_DIR (static app folder, default ../app)
 *       PUBLIC_URL (e.g. https://bibale8.onrender.com — used in password-reset emails)
 *       SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS, SMTP_FROM, SMTP_FROM_NAME
 *         (optional: when unset, reset links are logged to the server console instead of emailed)
 *
 * Accounts & privacy:
 *   - Passwords: scrypt + per-user salt. Sessions: random tokens, only SHA-256 hashes stored, 30-day expiry.
 *   - Garden documents are per-user rows: an account can only ever read/write its OWN garden.
 *   - Disabled accounts cannot log in and their sessions are revoked immediately.
 *   - Password reset: single-use token (hash stored, 1-hour expiry), delivered by email.
 *   - Failed logins lock the account for 15 minutes after 5 attempts.
 *
 * API:
 *   POST /api/register {email,password,name,household,village,phone}  -> {token,user,rev}
 *   POST /api/login    {email,password}                               -> {token,user,rev}
 *   POST /api/logout                                                  (revoke this session)
 *   GET  /api/me                                                      -> {user,rev}
 *   GET  /api/sync  /  PUT /api/sync {rev,doc}                         (own garden only, 409 if stale)
 *   GET  /api/sessions  /  DELETE /api/sessions/:id  /  POST /api/sessions/revoke-others
 *   POST /api/password/change {currentPassword,newPassword}
 *   POST /api/password-reset/request {email}        (generic response; mails a single-use link)
 *   POST /api/password-reset/confirm {token,newPassword}
 *   GET  /api/announcements  /  POST /api/announcements (admin)
 *   Admin control center:
 *   GET  /api/admin/overview                                    -> {totals, users[]}
 *   POST /api/admin/users/:id/status {status:"active"|"disabled"}
 *   POST /api/admin/users/:id/reset-password {newPassword?}     -> sets or generates a temp password
 *   DELETE /api/admin/users/:id                                 (admin only, not self)
 *   GET  /api/admin/audit                                       -> recent admin/security audit entries
 *   GET  /api/health                                            -> {ok,version,database}
 * Also serves the BIBALE8 web app (app/). One process = full deployment.
 */
"use strict";
const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
let DatabaseSync;
try { ({ DatabaseSync } = require("node:sqlite")); }
catch (e) { console.error("node:sqlite unavailable — run with Node >= 22 (Node 24 recommended)."); process.exit(1); }

const PORT = parseInt(process.env.PORT || "8787", 10);
const DB_PATH = process.env.BIBALE8_DB || path.join(__dirname, "bibale8.db");
const LEGACY_JSON = process.env.BIBALE8_DATA || path.join(__dirname, "data.json");
const APP_DIR = process.env.BIBALE8_APP_DIR || path.join(__dirname, "..", "app");
const PUBLIC_URL = (process.env.PUBLIC_URL || "").replace(/\/$/, "");
const ADMIN_EMAILS = new Set((process.env.ADMIN_EMAILS || "").split(",").map(s => s.trim().toLowerCase()).filter(Boolean));
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".webmanifest": "application/manifest+json", ".png": "image/png", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json" };

fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
const db = new DatabaseSync(DB_PATH);
db.exec("PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;");
db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT DEFAULT '', household TEXT DEFAULT '', village TEXT DEFAULT '', phone TEXT DEFAULT '',
  pass_salt TEXT NOT NULL, pass_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user' CHECK(role IN ('admin','user')),
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','disabled')),
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until INTEGER,
  last_login_at TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL, expires_at INTEGER NOT NULL, user_agent TEXT DEFAULT ''
);
CREATE TABLE IF NOT EXISTS garden_docs (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  rev INTEGER NOT NULL DEFAULT 0,
  doc_json TEXT,
  updated_at TEXT
);
CREATE TABLE IF NOT EXISTS announcements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL, body TEXT NOT NULL, date TEXT NOT NULL,
  created_at TEXT NOT NULL, created_by INTEGER REFERENCES users(id) ON DELETE SET NULL
);
CREATE TABLE IF NOT EXISTS password_resets (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL, used_at TEXT, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_user_id INTEGER, actor_email TEXT DEFAULT '',
  action TEXT NOT NULL, target TEXT DEFAULT '', detail TEXT DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_resets_user ON password_resets(user_id);
`);

/* ---- one-time import from the old v2 JSON store ---- */
(function migrateLegacy() {
  const n = db.prepare("SELECT COUNT(*) c FROM users").get().c;
  if (n > 0 || !fs.existsSync(LEGACY_JSON)) return;
  try {
    const old = JSON.parse(fs.readFileSync(LEGACY_JSON, "utf8"));
    const insUser = db.prepare("INSERT INTO users(email,name,household,village,phone,pass_salt,pass_hash,role,status,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)");
    const insDoc = db.prepare("INSERT INTO garden_docs(user_id,rev,doc_json,updated_at) VALUES(?,?,?,?)");
    for (const u of Object.values(old.users || {})) {
      const r = insUser.run(u.email, u.name || "", u.household || "", u.village || "", u.phone || "", u.salt, u.passHash,
        (u.admin || ADMIN_EMAILS.has(u.email)) ? "admin" : "user", "active", u.createdAt || new Date().toISOString());
      if (u.doc) insDoc.run(Number(r.lastInsertRowid), u.rev || 0, JSON.stringify(u.doc), u.docAt || null);
    }
    const insAnn = db.prepare("INSERT INTO announcements(title,body,date,created_at) VALUES(?,?,?,?)");
    for (const a of (old.announcements || [])) insAnn.run(a.title, a.body, a.date, a.date);
    console.log("Migrated legacy JSON store into SQLite (" + Object.keys(old.users || {}).length + " users). Old file kept as backup.");
  } catch (e) { console.error("Legacy migration skipped:", e.message); }
})();

const q = {
  userByEmail: db.prepare("SELECT * FROM users WHERE email = ? COLLATE NOCASE"),
  userById: db.prepare("SELECT * FROM users WHERE id = ?"),
  sessionUser: db.prepare("SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?"),
  docGet: db.prepare("SELECT * FROM garden_docs WHERE user_id = ?"),
  docPut: db.prepare("INSERT INTO garden_docs(user_id,rev,doc_json,updated_at) VALUES(?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET rev=excluded.rev, doc_json=excluded.doc_json, updated_at=excluded.updated_at"),
  audit: db.prepare("INSERT INTO audit_log(actor_user_id,actor_email,action,target,detail,created_at) VALUES(?,?,?,?,?,?)"),
  annList: db.prepare("SELECT title,body,date FROM announcements ORDER BY id DESC LIMIT 100"),
};
function audit(actor, action, target, detail) {
  try { q.audit.run(actor ? actor.id : null, actor ? actor.email : "", action, String(target || ""), String(detail || "").slice(0, 500), new Date().toISOString()); } catch (e) {}
}
function hashPass(pass, salt) { return crypto.scryptSync(pass, salt, 64).toString("hex"); }
function sha256(s) { return crypto.createHash("sha256").update(String(s)).digest("hex"); }
function isAdmin(u) { return u && (u.role === "admin" || ADMIN_EMAILS.has(u.email)); }
function pub(u) {
  return { id: u.id, email: u.email, name: u.name, household: u.household, village: u.village, phone: u.phone || "", role: isAdmin(u) ? "admin" : "user", admin: isAdmin(u), status: u.status, createdAt: u.created_at, lastLoginAt: u.last_login_at || null };
}
function send(res, code, obj) {
  res.writeHead(code, { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Content-Type, Authorization", "Access-Control-Allow-Methods": "GET,POST,PUT,DELETE,OPTIONS" });
  res.end(JSON.stringify(obj));
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = ""; let tooBig = false;
    req.on("data", c => { data += c; if (data.length > 5 * 1024 * 1024) tooBig = true; });
    req.on("end", () => { if (tooBig) return reject(new Error("Too large (max 5 MB — compress photos first)")); try { resolve(data ? JSON.parse(data) : {}); } catch (e) { reject(new Error("Invalid JSON")); } });
  });
}
function createSession(u, req) {
  const token = crypto.randomBytes(32).toString("hex");
  db.prepare("DELETE FROM sessions WHERE expires_at <= ?").run(Date.now());
  db.prepare("INSERT INTO sessions(token_hash,user_id,created_at,expires_at,user_agent) VALUES(?,?,?,?,?)")
    .run(sha256(token), u.id, new Date().toISOString(), Date.now() + 30 * 86400000, String((req.headers["user-agent"] || "")).slice(0, 200));
  return token;
}
function authUser(req) {
  const h = req.headers.authorization || "";
  const token = h.startsWith("Bearer ") ? h.slice(7) : "";
  if (!token) return null;
  const u = q.sessionUser.get(sha256(token), Date.now());
  return u || null;
}
function withUser(req) { return authUser(req); }
const loginAttempts = new Map();
function rateLimited(ip) {
  const now = Date.now(); const arr = (loginAttempts.get(ip) || []).filter(t => now - t < 60000);
  arr.push(now); loginAttempts.set(ip, arr);
  return arr.length > 30;
}
function totals() {
  const users = db.prepare("SELECT COUNT(*) c FROM users").get().c;
  const active = db.prepare("SELECT COUNT(*) c FROM users WHERE status='active'").get().c;
  const trees = db.prepare("SELECT COUNT(*) c FROM garden_docs WHERE doc_json IS NOT NULL").get().c; // replaced below by real sum
  let treeCount = 0, fruiting = 0, kg = 0;
  for (const row of db.prepare("SELECT doc_json FROM garden_docs WHERE doc_json IS NOT NULL").all()) {
    try {
      const d = JSON.parse(row.doc_json);
      treeCount += (d.trees || []).length;
      fruiting += (d.trees || []).filter(t => t.status === "Fruiting").length;
      kg += (d.harvests || []).reduce((s, h) => s + (+h.kg || 0), 0);
    } catch (e) {}
  }
  const ann = db.prepare("SELECT COUNT(*) c FROM announcements").get().c;
  return { households: users, users, activeUsers: active, trees: treeCount, fruiting, kg: Math.round(kg * 10) / 10, announcements: ann };
}
/* ---- email via SMTP (nodemailer when configured) ---- */
let mailerPromise = null;
async function sendResetEmail(user, token) {
  const base = PUBLIC_URL || ("http://localhost:" + PORT);
  const link = base + "/#reset=" + token;
  const text = "Hello " + (user.name || "gardener") + ",\n\nYou (or someone) requested a BIBALE8 password reset for " + user.email + ".\nReset it here (link valid 1 hour, single use):\n" + link + "\n\nIf this wasn't you, ignore this email — your password stays the same.\n\nBIBALE8 — Plant Once, Harvest Forever";
  if (!process.env.SMTP_HOST) {
    console.log("[password-reset] SMTP not configured — reset link (local/dev delivery):\n  user: " + user.email + "\n  " + link);
    return "logged";
  }
  if (!mailerPromise) {
    mailerPromise = import("nodemailer").then(m => m.default.createTransport({
      host: process.env.SMTP_HOST,
      port: parseInt(process.env.SMTP_PORT || "587", 10),
      secure: String(process.env.SMTP_SECURE || "") === "true",
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS || "" } : undefined
    }));
  }
  const transporter = await mailerPromise;
  await transporter.sendMail({
    from: (process.env.SMTP_FROM_NAME || "BIBALE8") + " <" + (process.env.SMTP_FROM || process.env.SMTP_USER || "no-reply@bibale8.local") + ">",
    to: user.email,
    subject: "Reset your BIBALE8 password",
    text
  });
  return "emailed";
}
function serveStatic(req, res, urlPath) {
  let p = decodeURIComponent(urlPath.split("?")[0]);
  if (p === "/") p = "/index.html";
  const file = path.join(APP_DIR, p);
  if (!file.startsWith(APP_DIR)) { res.writeHead(403).end("Forbidden"); return; }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404, { "Content-Type": "text/plain" }).end("Not found"); return; }
    res.writeHead(200, { "Content-Type": MIME[path.extname(file)] || "application/octet-stream", "Cache-Control": "no-cache" });
    res.end(buf);
  });
}
/* ---- admin user list ---- */
function adminUsersList() {
  const rows = db.prepare("SELECT * FROM users ORDER BY created_at DESC").all();
  return rows.map(u => {
    let trees = 0, fruiting = 0, lastSync = null, rev = 0;
    const d = q.docGet.get(u.id);
    if (d) { rev = d.rev; lastSync = d.updated_at; try { const doc = JSON.parse(d.doc_json || "{}"); trees = (doc.trees || []).length; fruiting = (doc.trees || []).filter(t => t.status === "Fruiting").length; } catch (e) {} }
    return Object.assign(pub(u), { trees, fruiting, rev, lastSync });
  });
}

const server = http.createServer(async (req, res) => {
  const url = req.url || "/";
  if (req.method === "OPTIONS") { res.writeHead(204, { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Content-Type, Authorization", "Access-Control-Allow-Methods": "GET,POST,PUT,DELETE,OPTIONS" }); return res.end(); }
  try {
    if (!url.startsWith("/api/")) return serveStatic(req, res, url);

    if (url === "/api/health") return send(res, 200, { ok: true, version: "3.0.0", database: "sqlite", totals: totals() });

    /* ---------- public auth endpoints ---------- */
    if (req.method === "POST" && url === "/api/register") {
      if (rateLimited(req.socket.remoteAddress || "?")) return send(res, 429, { error: "Too many attempts — wait a minute and retry." });
      const b = await readBody(req);
      const email = String(b.email || "").trim().toLowerCase();
      const pass = String(b.password || "");
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return send(res, 400, { error: "Enter a valid email address." });
      if (pass.length < 8) return send(res, 400, { error: "Password must be at least 8 characters." });
      if (q.userByEmail.get(email)) return send(res, 409, { error: "That email is already registered — sign in instead, or reset your password via email." });
      const salt = crypto.randomBytes(16).toString("hex");
      const role = ADMIN_EMAILS.has(email) ? "admin" : "user";
      const r = db.prepare("INSERT INTO users(email,name,household,village,phone,pass_salt,pass_hash,role,status,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)")
        .run(email, String(b.name || "BIBALE8 gardener").slice(0, 80), String(b.household || "").slice(0, 80), String(b.village || "").slice(0, 80), String(b.phone || "").slice(0, 30), salt, hashPass(pass, salt), role, "active", new Date().toISOString());
      const u = q.userById.get(Number(r.lastInsertRowid));
      db.prepare("INSERT INTO garden_docs(user_id,rev,doc_json,updated_at) VALUES(?,0,NULL,NULL)").run(u.id);
      const token = createSession(u, req);
      db.prepare("UPDATE users SET last_login_at=? WHERE id=?").run(new Date().toISOString(), u.id);
      audit(u, "register", u.id, u.email);
      return send(res, 200, { token, user: pub(u), rev: 0 });
    }
    if (req.method === "POST" && url === "/api/login") {
      if (rateLimited(req.socket.remoteAddress || "?")) return send(res, 429, { error: "Too many attempts — wait a minute and retry." });
      const b = await readBody(req);
      const email = String(b.email || "").trim().toLowerCase();
      const pass = String(b.password || "");
      const u = q.userByEmail.get(email);
      if (!u) return send(res, 401, { error: "No account with that email yet — create one first." });
      if (u.status === "disabled") { audit(null, "login_blocked_disabled", u.id, email); return send(res, 403, { error: "This account has been disabled. Contact BIBALE8 support to restore it." }); }
      if (u.locked_until && u.locked_until > Date.now()) return send(res, 423, { error: "Account temporarily locked after too many wrong passwords. Try again in a few minutes, or reset via email." });
      const candidate = Buffer.from(hashPass(pass, u.pass_salt), "hex"), stored = Buffer.from(u.pass_hash, "hex");
      if (candidate.length !== stored.length || !crypto.timingSafeEqual(candidate, stored)) {
        const fails = (u.failed_attempts || 0) + 1;
        const lockedUntil = fails >= 5 ? Date.now() + 15 * 60000 : null;
        db.prepare("UPDATE users SET failed_attempts=?, locked_until=? WHERE id=?").run(fails, lockedUntil, u.id);
        audit(null, "login_failed", u.id, email);
        return send(res, 401, { error: lockedUntil ? "Too many wrong passwords — account locked for 15 minutes (or reset via email)." : "Wrong password for that email." });
      }
      db.prepare("UPDATE users SET failed_attempts=0, locked_until=NULL, last_login_at=? WHERE id=?").run(new Date().toISOString(), u.id);
      const token = createSession(u, req);
      audit(u, "login", u.id, email);
      const doc = q.docGet.get(u.id);
      return send(res, 200, { token, user: pub(u), rev: doc ? doc.rev : 0 });
    }
    if (req.method === "POST" && url === "/api/password-reset/request") {
      const b = await readBody(req);
      const email = String(b.email || "").trim().toLowerCase();
      const u = q.userByEmail.get(email);
      /* generic response either way — never reveal whether an email exists */
      if (u && u.status === "active") {
        const token = crypto.randomBytes(32).toString("hex");
        db.prepare("DELETE FROM password_resets WHERE user_id=? AND used_at IS NULL").run(u.id);
        db.prepare("INSERT INTO password_resets(token_hash,user_id,expires_at,created_at) VALUES(?,?,?,?)").run(sha256(token), u.id, Date.now() + 3600000, new Date().toISOString());
        audit(null, "password_reset_requested", u.id, email);
        sendResetEmail(u, token).catch(e => console.error("reset email failed:", e.message));
      }
      return send(res, 200, { ok: true, message: "If an account exists for that email, a single-use reset link is on its way (valid 1 hour)." });
    }
    if (req.method === "POST" && url === "/api/password-reset/confirm") {
      const b = await readBody(req);
      const token = String(b.token || ""); const pass = String(b.newPassword || "");
      if (pass.length < 8) return send(res, 400, { error: "New password must be at least 8 characters." });
      const row = db.prepare("SELECT * FROM password_resets WHERE token_hash=?").get(sha256(token));
      if (!row || row.used_at || row.expires_at < Date.now()) return send(res, 400, { error: "That reset link is invalid, already used, or expired. Request a new one." });
      const u = q.userById.get(row.user_id);
      if (!u || u.status !== "active") return send(res, 403, { error: "Account is not active — contact BIBALE8 support." });
      const salt = crypto.randomBytes(16).toString("hex");
      db.prepare("UPDATE users SET pass_salt=?, pass_hash=?, failed_attempts=0, locked_until=NULL WHERE id=?").run(salt, hashPass(pass, salt), u.id);
      db.prepare("UPDATE password_resets SET used_at=? WHERE token_hash=?").run(new Date().toISOString(), sha256(token));
      db.prepare("DELETE FROM sessions WHERE user_id=?").run(u.id);
      audit(u, "password_reset_done", u.id, u.email);
      return send(res, 200, { ok: true, message: "Password changed. Sign in with your new password." });
    }

    /* ---------- authenticated endpoints ---------- */
    const u = withUser(req);
    if (!u) return send(res, 401, { error: "Sign-in required or session expired — sign in again." });
    if (u.status !== "active") return send(res, 403, { error: "This account has been disabled. Contact BIBALE8 support." });

    if (url === "/api/logout" && req.method === "POST") {
      const h = req.headers.authorization || "";
      db.prepare("DELETE FROM sessions WHERE token_hash=?").run(sha256(h.slice(7)));
      audit(u, "logout", u.id, u.email);
      return send(res, 200, { ok: true });
    }
    if (url === "/api/me") return send(res, 200, { user: pub(u), rev: (q.docGet.get(u.id) || {}).rev || 0 });
    if (url === "/api/sync" && req.method === "GET") {
      const d = q.docGet.get(u.id);
      return send(res, 200, { rev: d ? d.rev : 0, doc: d && d.doc_json ? JSON.parse(d.doc_json) : null, updatedAt: d ? d.updated_at : null });
    }
    if (url === "/api/sync" && req.method === "PUT") {
      const b = await readBody(req);
      if (!b.doc || typeof b.doc !== "object") return send(res, 400, { error: "Missing garden document to sync." });
      const d = q.docGet.get(u.id);
      const curRev = d ? d.rev : 0;
      if ((+b.rev || 0) !== curRev) return send(res, 409, { error: "Server copy moved on (rev " + curRev + ") — sync/pull first, then push.", rev: curRev });
      const newRev = curRev + 1;
      q.docPut.run(u.id, newRev, JSON.stringify(b.doc), new Date().toISOString());
      return send(res, 200, { rev: newRev });
    }
    if (url === "/api/sessions" && req.method === "GET") {
      const h = req.headers.authorization || "";
      const myHash = sha256(h.slice(7));
      const rows = db.prepare("SELECT token_hash,created_at,expires_at,user_agent FROM sessions WHERE user_id=? ORDER BY created_at DESC").all(u.id);
      return send(res, 200, { sessions: rows.map(s => ({ current: s.token_hash === myHash, createdAt: s.created_at, expiresAt: s.expires_at, userAgent: s.user_agent })) });
    }
    if (url.startsWith("/api/sessions/") && req.method === "DELETE") {
      const id = decodeURIComponent(url.slice("/api/sessions/".length));
      /* id is the created_at timestamp identifying the session row */
      const target = db.prepare("SELECT * FROM sessions WHERE user_id=? AND created_at=?").get(u.id, id);
      if (!target) return send(res, 404, { error: "Session not found on your account." });
      db.prepare("DELETE FROM sessions WHERE token_hash=?").run(target.token_hash);
      audit(u, "session_revoked", u.id, id);
      return send(res, 200, { ok: true });
    }
    if (url === "/api/sessions/revoke-others" && req.method === "POST") {
      const h = req.headers.authorization || "";
      db.prepare("DELETE FROM sessions WHERE user_id=? AND token_hash<>?").run(u.id, sha256(h.slice(7)));
      audit(u, "sessions_revoke_others", u.id, u.email);
      return send(res, 200, { ok: true });
    }
    if (url === "/api/password/change" && req.method === "POST") {
      const b = await readBody(req);
      const np = String(b.newPassword || "");
      if (np.length < 8) return send(res, 400, { error: "New password must be at least 8 characters." });
      const candidate = Buffer.from(hashPass(String(b.currentPassword || ""), u.pass_salt), "hex"), stored = Buffer.from(u.pass_hash, "hex");
      if (candidate.length !== stored.length || !crypto.timingSafeEqual(candidate, stored)) return send(res, 401, { error: "Current password is wrong." });
      const salt = crypto.randomBytes(16).toString("hex");
      db.prepare("UPDATE users SET pass_salt=?, pass_hash=? WHERE id=?").run(salt, hashPass(np, salt), u.id);
      audit(u, "password_changed", u.id, u.email);
      return send(res, 200, { ok: true, message: "Password changed." });
    }
    if (url === "/api/announcements" && req.method === "GET") return send(res, 200, { announcements: q.annList.all() });
    if (url === "/api/announcements" && req.method === "POST") {
      if (!isAdmin(u)) return send(res, 403, { error: "Only BIBALE8 administrators can publish announcements." });
      const b = await readBody(req);
      if (!b.title || !b.body) return send(res, 400, { error: "Title and message are required." });
      const date = new Date().toISOString().slice(0, 10);
      const r = db.prepare("INSERT INTO announcements(title,body,date,created_at,created_by) VALUES(?,?,?,?,?)").run(String(b.title).slice(0, 160), String(b.body).slice(0, 1000), date, new Date().toISOString(), u.id);
      audit(u, "announcement_published", Number(r.lastInsertRowid), String(b.title).slice(0, 80));
      return send(res, 200, { announcement: { title: String(b.title), body: String(b.body), date } });
    }

    /* ---------- admin control center ---------- */
    const adminMatch = url.match(/^\/api\/admin\/users\/(\d+)(\/(status|reset-password))?$/);
    if (url.startsWith("/api/admin/")) {
      if (!isAdmin(u)) return send(res, 403, { error: "Admins only — this is the BIBALE8 control center." });
      if (url === "/api/admin/overview") return send(res, 200, { totals: totals(), users: adminUsersList() });
      if (url === "/api/admin/audit") {
        const rows = db.prepare("SELECT * FROM audit_log ORDER BY id DESC LIMIT 150").all();
        return send(res, 200, { audit: rows.map(r => ({ id: r.id, actorEmail: r.actor_email, action: r.action, target: r.target, detail: r.detail, at: r.created_at })) });
      }
      if (adminMatch) {
        const targetId = parseInt(adminMatch[1], 10);
        const target = q.userById.get(targetId);
        if (!target) return send(res, 404, { error: "User not found." });
        if (req.method === "POST" && adminMatch[3] === "status") {
          const b = await readBody(req);
          const st = b.status === "disabled" ? "disabled" : "active";
          if (targetId === u.id && st === "disabled") return send(res, 400, { error: "You cannot disable your own admin account from here." });
          db.prepare("UPDATE users SET status=? WHERE id=?").run(st, targetId);
          if (st === "disabled") db.prepare("DELETE FROM sessions WHERE user_id=?").run(targetId);
          audit(u, "user_" + st, targetId, target.email);
          return send(res, 200, { ok: true, user: pub(q.userById.get(targetId)) });
        }
        if (req.method === "POST" && adminMatch[3] === "reset-password") {
          const b = await readBody(req).catch(() => ({}));
          let temp = String(b.newPassword || "");
          const generated = !temp;
          if (generated) temp = crypto.randomBytes(9).toString("base64").replace(/[^A-Za-z0-9]/g, "") + "A1";
          if (temp.length < 8) return send(res, 400, { error: "Password must be at least 8 characters." });
          const salt = crypto.randomBytes(16).toString("hex");
          db.prepare("UPDATE users SET pass_salt=?, pass_hash=?, failed_attempts=0, locked_until=NULL WHERE id=?").run(salt, hashPass(temp, salt), targetId);
          db.prepare("DELETE FROM sessions WHERE user_id=?").run(targetId);
          audit(u, "admin_password_reset", targetId, target.email + (generated ? " (temporary password issued)" : ""));
          /* admin receives the generated password once, over this admin-only channel */
          return send(res, 200, { ok: true, generated, temporaryPassword: generated ? temp : undefined, message: generated ? "Temporary password generated — give it to the account owner securely; all their sessions were signed out." : "Password reset." });
        }
        if (req.method === "DELETE" && !adminMatch[3]) {
          if (targetId === u.id) return send(res, 400, { error: "You cannot delete your own admin account." });
          audit(u, "user_deleted", targetId, target.email);
          db.prepare("DELETE FROM users WHERE id=?").run(targetId);
          return send(res, 200, { ok: true });
        }
      }
      return send(res, 404, { error: "Unknown admin endpoint." });
    }
    return send(res, 404, { error: "Unknown API endpoint." });
  } catch (e) {
    return send(res, 400, { error: e.message || "Bad request" });
  }
});
server.listen(PORT, () => {
  console.log("🌱 BIBALE8 server v3 (SQLite) on http://localhost:" + PORT);
  console.log("   Database:", DB_PATH);
  console.log("   Admin emails:", ADMIN_EMAILS.size ? [...ADMIN_EMAILS].join(", ") : "(none set — set ADMIN_EMAILS before your admin registers)");
  console.log("   Email for password resets:", process.env.SMTP_HOST ? ("SMTP " + process.env.SMTP_HOST) : "not configured (reset links will be logged)");
});
