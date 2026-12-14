/* End-to-end API test: spawns server/server.js on a scratch port+db, exercises register/login/sync/admin, then kills it. */
"use strict";
const { spawn } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const PORT = 8799, BASE = "http://127.0.0.1:" + PORT;
const dbPath = path.join(os.tmpdir(), "bibale8-test-" + Date.now() + ".json");
const child = spawn(process.execPath, [path.join(__dirname, "server.js")], {
  env: Object.assign({}, process.env, { PORT: String(PORT), BIBALE8_DATA: dbPath, ADMIN_EMAILS: "admin@bibale8.example" }),
  stdio: ["ignore", "pipe", "pipe"]
});
let log = "";
child.stdout.on("data", d => log += d); child.stderr.on("data", d => log += d);
function j(r) { return r.json().catch(() => ({})).then(body => ({ status: r.status, body })); }
function call(p, opts) { return fetch(BASE + p, opts).then(j); }
function hdr(t) { return { "Content-Type": "application/json", Authorization: "Bearer " + t }; }
(async () => {
  let fails = 0;
  const check = (name, ok, extra) => { console.log((ok ? "PASS " : "FAIL ") + name, extra || ""); if (!ok) fails++; };
  try {
    for (let i = 0; i < 50; i++) { try { const h = await call("/api/health"); if (h.status === 200) break; } catch (e) {} await new Promise(r => setTimeout(r, 200)); }
    let r = await call("/api/health"); check("health", r.status === 200 && r.body.ok);
    r = await call("/api/register", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: "amina@example.com", password: "garden123", name: "Amina", household: "Mbeki Household", village: "Green Valley" }) });
    check("register amina", r.status === 200 && !!r.body.token, JSON.stringify(r.body).slice(0, 120));
    const token = r.body.token;
    r = await call("/api/sync", { method: "PUT", headers: hdr(token), body: JSON.stringify({ rev: 0, doc: { trees: [{ id: "B8-MNG-0042", name: "Kent Mango 1", species: "Mango", status: "Fruiting" }], harvests: [{ tree: "Kent Mango 1", species: "Mango", date: "2026-11-14", kg: 18, use: "Home" }], user: { name: "Amina" } } }) });
    check("push sync rev0 -> rev1", r.status === 200 && r.body.rev === 1, JSON.stringify(r.body));
    r = await call("/api/sync", { method: "PUT", headers: hdr(token), body: JSON.stringify({ rev: 0, doc: {} }) });
    check("stale rev rejected 409", r.status === 409, "HTTP " + r.status);
    r = await call("/api/sync", { headers: hdr(token) });
    check("pull sync", r.status === 200 && r.body.rev === 1 && r.body.doc.trees.length === 1 && r.body.doc.trees[0].id === "B8-MNG-0042");
    r = await call("/api/register", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: "admin@bibale8.example", password: "admin123", name: "BIBALE8 Admin" }) });
    check("register admin", r.status === 200 && r.body.user.admin === true);
    const at = r.body.token;
    r = await call("/api/announcements", { method: "POST", headers: hdr(at), body: JSON.stringify({ title: "Seedling distribution Saturday", body: "Free mango seedlings at community centre, 9am." }) });
    check("admin publishes announcement", r.status === 200 && !!r.body.announcement);
    r = await call("/api/announcements", { headers: hdr(token) });
    check("amina reads announcements", r.status === 200 && r.body.announcements.length === 1);
    r = await call("/api/admin/overview", { headers: hdr(at) });
    check("admin overview totals", r.status === 200 && r.body.totals.households === 2 && r.body.totals.trees === 1 && r.body.totals.kg === 18, JSON.stringify(r.body.totals));
    r = await call("/api/admin/overview", { headers: hdr(token) });
    check("non-admin blocked 403", r.status === 403);
    r = await call("/api/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: "amina@example.com", password: "wrong-password" }) });
    check("wrong password 401", r.status === 401);
    const idx = await fetch(BASE + "/").then(x => x.status);
    const sw = await fetch(BASE + "/sw.js").then(x => x.status);
    const man = await fetch(BASE + "/manifest.webmanifest").then(x => x.status);
    check("app served (index/sw/manifest)", idx === 200 && sw === 200 && man === 200, [idx, sw, man].join("/"));
  } catch (e) { console.log("FAIL exception", e && e.message); fails++; }
  finally { child.kill("SIGTERM"); try { fs.unlinkSync(dbPath); } catch (e) {} }
  console.log(fails ? ("\n" + fails + " FAILURE(S)\nserver log:\n" + log) : "\nALL SERVER TESTS PASSED");
  process.exit(fails ? 1 : 0);
})();
