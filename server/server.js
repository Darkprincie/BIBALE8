#!/usr/bin/env node
/* BIBALE8 sync server — zero dependencies (Node >= 18 builtins only).
 *
 * Run:  node server/server.js            (port from $PORT, default 8787)
 * Env:  PORT, BIBALE8_DATA (db json path), ADMIN_EMAILS (comma list),
 *       BIBALE8_APP_DIR (static app folder, default ../app)
 *
 * API:
 *   POST /api/register {email,password,name,household,village,phone}
 *   POST /api/login    {email,password}              -> {token,user}
 *   GET  /api/me                                      -> {user,rev}
 *   GET  /api/sync                                    -> {rev,doc,updatedAt}
 *   PUT  /api/sync {rev,doc}                          -> {rev}  (409 if rev stale)
 *   GET  /api/announcements                           -> {announcements}
 *   POST /api/announcements {title,body}  (admin)     -> {announcement}
 *   GET  /api/admin/overview              (admin)     -> {users,totals}
 *   GET  /api/health                                  -> {ok,version}
 * Also serves the BIBALE8 web app (app/) so one process = full deployment.
 * Passwords: scrypt + per-user salt. Sessions: random tokens, 30-day expiry.
 */
"use strict";
const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const PORT = parseInt(process.env.PORT || "8787", 10);
const DATA = process.env.BIBALE8_DATA || path.join(__dirname, "data.json");
const APP_DIR = process.env.BIBALE8_APP_DIR || path.join(__dirname, "..", "app");
const ADMIN_EMAILS = new Set((process.env.ADMIN_EMAILS || "").split(",").map(s => s.trim().toLowerCase()).filter(Boolean));
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".webmanifest": "application/manifest+json", ".png": "image/png", ".svg": "image/svg+xml" };

let db = { users: {}, announcements: [] };
try { db = Object.assign(db, JSON.parse(fs.readFileSync(DATA, "utf8"))); } catch (e) { /* fresh db */ }

function save() {
  const tmp = DATA + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(db));
  fs.renameSync(tmp, DATA);
}
function hashPass(pass, salt) { return crypto.scryptSync(pass, salt, 64).toString("hex"); }
function isAdmin(u) { return u.admin || ADMIN_EMAILS.has(u.email); }
function pub(u) { return { id: u.id, email: u.email, name: u.name, household: u.household, village: u.village, phone: u.phone || "", admin: isAdmin(u), createdAt: u.createdAt }; }
function send(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Content-Type, Authorization", "Access-Control-Allow-Methods": "GET,POST,PUT,OPTIONS" });
  res.end(body);
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = ""; let tooBig = false;
    req.on("data", c => { data += c; if (data.length > 5 * 1024 * 1024) tooBig = true; });
    req.on("end", () => { if (tooBig) return reject(new Error("Too large (max 5 MB — compress photos first)")); try { resolve(data ? JSON.parse(data) : {}); } catch (e) { reject(new Error("Invalid JSON")); } });
  });
}
function authUser(req) {
  const h = req.headers.authorization || "";
  const token = h.startsWith("Bearer ") ? h.slice(7) : "";
  if (!token) return null;
  for (const u of Object.values(db.users)) {
    if (u.session && u.session.token === token && u.session.exp > Date.now()) return u;
  }
  return null;
}
function newSession(u) {
  u.session = { token: crypto.randomBytes(32).toString("hex"), exp: Date.now() + 30 * 86400000 };
  return u.session.token;
}
const loginAttempts = new Map();
function rateLimited(ip) {
  const now = Date.now(); const arr = (loginAttempts.get(ip) || []).filter(t => now - t < 60000);
  arr.push(now); loginAttempts.set(ip, arr);
  return arr.length > 20;
}
function totals() {
  let trees = 0, fruiting = 0, kg = 0, households = 0;
  for (const u of Object.values(db.users)) {
    households++;
    const d = u.doc || {};
    trees += (d.trees || []).length;
    fruiting += (d.trees || []).filter(t => t.status === "Fruiting").length;
    kg += (d.harvests || []).reduce((s, h) => s + (+h.kg || 0), 0);
  }
  return { households, trees, fruiting, kg: Math.round(kg * 10) / 10 };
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

const server = http.createServer(async (req, res) => {
  const url = req.url || "/";
  if (req.method === "OPTIONS") { res.writeHead(204, { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Content-Type, Authorization", "Access-Control-Allow-Methods": "GET,POST,PUT,OPTIONS" }); return res.end(); }
  try {
    if (url.startsWith("/api/")) {
      if (url === "/api/health") return send(res, 200, { ok: true, version: "2.0.0", totals: totals() });
      if (req.method === "POST" && (url === "/api/register" || url === "/api/login")) {
        if (rateLimited(req.socket.remoteAddress || "?")) return send(res, 429, { error: "Too many attempts — wait a minute and retry." });
        const b = await readBody(req);
        const email = String(b.email || "").trim().toLowerCase();
        const pass = String(b.password || "");
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return send(res, 400, { error: "Enter a valid email address." });
        if (pass.length < 6) return send(res, 400, { error: "Password must be at least 6 characters." });
        let u = db.users[email];
        if (url === "/api/register") {
          if (u) return send(res, 409, { error: "That email is already registered — sign in instead." });
          const salt = crypto.randomBytes(16).toString("hex");
          u = db.users[email] = {
            id: "u-" + crypto.randomBytes(4).toString("hex"), email, name: String(b.name || "BIBALE8 gardener").slice(0, 80),
            household: String(b.household || "").slice(0, 80), village: String(b.village || "").slice(0, 80),
            phone: String(b.phone || "").slice(0, 30), salt, passHash: hashPass(pass, salt),
            admin: ADMIN_EMAILS.has(email), rev: 0, doc: null, createdAt: new Date().toISOString()
          };
          const token = newSession(u); save();
          return send(res, 200, { token, user: pub(u), rev: u.rev });
        }
        if (!u) return send(res, 401, { error: "No account with that email yet — create one first." });
        const candidate = Buffer.from(hashPass(pass, u.salt), "hex"), stored = Buffer.from(u.passHash, "hex");
        if (candidate.length !== stored.length || !crypto.timingSafeEqual(candidate, stored)) return send(res, 401, { error: "Wrong password for that email." });
        const token = newSession(u); save();
        return send(res, 200, { token, user: pub(u), rev: u.rev });
      }
      const u = authUser(req);
      if (!u) return send(res, 401, { error: "Sign-in required or session expired — sign in again." });
      if (url === "/api/me") return send(res, 200, { user: pub(u), rev: u.rev });
      if (url === "/api/sync" && req.method === "GET") return send(res, 200, { rev: u.rev, doc: u.doc, updatedAt: u.docAt || null });
      if (url === "/api/sync" && req.method === "PUT") {
        const b = await readBody(req);
        if (!b.doc || typeof b.doc !== "object") return send(res, 400, { error: "Missing garden document to sync." });
        if ((+b.rev || 0) !== u.rev) return send(res, 409, { error: "Server copy moved on (rev " + u.rev + ") — sync/pull first, then push.", rev: u.rev });
        u.doc = b.doc; u.rev += 1; u.docAt = new Date().toISOString(); save();
        return send(res, 200, { rev: u.rev });
      }
      if (url === "/api/announcements" && req.method === "GET") return send(res, 200, { announcements: db.announcements });
      if (url === "/api/announcements" && req.method === "POST") {
        if (!isAdmin(u)) return send(res, 403, { error: "Only BIBALE8 administrators can publish announcements." });
        const b = await readBody(req);
        if (!b.title || !b.body) return send(res, 400, { error: "Title and message are required." });
        const a = { title: String(b.title).slice(0, 160), body: String(b.body).slice(0, 1000), date: new Date().toISOString().slice(0, 10) };
        db.announcements.unshift(a); db.announcements = db.announcements.slice(0, 100); save();
        return send(res, 200, { announcement: a });
      }
      if (url === "/api/admin/overview") {
        if (!isAdmin(u)) return send(res, 403, { error: "Admins only." });
        return send(res, 200, {
          totals: totals(),
          users: Object.values(db.users).map(x => Object.assign(pub(x), {
            trees: ((x.doc || {}).trees || []).length,
            fruiting: ((x.doc || {}).trees || []).filter(t => t.status === "Fruiting").length,
            lastSync: x.docAt || null
          }))
        });
      }
      return send(res, 404, { error: "Unknown API endpoint." });
    }
    return serveStatic(req, res, url);
  } catch (e) {
    return send(res, 400, { error: e.message || "Bad request" });
  }
});
server.listen(PORT, () => {
  console.log("🌱 BIBALE8 server on http://localhost:" + PORT + "  (app + API)");
  console.log("   Data file:", DATA);
  if (ADMIN_EMAILS.size) console.log("   Admins:", [...ADMIN_EMAILS].join(", "));
  else console.log("   Tip: set ADMIN_EMAILS=you@example.com before first start to make yourself admin.");
});
