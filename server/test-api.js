/* End-to-end API test v3: spawns server.js (Node>=22 for node:sqlite) on a
   scratch port + temp SQLite DB, exercises accounts, per-owner sync isolation,
   password change/reset, lockout, sessions, and the admin control center. */
"use strict";
const { spawn } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const PORT = 8799, BASE = "http://127.0.0.1:" + PORT;
const dbPath = path.join(os.tmpdir(), "bibale8-test-" + Date.now() + ".db");
const NODE = fs.existsSync("/usr/bin/node") ? "/usr/bin/node" : process.execPath;
const child = spawn(NODE, [path.join(__dirname, "server.js")], {
  env: Object.assign({}, process.env, { PORT: String(PORT), BIBALE8_DB: dbPath, ADMIN_EMAILS: "admin@bibale8.example" }),
  stdio: ["ignore", "pipe", "pipe"]
});
let log = "";
child.stdout.on("data", d => log += d); child.stderr.on("data", d => log += d);
function j(r) { return r.json().catch(() => ({})).then(body => ({ status: r.status, body })); }
function call(p, opts) { return fetch(BASE + p, opts).then(j); }
function hdr(t) { return { "Content-Type": "application/json", Authorization: "Bearer " + t }; }
function post(t, body) { return { method: "POST", headers: hdr(t), body: JSON.stringify(body) }; }
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  let fails = 0;
  const check = (name, ok, extra) => { console.log((ok ? "PASS " : "FAIL ") + name, extra || ""); if (!ok) fails++; };
  try {
    for (let i = 0; i < 50; i++) { try { const h = await call("/api/health"); if (h.status === 200) break; } catch (e) {} await sleep(200); }
    let r = await call("/api/health");
    check("health + sqlite", r.status === 200 && r.body.ok && r.body.database === "sqlite");

    r = await call("/api/register", post("", { email: "amina@example.com", password: "garden123", name: "Amina", household: "Mbeki Household", village: "Green Valley" }));
    check("register amina (user role)", r.status === 200 && r.body.user.role === "user" && !!r.body.token);
    const aminaTok = r.body.token, aminaId = r.body.user.id;

    r = await call("/api/register", post("", { email: "AMINA@example.com", password: "garden123", name: "Dup" }));
    check("duplicate email rejected 409", r.status === 409);

    r = await call("/api/register", post("", { email: "admin@bibale8.example", password: "admin12345", name: "BIBALE8 Admin" }));
    check("register set ADMIN_EMAILS -> admin role", r.status === 200 && r.body.user.role === "admin");
    const adminTok = r.body.token;

    r = await call("/api/login", post("", { email: "amina@example.com", password: "wrong-password" }));
    check("wrong password 401", r.status === 401);
    r = await call("/api/login", post("", { email: "amina@example.com", password: "garden123" }));
    check("correct login", r.status === 200 && !!r.body.token);
    const aminaTok2 = r.body.token;

    /* per-owner sync isolation */
    r = await call("/api/sync", { method: "PUT", headers: hdr(aminaTok), body: JSON.stringify({ rev: 0, doc: { trees: [{ id: "B8-MNG-0042", name: "Kent Mango 1", species: "Mango", status: "Fruiting" }], harvests: [{ tree: "Kent Mango 1", species: "Mango", date: "2026-11-14", kg: 18, use: "Home" }], user: { name: "Amina" } } }) });
    check("amina push sync rev0->1", r.status === 200 && r.body.rev === 1);
    r = await call("/api/sync", { method: "PUT", headers: hdr(aminaTok), body: JSON.stringify({ rev: 0, doc: {} }) });
    check("stale rev rejected 409", r.status === 409);
    r = await call("/api/sync", { headers: hdr(adminTok) });
    check("admin sees only OWN (empty) garden — isolation", r.status === 200 && (r.body.doc === null || !r.body.doc.trees));
    r = await call("/api/sync", { headers: hdr(aminaTok2) });
    check("amina second device pulls her garden", r.status === 200 && r.body.doc.trees.length === 1);

    /* sessions */
    r = await call("/api/sessions", { headers: hdr(aminaTok) });
    check("sessions listed (2 logins, one current)", r.status === 200 && r.body.sessions.length >= 2 && r.body.sessions.filter(s => s.current).length === 1);
    r = await call("/api/sessions/revoke-others", post(aminaTok, {}));
    check("revoke other sessions", r.status === 200);
    r = await call("/api/me", { headers: hdr(aminaTok2) });
    check("revoked session now 401", r.status === 401);

    /* password change */
    r = await call("/api/password/change", post(aminaTok, { currentPassword: "nope-nope", newPassword: "newgarden456" }));
    check("change pw wrong current 401", r.status === 401);
    r = await call("/api/password/change", post(aminaTok, { currentPassword: "garden123", newPassword: "newgarden456" }));
    check("change pw ok", r.status === 200);
    r = await call("/api/login", post("", { email: "amina@example.com", password: "garden123" }));
    check("old pw no longer works", r.status === 401);
    r = await call("/api/login", post("", { email: "amina@example.com", password: "newgarden456" }));
    const aminaTok3 = r.body.token;
    check("new pw works", r.status === 200 && !!aminaTok3);

    /* email reset flow (SMTP unset -> token in server log, like local dev) */
    r = await call("/api/password-reset/request", post("", { email: "amina@example.com" }));
    check("reset request generic ok", r.status === 200 && /If an account exists/.test(r.body.message || ""));
    await sleep(400);
    const m = log.match(/#reset=([a-f0-9]{64})/);
    check("reset link issued (logged, no SMTP in test)", !!m);
    if (m) {
      r = await call("/api/password-reset/confirm", post("", { token: m[1], newPassword: "resetpw7890" }));
      check("reset confirm ok", r.status === 200);
      r = await call("/api/me", { headers: hdr(aminaTok3) });
      check("reset revoked all old sessions", r.status === 401);
      r = await call("/api/password-reset/confirm", post("", { token: m[1], newPassword: "reuseattack1" }));
      check("reset token single-use", r.status === 400);
      r = await call("/api/login", post("", { email: "amina@example.com", password: "resetpw7890" }));
      check("login with reset password", r.status === 200);
    }
    let aminaTokF = (await call("/api/login", post("", { email: "amina@example.com", password: "resetpw7890" }))).body.token;

    /* lockout after 5 failures */
    await call("/api/register", post("", { email: "lockme@example.com", password: "lockpass123", name: "Lock Me" }));
    for (let i = 0; i < 5; i++) await call("/api/login", post("", { email: "lockme@example.com", password: "badbadbad" }));
    r = await call("/api/login", post("", { email: "lockme@example.com", password: "lockpass123" }));
    check("account locked after 5 fails (423)", r.status === 423);
    const lockId = (await call("/api/admin/overview", { headers: hdr(adminTok) })).body.users.find(u => u.email === "lockme@example.com").id;

    /* admin control center */
    r = await call("/api/admin/overview", { headers: hdr(aminaTokF) });
    check("non-admin blocked from control center 403", r.status === 403);
    r = await call("/api/admin/overview", { headers: hdr(adminTok) });
    check("admin overview totals+users", r.status === 200 && r.body.totals.users >= 3 && r.body.users.length >= 3 && r.body.totals.trees === 1 && r.body.totals.kg === 18, JSON.stringify(r.body.totals));

    r = await call("/api/admin/users/" + aminaId + "/status", post(adminTok, { status: "disabled" }));
    check("admin disables user", r.status === 200 && r.body.user.status === "disabled");
    r = await call("/api/login", post("", { email: "amina@example.com", password: "resetpw7890" }));
    check("disabled user cannot login (403)", r.status === 403);
    r = await call("/api/me", { headers: hdr(aminaTokF) });
    check("disabled user sessions revoked", r.status === 401);
    r = await call("/api/admin/users/" + aminaId + "/status", post(adminTok, { status: "active" }));
    check("admin re-enables user", r.status === 200);
    r = await call("/api/login", post("", { email: "amina@example.com", password: "resetpw7890" }));
    check("re-enabled user can login", r.status === 200);
    aminaTokF = r.body.token;

    r = await call("/api/admin/users/" + aminaId + "/reset-password", post(adminTok, {}));
    check("admin generates temp password", r.status === 200 && r.body.generated === true && (r.body.temporaryPassword || "").length >= 8);
    const tempPw = r.body.temporaryPassword;
    r = await call("/api/login", post("", { email: "amina@example.com", password: tempPw }));
    check("temp password works", r.status === 200);
    aminaTokF = r.body.token;

    r = await call("/api/admin/users/" + lockId, { method: "DELETE", headers: hdr(adminTok) });
    check("admin deletes user", r.status === 200);
    r = await call("/api/login", post("", { email: "lockme@example.com", password: "lockpass123" }));
    check("deleted user gone", r.status === 401);

    r = await call("/api/announcements", post(aminaTokF, { title: "Hack attempt", body: "x" }));
    check("non-admin cannot publish announcement (403)", r.status === 403);
    r = await call("/api/announcements", post(adminTok, { title: "Seedling day Saturday", body: "Free mango seedlings, 9am." }));
    check("admin publishes announcement", r.status === 200 && !!r.body.announcement);
    r = await call("/api/announcements", { headers: hdr(aminaTokF) });
    check("household reads announcement", r.status === 200 && r.body.announcements.length === 1);

    r = await call("/api/admin/audit", { headers: hdr(adminTok) });
    check("audit log records admin/security actions", r.status === 200 && r.body.audit.length >= 5 && r.body.audit.some(a => a.action === "user_disabled"));

    const idx = await fetch(BASE + "/").then(x => x.status);
    const sw = await fetch(BASE + "/sw.js").then(x => x.status);
    check("app served", idx === 200 && sw === 200);
  } catch (e) { console.log("FAIL exception", e && e.stack || e); fails++; }
  finally { child.kill("SIGTERM"); [dbPath, dbPath + "-wal", dbPath + "-shm"].forEach(p => { try { fs.unlinkSync(p); } catch (e) {} }); }
  console.log(fails ? ("\n" + fails + " FAILURE(S)\nserver log tail:\n" + log.slice(-1500)) : "\nALL SERVER v3 TESTS PASSED");
  process.exit(fails ? 1 : 0);
})();
