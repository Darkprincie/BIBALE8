/* =====================================================================
   BIBALE8 v2 — advanced features layer
   - Real weather (Open-Meteo) + rain-aware watering advice
   - Real OSM map (Leaflet) with per-tree pins + GPS location
   - Real QR codes (qrcode-generator) encoding BIBALE8:<tree-id>
   - Care log per tree (watered / fed / pruned) + due-date scheduler
   - Plant Doctor diagnostics, fertiliser & yield calculator
   - Browser notifications for due care
   - Photo compression, camera capture, GPS on new trees
   - Backup export/import (JSON + CSV)
   - Optional sync server account (BIBALE8 server in /server)
   - PWA install prompt + service worker registration
   Loaded after the core app script; hooks into its globals
   (state, save, renderAll, show, openTree, SPECIES, toast...).
   ===================================================================== */
"use strict";
(function () {
  var EXKEY = "bibale8_v2extra";
  var ex = { care: {}, coords: {}, sync: { url: "", email: "", token: "", rev: 0 }, place: null, notified: {} };
  try { var raw = localStorage.getItem(EXKEY); if (raw) ex = Object.assign(ex, JSON.parse(raw)); } catch (e) {}
  function saveEx() { try { localStorage.setItem(EXKEY, JSON.stringify(ex)); } catch (e) {} }
  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function toast2(m) { if (window.toast) toast(m); }
  var pendingCoords = null;

  /* In v1, `state` and `VIEWS` are classic-script globals. */
  if (typeof VIEWS !== "undefined" && VIEWS.indexOf("tools") < 0) VIEWS.push("tools");

  /* ---------------- Tools view ---------------- */
  function buildToolsView() {
    if ($("view-tools")) return;
    var main = document.createElement("main");
    main.className = "view"; main.id = "view-tools";
    main.innerHTML =
      '<div class="sectionHead"><div><div class="kicker">Advanced Tools</div><h2>Smart garden tools</h2></div>'
      + '<div class="right"><button class="chip gold" id="installBtn" type="button">⬇ Install app</button></div></div>'

      + '<section class="card"><div class="kicker">Live weather · Open-Meteo</div><h3 style="font-size:22px;margin:4px 0 6px">Weather & watering advice</h3>'
      + '<p class="sub" id="wxPlace">Using saved village location. Use GPS for exact local weather.</p>'
      + '<div class="fabRow"><button class="btn sm" id="wxBtn" type="button">🌦 Get my weather</button><button class="btn ghost sm" id="gpsBtn" type="button">📍 Use my GPS location</button></div>'
      + '<div id="wxOut" style="margin-top:12px"><p class="sub">Tap “Get my weather” — needs internet once; advice is then saved on this device.</p></div>'
      + '<div id="wxAdvice" class="diagOut" hidden></div></section>'

      + '<section class="card mt"><div class="kicker">Garden map · OpenStreetMap</div><h3 style="font-size:22px;margin:4px 0 6px">Your trees on the real map</h3>'
      + '<p class="sub">Pins are placed around your saved location. Register a tree with GPS (in My Garden) to pin it exactly. Tap a pin for its record.</p>'
      + '<div id="leafMap" role="img" aria-label="Map of your garden trees"></div></section>'

      + '<div class="toolGrid mt">'
      + '<section class="card"><div class="kicker">Plant Doctor</div><h3 style="font-size:22px;margin:4px 0">Diagnose a problem</h3>'
      + '<div class="field"><label for="dgSpecies">Species</label><select id="dgSpecies"></select></div>'
      + '<div class="field"><label>What do you see? (tap all that apply)</label><div class="chipRow" id="dgSymptoms"></div></div>'
      + '<div class="field"><label for="dgSev">How widespread? <span id="dgSevLabel">one branch</span></label><input id="dgSev" type="range" min="1" max="3" value="1"></div>'
      + '<button class="btn mt" id="dgBtn" type="button" style="width:100%">Diagnose 🌿</button>'
      + '<div id="dgOut" class="diagOut" hidden></div></section>'

      + '<section class="card"><div class="kicker">Calculator</div><h3 style="font-size:22px;margin:4px 0">Feed & harvest planner</h3>'
      + '<div class="field"><label for="calcSpecies">Species</label><select id="calcSpecies"></select></div>'
      + '<div class="formRow"><div class="field"><label for="calcAge">Tree age (months)</label><input id="calcAge" type="number" min="0" value="24"></div>'
      + '<div class="field"><label for="calcCount">No. of trees</label><input id="calcCount" type="number" min="1" value="1"></div></div>'
      + '<div id="calcOut" style="margin-top:10px"></div></section>'
      + '</div>'

      + '<section class="card mt"><div class="kicker">Care schedule engine</div><h3 style="font-size:22px;margin:4px 0 6px">Due next, per tree</h3>'
      + '<p class="sub">Computed from your care log and each species’ guide. Log care from any tree’s page (Watered / Fed / Pruned).</p>'
      + '<div id="dueList"></div>'
      + '<div class="fabRow mt"><button class="btn ghost sm" id="notifBtn" type="button">🔔 Enable care reminders</button><span class="small" id="notifState"></span></div></section>'

      + '<section class="card mt"><div class="kicker">Backup & sync</div><h3 style="font-size:22px;margin:4px 0 6px">Your data, under your control</h3>'
      + '<div class="fabRow"><button class="btn ghost sm" id="expJsonBtn" type="button">⬇ Export all data (JSON)</button>'
      + '<label class="btn ghost sm" for="impFile" style="cursor:pointer">⬆ Import backup</label><input id="impFile" type="file" accept="application/json" class="hidden">'
      + '<button class="btn ghost sm" id="expCsvBtn" type="button">⬇ Harvests (CSV)</button>'
      + '<button class="btn ghost sm" id="printLabelsBtn" type="button">🏷 Print tree labels</button></div>'
      + '<hr style="border:none;border-top:1px solid var(--line);margin:16px 0">'
      + '<p class="sub"><b>Sync server (optional, real multi-device):</b> run the included BIBALE8 server (<code>node server/server.js</code>), then create an account here. Your garden then syncs between phone, desktop and browser.</p>'
      + '<div class="field"><label for="syncUrl">Server URL</label><input id="syncUrl" placeholder="https://your-server.example or http://localhost:8787"></div>'
      + '<div class="formRow"><div class="field"><label for="syncEmail">Email</label><input id="syncEmail" type="email" placeholder="you@example.com"></div>'
      + '<div class="field"><label for="syncPass">Password</label><input id="syncPass" type="password"></div></div>'
      + '<div class="fabRow mt"><button class="btn sm" id="syncRegisterBtn" type="button">Create sync account</button>'
      + '<button class="btn ghost sm" id="syncLoginBtn" type="button">Sign in</button>'
      + '<button class="btn leaf sm" id="syncNowBtn" type="button">⇅ Sync now</button></div>'
      + '<p class="small mt" id="syncStatus"></p>'
      + '<div class="fabRow mt"><button class="btn ghost sm" id="syncLogoutBtn" type="button">Sign out</button>'
      + '<button class="btn ghost sm" id="sessRevokeBtn" type="button">Sign out my other devices</button>'
      + '<span class="small" id="sessNote"></span></div>'
      + '<hr style="border:none;border-top:1px solid var(--line);margin:16px 0">'
      + '<p class="sub"><b>Your account security:</b> only you can sign in to your account. Change your password, or reset it by email if you forget it — the reset link is single-use and signs out all other devices.</p>'
      + '<div class="formRow"><div class="field"><label for="acctCur">Current password</label><input id="acctCur" type="password" autocomplete="current-password"></div>'
      + '<div class="field"><label for="acctNew">New password (8+ chars)</label><input id="acctNew" type="password" autocomplete="new-password"></div></div>'
      + '<button class="btn ghost sm mt" id="changePwBtn" type="button">Change my password</button>'
      + '<div class="formRow mt"><div class="field"><label for="resetToken">Reset token (from email link)</label><input id="resetToken" placeholder="Paste token from your email"></div>'
      + '<div class="field"><label for="resetNew">New password</label><input id="resetNew" type="password" autocomplete="new-password"></div></div>'
      + '<div class="fabRow mt"><button class="btn ghost sm" id="resetReqBtn" type="button">✉ Email me a reset link</button>'
      + '<button class="btn gold sm" id="resetConfirmBtn" type="button">Reset password with token</button></div>'
      + '<p class="small mt" id="acctStatus"></p>'
      + '<hr style="border:none;border-top:1px solid var(--line);margin:16px 0">'
      + '<p class="sub"><b>GitHub-only sync (no server needed):</b> sync through a private GitHub repository you own. Create a private repo (e.g. <code>bibale8-data</code>), make a fine-grained token limited to that repo with Contents read/write, and paste both below. Your garden is stored as a file in that repo — the token never leaves this device.</p>'
      + '<div class="formRow"><div class="field"><label for="ghRepo">GitHub repo (owner/name)</label><input id="ghRepo" placeholder="Darkprincie/bibale8-data"></div>'
      + '<div class="field"><label for="ghEmail">Sync email (your file name)</label><input id="ghEmail" type="email" placeholder="you@example.com"></div></div>'
      + '<div class="field"><label for="ghToken">Fine-grained token (Contents: read/write on that repo only)</label><input id="ghToken" type="password" autocomplete="off" placeholder="github_pat_…"></div>'
      + '<div class="fabRow mt"><button class="btn ghost sm" id="ghConnectBtn" type="button">Connect GitHub storage</button>'
      + '<button class="btn leaf sm" id="ghSyncBtn" type="button">⇅ Sync via GitHub</button></div>'
      + '<p class="small mt" id="ghStatus"></p></section>';
    var footer = document.querySelector("footer");
    footer.parentNode.insertBefore(main, footer);

    var navBtn = document.createElement("button");
    navBtn.type = "button"; navBtn.dataset.view = "tools";
    navBtn.innerHTML = '<span class="ic">🧰</span>Tools';
    navBtn.addEventListener("click", function () { show("tools"); setTimeout(initMap, 60); });
    $("bottomNav").appendChild(navBtn);

    /* home weather strip */
    var strip = document.createElement("div");
    strip.className = "wxStrip"; strip.id = "wxStrip";
    strip.innerHTML = '<span style="font-size:20px">🌦</span><div style="min-width:0;flex:1"><b>Local weather</b><div class="sub" id="wxStripText">Tap Care → Tools for forecast & watering advice.</div></div><button class="chip" type="button" id="wxStripBtn">Open Tools</button>';
    var hero = document.querySelector(".hero");
    if (hero) hero.parentNode.insertBefore(strip, hero.nextSibling);
    strip.querySelector("#wxStripBtn").addEventListener("click", function () { show("tools"); });

    wireTools();
    renderDue();
    if (ex.place) renderWeather(ex.place);
  }

  var YIELD = { "Mango": 45, "Orange": 30, "Lemon": 25, "Avocado": 35, "Banana": 20, "Papaya": 30, "Guava": 25, "Pineapple": 2, "Jackfruit": 80, "Passion Fruit": 12 };
  var SYMPTOMS = [
    { k: "yellow", label: "Yellow leaves" }, { k: "spots", label: "Spots on leaves" },
    { k: "wilt", label: "Wilting" }, { k: "holes", label: "Holes in leaves" },
    { k: "sticky", label: "Sticky leaves / ants" }, { k: "drop", label: "Fruit dropping" },
    { k: "flies", label: "Flies on fruit" }, { k: "slow", label: "Slow growth" }
  ];
  var chosenSymptoms = {};
  function wireTools() {
    var spOpts = Object.keys(SPECIES).map(function (s) { return '<option>' + s + '</option>'; }).join("");
    $("dgSpecies").innerHTML = spOpts; $("calcSpecies").innerHTML = spOpts;
    $("dgSymptoms").innerHTML = SYMPTOMS.map(function (s) {
      return '<button type="button" class="chip" data-sym="' + s.k + '">' + s.label + '</button>';
    }).join("");
    $("dgSymptoms").addEventListener("click", function (e) {
      var b = e.target.closest("[data-sym]"); if (!b) return;
      var k = b.dataset.sym; chosenSymptoms[k] = !chosenSymptoms[k];
      b.classList.toggle("sel", !!chosenSymptoms[k]);
    });
    $("dgSev").addEventListener("input", function () {
      $("dgSevLabel").textContent = ["", "one branch", "half the tree", "whole tree"][+this.value] || "";
    });
    $("dgBtn").addEventListener("click", diagnose);
    $("calcSpecies").addEventListener("change", calc);
    $("calcAge").addEventListener("input", calc);
    $("calcCount").addEventListener("input", calc);
    calc();
    $("wxBtn").addEventListener("click", function () {
      var p = ex.place || defaultPlace();
      fetchWeather(p.lat, p.lng, p.label);
    });
    $("gpsBtn").addEventListener("click", function () { gps(function (lat, lng) { fetchWeather(lat, lng, "Your GPS location"); }); });
    $("notifBtn").addEventListener("click", enableNotifications);
    $("expJsonBtn").addEventListener("click", exportJSON);
    $("expCsvBtn").addEventListener("click", exportCSV);
    $("impFile").addEventListener("change", importJSON);
    $("printLabelsBtn").addEventListener("click", printLabels);
    $("syncRegisterBtn").addEventListener("click", function () { syncAuth(false); });
    $("syncLoginBtn").addEventListener("click", function () { syncAuth(true); });
    $("syncNowBtn").addEventListener("click", syncNow);
    $("syncLogoutBtn").addEventListener("click", syncLogout);
    $("sessRevokeBtn").addEventListener("click", revokeOtherSessions);
    $("changePwBtn").addEventListener("click", changePassword);
    $("resetReqBtn").addEventListener("click", requestReset);
    $("resetConfirmBtn").addEventListener("click", confirmReset);
    refreshAcctUI();
    if (ex.sync.url) $("syncUrl").value = ex.sync.url;
    if (ex.sync.email) $("syncEmail").value = ex.sync.email;
    ex.gh = ex.gh || { repo: "", token: "", email: "", rev: 0 };
    if (ex.gh.repo) $("ghRepo").value = ex.gh.repo;
    if (ex.gh.email) $("ghEmail").value = ex.gh.email;
    if (ex.gh.token) $("ghToken").value = ex.gh.token;
    $("ghConnectBtn").addEventListener("click", ghConnect);
    $("ghSyncBtn").addEventListener("click", ghSyncNow);
    ghStatus(ex.gh.token ? "GitHub storage connected — tap “Sync via GitHub”." : "Not connected yet.");
    syncStatus(ex.sync.token ? "Signed in — tap “Sync now”." : "Not signed in to a sync server yet.");
    updateNotifLabel();
  }
  function defaultPlace() { return ex.place || { lat: -0.42, lng: 36.95, label: "Green Valley (default)" }; }
  function syncStatus(t) { var el = $("syncStatus"); if (el) el.textContent = t; }

  /* ---------------- GPS ---------------- */
  function gps(cb) {
    function done(lat, lng) { ex.place = { lat: lat, lng: lng, label: "Saved location" }; saveEx(); cb(lat, lng); }
    if (window.Capacitor && Capacitor.Plugins && Capacitor.Plugins.Geolocation) {
      Capacitor.Plugins.Geolocation.getCurrentPosition({ enableHighAccuracy: true }).then(function (p) {
        done(p.coords.latitude, p.coords.longitude);
      }).catch(function () { fallback(); });
      return;
    }
    if (!navigator.geolocation) { toast2("GPS is not available on this device — using saved village location."); var p0 = defaultPlace(); cb(p0.lat, p0.lng); return; }
    navigator.geolocation.getCurrentPosition(function (pos) {
      done(pos.coords.latitude, pos.coords.longitude);
    }, function () { fallback(); }, { enableHighAccuracy: true, timeout: 12000 });
    function fallback() { toast2("Could not get GPS — using your saved village location."); var p = defaultPlace(); cb(p.lat, p.lng); }
  }

  /* ---------------- Weather (Open-Meteo, free & no key) ---------------- */
  var WMO = { 0: "Clear", 1: "Mainly clear", 2: "Partly cloudy", 3: "Overcast", 45: "Fog", 51: "Light drizzle", 53: "Drizzle", 55: "Heavy drizzle", 61: "Light rain", 63: "Rain", 65: "Heavy rain", 80: "Showers", 81: "Showers", 82: "Violent showers", 95: "Thunderstorm" };
  function fetchWeather(lat, lng, label) {
    var out = $("wxOut"); if (out) out.innerHTML = '<p class="sub">Fetching live forecast…</p>';
    var url = "https://api.open-meteo.com/v1/forecast?latitude=" + lat + "&longitude=" + lng
      + "&daily=temperature_2m_max,temperature_2m_min,precipitation_sum,weather_code&timezone=auto&forecast_days=7";
    fetch(url).then(function (r) { return r.json(); }).then(function (j) {
      if (!j || !j.daily) throw new Error("bad forecast");
      var place = { lat: lat, lng: lng, label: label, daily: j.daily, fetchedAt: Date.now() };
      ex.place = place; saveEx();
      renderWeather(place);
      initMap();
    }).catch(function () {
      if (ex.place && ex.place.daily) { renderWeather(ex.place); toast2("Offline — showing saved forecast."); }
      else if (out) out.innerHTML = '<p class="sub">Could not fetch weather (needs internet once). Water deeply early morning meanwhile, more on hot dry days.</p>';
    });
  }
  function renderWeather(p) {
    if (!p.daily) return;
    var placeEl = $("wxPlace"); if (placeEl) placeEl.textContent = "📍 " + (p.label || "Saved location") + " · " + p.lat.toFixed(3) + ", " + p.lng.toFixed(3) + (p.fetchedAt ? " · updated " + new Date(p.fetchedAt).toLocaleTimeString() : "");
    var d = p.daily, html = '<div class="wxRow">';
    var rain24 = (d.precipitation_sum[0] || 0) + (d.precipitation_sum[1] || 0);
    for (var i = 0; i < Math.min(5, d.time.length); i++) {
      var day = new Date(d.time[i] + "T12:00:00").toLocaleDateString(undefined, { weekday: "short" });
      html += '<div class="wxDay"><div class="sub">' + day + '</div><div style="font-size:22px">' + (WMO[d.weather_code[i]] ? "🌧" : "☀️") + '</div><b>' + Math.round(d.temperature_2m_max[i]) + '° / ' + Math.round(d.temperature_2m_min[i]) + '°</b><div class="sub">💧 ' + (+d.precipitation_sum[i]).toFixed(1) + ' mm<br>' + (WMO[d.weather_code[i]] || "") + '</div></div>';
    }
    html += "</div>";
    var out = $("wxOut"); if (out) out.innerHTML = html;
    var advice;
    if (rain24 >= 15) advice = "🌧 Rain coming (" + rain24.toFixed(0) + " mm in 48 h): skip watering today — soil will refill. Check drainage around young trees so roots don't sit in water, and hold off fertiliser until after the rain.";
    else if (rain24 >= 5) advice = "🌦 Light rain expected (" + rain24.toFixed(0) + " mm / 48 h): water young trees lightly this morning only if soil is dry 5 cm down; established trees can wait.";
    else if (d.temperature_2m_max[0] >= 32) advice = "🥵 Hot (max " + Math.round(d.temperature_2m_max[0]) + "°C) and dry: water deeply early morning, mulch now if you haven't — mulch can save half your water. Young trees may need water every 2 days this week.";
    else advice = "☀️ Dry week ahead: water young trees deeply 2× this week (10–15 L each), established trees once deeply. Morning watering wastes least to sun and wind.";
    var adv = $("wxAdvice"); if (adv) { adv.hidden = false; adv.textContent = advice; }
    var strip = $("wxStripText");
    if (strip) strip.textContent = "Today " + Math.round(d.temperature_2m_max[0]) + "°/" + Math.round(d.temperature_2m_min[0]) + "°C · rain " + (+d.precipitation_sum[0]).toFixed(1) + " mm · " + (WMO[d.weather_code[0]] || "");
  }

  /* ---------------- Real map (Leaflet + OpenStreetMap) ---------------- */
  var map = null, markers = [];
  function treeCoords(t) {
    if (ex.coords[t.id]) return ex.coords[t.id];
    var p = defaultPlace(), h = 0, i;
    for (i = 0; i < t.id.length; i++) h = (h * 31 + t.id.charCodeAt(i)) >>> 0;
    var dx = ((h % 1000) / 1000 - 0.5) * 0.012, dy = (((h >> 3) % 1000) / 1000 - 0.5) * 0.012;
    return [p.lat + dy, p.lng + dx];
  }
  function initMap() {
    var el = $("leafMap"); if (!el || typeof L === "undefined") return;
    var p = defaultPlace();
    if (!map) {
      map = L.map("leafMap", { scrollWheelZoom: false }).setView([p.lat, p.lng], 15);
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19, attribution: "© OpenStreetMap contributors"
      }).addTo(map);
    }
    markers.forEach(function (m) { map.removeLayer(m); }); markers = [];
    var bounds = [];
    (window.state ? state.trees : []).forEach(function (t) {
      var c = treeCoords(t); bounds.push(c);
      var icon = L.divIcon({
        className: "", html: '<div style="background:#174D35;color:#fff;border:2px solid #fff;border-radius:50%;width:30px;height:30px;display:grid;place-items:center;font-weight:800;box-shadow:0 2px 8px rgba(0,0,0,.3)">' + esc(t.species.slice(0, 1)) + "</div>",
        iconSize: [30, 30], iconAnchor: [15, 15]
      });
      var mk = L.marker(c, { icon: icon }).addTo(map)
        .bindPopup("<b>" + esc(t.name) + "</b><br>" + esc(t.species) + " · " + esc(t.status) + "<br><small>" + esc(t.id) + "</small>");
      mk.on("click", function () { if (window.openTree) openTree(t.id); });
      markers.push(mk);
    });
    if (bounds.length) { try { map.fitBounds(bounds, { padding: [36, 36] }); } catch (e) {} }
    setTimeout(function () { try { map.invalidateSize(); } catch (e) {} }, 120);
  }

  /* ---------------- Plant Doctor ---------------- */
  function diagnose() {
    var species = $("dgSpecies").value, sev = +$("dgSev").value;
    var keys = Object.keys(chosenSymptoms).filter(function (k) { return chosenSymptoms[k]; });
    var out = $("dgOut"); out.hidden = false;
    if (!keys.length) { out.textContent = "Tap at least one symptom above first — e.g. “Yellow leaves”."; return; }
    var lines = ["Likely causes for " + species + ":"], actions = [];
    if (keys.indexOf("yellow") >= 0) { lines.push("• Overwatering / waterlogged roots, or hunger (needs compost/feed)."); actions.push("Check soil 15 cm down: soggy = stop watering & fix drainage; dry = feed with compost at the drip line."); }
    if (keys.indexOf("wilt") >= 0) { lines.push("• Root stress: too dry, or roots rotting from too much water."); actions.push("Dig-check moisture. Dry → deep morning water. Soggy → improve drainage, reduce frequency."); }
    if (keys.indexOf("spots") >= 0) { lines.push("• Fungal leaf spot, favoured by wet leaves & poor airflow."); actions.push("Remove badly spotted leaves (not compost), prune for airflow, water at the base in the morning."); }
    if (keys.indexOf("holes") >= 0) { lines.push("• Chewing insects (caterpillars/beetles)."); actions.push("Hand-pick at dusk, spray neem/soap solution on leaf undersides; encourage birds with a perch."); }
    if (keys.indexOf("sticky") >= 0) { lines.push("• Aphids/mealybug farming ants — sticky honeydew is their trail."); actions.push("Blast off with water, control ants at the trunk, wipe soft scale off young stems."); }
    if (keys.indexOf("drop") >= 0) { lines.push("• Fruit drop: irregular watering, wind, or natural thinning."); actions.push("Water steadily while fruiting (don't let it dry then flood); thin overcrowded fruit."); }
    if (keys.indexOf("flies") >= 0) { lines.push("• Fruit fly — they sting ripening fruit."); actions.push("Hang fruit-fly traps now, pick up fallen fruit daily, harvest ripe fruit promptly."); }
    if (keys.indexOf("slow") >= 0) { lines.push("• Hunger or root competition (grass/weeds stealing water)."); actions.push("Compost ring-feed at the drip line, keep a 1 m weed-free circle, mulch 5–8 cm."); }
    if (sev === 3) actions.push("⚠️ Whole-tree problem: act this week and show a BIBALE8 field officer a photo of the leaves.");
    else if (sev === 2) actions.push("Act this week; re-check in 7 days and log what changed in the tree's care log.");
    var sp = SPECIES[species];
    out.textContent = lines.join("\n") + "\n\nDo this:\n" + actions.map(function (a, i) { return (i + 1) + ". " + a; }).join("\n") + (sp ? "\n\nSpecies note: " + sp.note : "");
  }

  /* ---------------- Calculator ---------------- */
  function calc() {
    var el = $("calcOut"); if (!el) return;
    var s = $("calcSpecies").value, age = Math.max(0, +$("calcAge").value || 0), n = Math.max(1, +$("calcCount").value || 1);
    var sp = SPECIES[s] || {}, matureKg = YIELD[s] || 20;
    var compostPerTree = age < 12 ? 4 : (age < 36 ? 8 : 12);
    var waterPerTree = age < 12 ? 10 : (age < 36 ? 20 : 35);
    var yrsToFruit = sp.first ? Math.max(0, Math.round((sp.first - age) / 12 * 10) / 10) : null;
    var rind = age >= (sp.first || 999) ? " · already fruiting age ✓" : "";
    var expKg = age >= (sp.first || 999) ? Math.round(matureKg * 0.7 * n) : 0;
    el.innerHTML =
      '<div class="kv"><span>Compost / manure per tree per rainy season</span><b>' + compostPerTree + ' kg</b></div>'
      + '<div class="kv"><span>For your ' + n + ' tree(s)</span><b>' + (compostPerTree * n) + ' kg</b></div>'
      + '<div class="kv"><span>Deep watering per tree when dry</span><b>~' + waterPerTree + ' L</b></div>'
      + '<div class="kv"><span>Watering rhythm (guide)</span><b>every ~' + (sp.water || 7) + ' days, more in heat</b></div>'
      + '<div class="kv"><span>First fruit</span><b>' + (yrsToFruit === null ? "—" : (yrsToFruit === 0 ? "now" : "in ~" + yrsToFruit + " yr")) + rind + '</b></div>'
      + '<div class="kv"><span>Expected harvest at maturity</span><b>~' + matureKg + ' kg / tree / yr</b></div>'
      + '<div class="kv"><span>At fruiting age, your ' + n + ' tree(s) ≈</span><b>' + expKg + ' kg/yr · $' + (expKg * (sp.price || 1.5)).toFixed(0) + ' value</b></div>'
      + '<p class="small">Guide figures, not guarantees — local variety, rain and soil decide. Record real harvests in My Garden to beat the estimate.</p>';
  }

  /* ---------------- Care log + scheduler ---------------- */
  function lastCare(tid, type) {
    var list = (ex.care[tid] || []).filter(function (e) { return e.type === type; });
    return list.length ? list[list.length - 1].date : null;
  }
  function plantedOf(t) { return t.planted; }
  function nextDue(t) {
    var sp = SPECIES[t.species] || {};
    function due(type, intervalDays) {
      var last = lastCare(t.id, type) || plantedOf(t);
      var d = new Date(last + "T12:00:00"); d.setDate(d.getDate() + intervalDays);
      return { type: type, date: d.toISOString().slice(0, 10) };
    }
    var items = [
      due("Watered", Math.max(2, sp.water || 7)),
      due("Fed", 90),
      due("Pruned", 180)
    ];
    items.sort(function (a, b) { return a.date < b.date ? -1 : 1; });
    return items[0];
  }
  function daysUntil(iso) {
    var a = new Date(iso + "T12:00:00"), b = new Date(); b.setHours(12, 0, 0, 0);
    return Math.round((a - b) / 86400000);
  }
  function renderDue() {
    var el = $("dueList"); if (!el || typeof state === "undefined") return;
    if (!state.trees.length) { el.innerHTML = '<p class="sub">Register a tree in My Garden and its care schedule appears here.</p>'; return; }
    el.innerHTML = state.trees.map(function (t) {
      var n = nextDue(t), d = daysUntil(n.date);
      var when = d < 0 ? "Overdue by " + (-d) + "d" : (d === 0 ? "Due today" : (d === 1 ? "Tomorrow" : "In " + d + " days"));
      var urgent = d <= 0;
      return '<div class="kv"><span><b>' + esc(t.name) + "</b> — " + n.type.toLowerCase() + "</span><b style='color:" + (urgent ? "var(--gold)" : "inherit") + "'>" + when + " · " + n.date + "</b></div>";
    }).join("");
  }
  function logCare(treeId, type) {
    (ex.care[treeId] = ex.care[treeId] || []).push({ type: type, date: new Date().toISOString().slice(0, 10) });
    saveEx(); renderDue();
    var t = state.trees.find(function (x) { return x.id === treeId; });
    if (t && type === "Watered") { t.water = 100; t.health = Math.min(100, (t.health || 80) + 2); if (window.save) save(); if (window.renderAll) { renderAll(); } }
    toast2(type + " logged ✓ " + (t ? t.name : ""));
    if (window.openTree) { openTree(treeId); }
  }
  /* hook into the tree-detail sheet: add care-log buttons + inject events */
  var sheetObs = new MutationObserver(function () {
    var sheet = $("sheet"); if (!sheet || !sheet.querySelector("#qrCanvas")) return;
    if (sheet.querySelector("#careLogBtns")) return;
    var canvas = sheet.querySelector("#qrCanvas");
    var idEl = Array.prototype.slice.call(sheet.querySelectorAll(".kicker")).map(function (e) { return e.textContent; }).join(" ");
    var t = (window.state || state).trees.find(function (x) { return idEl.indexOf(x.id) >= 0; });
    if (!t) return;
    drawRealQR(canvas, "BIBALE8:" + t.id + " · " + t.species);
    var wrap = document.createElement("div");
    wrap.id = "careLogBtns";
    var events = (ex.care[t.id] || []).slice().reverse().slice(0, 5);
    wrap.innerHTML = '<h4 style="margin:16px 0 0;font-family:Fraunces,serif">Care log</h4>'
      + '<div class="fabRow mt"><button type="button" class="btn leaf sm" data-care="Watered">💧 Watered today</button>'
      + '<button type="button" class="btn ghost sm" data-care="Fed">🌿 Fed / composted</button>'
      + '<button type="button" class="btn ghost sm" data-care="Pruned">✂️ Pruned</button></div>'
      + (events.length ? '<ul class="timeline">' + events.map(function (ev) { return '<li class="done"><span class="dot">✓</span><div><b style="font-size:14px">' + esc(ev.type) + "</b> <span class='sub'>" + esc(ev.date) + "</span></div></li>"; }).join("") + "</ul>" : '<p class="small">No care logged yet — tap a button after you care for this tree and its schedule stays honest.</p>');
    sheet.insertBefore(wrap, sheet.querySelector("div[style*='text-align:center']") || null);
    wrap.addEventListener("click", function (e) {
      var b = e.target.closest("[data-care]"); if (!b) return;
      logCare(t.id, b.dataset.care);
    });
    /* GPS capture on add-tree sheet */
    var file = sheet.querySelector("#tPhoto");
    if (file && !file.dataset.cap) {
      file.dataset.cap = "1"; file.setAttribute("capture", "environment");
      var btn = document.createElement("button");
      btn.type = "button"; btn.className = "chip"; btn.style.marginTop = "10px";
      btn.textContent = "📍 Pin this tree to my GPS location";
      btn.addEventListener("click", function () {
        gps(function (lat, lng) { pendingCoords = [lat, lng]; ex.coords["__pending"] = [lat, lng]; saveEx(); btn.textContent = "✓ GPS pinned — register the tree"; });
      });
      var form = sheet.querySelector("#treeForm");
      if (form) form.appendChild(btn);
    }
  });

  /* ---------------- Real QR ---------------- */
  function drawRealQR(canvas, text) {
    if (typeof qrcode === "undefined") return; /* v1 pattern remains as offline fallback */
    try {
      var qr = qrcode(0, "M"); qr.addData(text); qr.make();
      var n = qr.getModuleCount(), cell = canvas.width / n, ctx = canvas.getContext("2d");
      ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, canvas.width, canvas.height); ctx.fillStyle = "#14402a";
      for (var y = 0; y < n; y++) for (var x = 0; x < n; x++) if (qr.isDark(y, x)) ctx.fillRect(Math.floor(x * cell), Math.floor(y * cell), Math.ceil(cell), Math.ceil(cell));
    } catch (e) { /* fallback pattern stays */ }
  }

  /* ---------------- Photo compression (capture phase, replaces v1 raw read) ---------------- */
  document.addEventListener("change", function (e) {
    if (!e.target || e.target.id !== "tPhoto" || !e.target.files || !e.target.files[0]) return;
    e.stopPropagation(); e.preventDefault();
    var file = e.target.files[0], url = URL.createObjectURL(file), img = new Image();
    img.onload = function () {
      var max = 1024, scale = Math.min(1, max / Math.max(img.width, img.height));
      var c = document.createElement("canvas");
      c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      var data = c.toDataURL("image/jpeg", 0.82);
      try { window.pickedPhoto = data; } catch (err) {}
      /* v1 reads its own global; assign via eval-free trick: set on window scope var */
      try { (function () { pickedPhoto = data; })(); } catch (err) {}
      var prev = $("tPreview"); if (prev) { prev.src = data; prev.classList.remove("hidden"); }
      URL.revokeObjectURL(url);
      toast2("Photo added 📷 (compressed for low-data sync)");
    };
    img.src = url;
  }, true);

  /* GPS-pin the tree just registered (v1 handler runs first) */
  document.addEventListener("submit", function (e) {
    if (!e.target || e.target.id !== "treeForm") return;
    setTimeout(function () {
      var pc = ex.coords.__pending || pendingCoords;
      if (pc && window.state && state.trees[0]) {
        ex.coords[state.trees[0].id] = pc; delete ex.coords.__pending; pendingCoords = null;
        saveEx(); if (window.save) save();
      }
    }, 30);
  });

  /* ---------------- Notifications ---------------- */
  function updateNotifLabel() {
    var el = $("notifState"); if (!el) return;
    if (!("Notification" in window)) { el.textContent = "Notifications not supported here — due list in Tools still works."; return; }
    el.textContent = Notification.permission === "granted" ? "Reminders on ✓ (checked while app is open)" : (Notification.permission === "denied" ? "Blocked in browser settings." : "Not enabled yet.");
  }
  function enableNotifications() {
    if (!("Notification" in window)) { toast2("Notifications aren't supported on this device/browser."); return; }
    Notification.requestPermission().then(function (p) {
      updateNotifLabel();
      toast2(p === "granted" ? "Care reminders on 🔔" : "Permission: " + p);
      if (p === "granted") checkReminders(true);
    });
  }
  function checkReminders(force) {
    if (!("Notification" in window) || Notification.permission !== "granted" || typeof state === "undefined") return;
    var today = new Date().toISOString().slice(0, 10);
    state.trees.forEach(function (t) {
      var n = nextDue(t), key = t.id + ":" + n.type + ":" + n.date;
      if (daysUntil(n.date) <= 0 && !ex.notified[key]) {
        ex.notified[key] = today; saveEx();
        try { new Notification("BIBALE8 care due 🌱", { body: t.name + " — " + n.type.toLowerCase() + " (was due " + n.date + ")", icon: "icons/icon-192.png" }); } catch (e) {}
      }
    });
  }
  setInterval(function () { checkReminders(false); }, 60000);

  /* ---------------- Backup / export / import / labels ---------------- */
  function download(name, content, type) {
    var blob = content instanceof Blob ? content : new Blob([content], { type: type || "application/json" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1500);
  }
  function exportJSON() {
    download("bibale8-backup-" + new Date().toISOString().slice(0, 10) + ".json", JSON.stringify({ app: "BIBALE8", exportedAt: new Date().toISOString(), state: state, extra: ex }, null, 2));
    toast2("Backup downloaded ⬇");
  }
  function exportCSV() {
    var rows = [["tree", "species", "date", "kg", "use", "est_value"]];
    (state.harvests || []).forEach(function (h) {
      var sp = SPECIES[h.species] || {};
      rows.push([h.tree, h.species, h.date, h.kg, h.use, ((+h.kg) * (sp.price || 1.5)).toFixed(2)]);
    });
    download("bibale8-harvests.csv", rows.map(function (r) { return r.map(function (c) { return '"' + String(c).replace(/"/g, '""') + '"'; }).join(","); }).join("\n"), "text/csv");
    toast2("Harvest CSV downloaded ⬇");
  }
  function importJSON(e) {
    var f = e.target.files && e.target.files[0]; if (!f) return;
    var r = new FileReader();
    r.onload = function () {
      try {
        var j = JSON.parse(String(r.result));
        var incoming = j.state || j;
        if (!incoming.trees) throw new Error("No BIBALE8 garden data in that file.");
        /* replace, but keep a safety copy of the current garden first */
        try { localStorage.setItem("bibale8_v2_preimport", JSON.stringify(state)); } catch (err) {}
        Object.keys(state).forEach(function (k) { delete state[k]; });
        Object.assign(state, incoming);
        if (j.extra) { ex = Object.assign(ex, j.extra); saveEx(); }
        if (window.save) save(); if (window.renderAll) renderAll(); renderDue(); initMap();
        toast2("Backup restored ✓ Previous garden kept as a safety copy.");
      } catch (err) { toast2("Import failed: " + err.message); }
    };
    r.readAsText(f);
  }
  function printLabels() {
    var old = document.querySelector(".labelSheet"); if (old) old.remove();
    var div = document.createElement("div"); div.className = "labelSheet";
    div.innerHTML = "<h1>BIBALE8 tree labels</h1>" + state.trees.map(function (t) {
      return '<div class="tlabel"><b style="font-size:20px">' + esc(t.name) + "</b><br>" + esc(t.species) + " · " + esc(t.id) + "<br>Planted " + (t.planted || "") + ' · <span class="qrslot" data-id="' + esc(t.id) + '"></span></div>';
    }).join("");
    document.body.appendChild(div);
    div.querySelectorAll(".qrslot").forEach(function (slot) {
      var t = state.trees.find(function (x) { return x.id === slot.dataset.id; });
      var c = document.createElement("canvas"); c.width = 140; c.height = 140;
      slot.appendChild(c); drawRealQR(c, "BIBALE8:" + t.id + " · " + t.species);
    });
    toast2("Labels ready — use your browser/desktop Print (Ctrl/Cmd+P).");
    setTimeout(function () { try { window.print(); } catch (e) {} }, 350);
  }

  /* ---------------- Sync server client ---------------- */
  function serverBase() {
    var v = ($("syncUrl") && $("syncUrl").value || "").trim().replace(/\/$/, "");
    if (v) return v;
    if (/^https?:$/.test(location.protocol)) return location.origin;
    return "http://localhost:8787";
  }
  function pubHeaders() {
    /* ngrok free tier shows a browser interstitial unless this header is sent */
    try { return serverBase().indexOf("ngrok") >= 0 ? { "ngrok-skip-browser-warning": "1" } : {}; } catch (e) { return {}; }
  }
  function api(path, opts) {
    opts = opts || {};
    var headers = Object.assign({ "Content-Type": "application/json" }, pubHeaders());
    if (ex.sync.token) headers.Authorization = "Bearer " + ex.sync.token;
    return fetch(serverBase() + path, Object.assign({ headers: headers }, opts)).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok) throw new Error(j.error || ("Server " + r.status));
        return j;
      });
    });
  }
  function syncAuth(isLogin) {
    var email = $("syncEmail").value.trim(), pass = $("syncPass").value;
    if (!email || pass.length < 6) { syncStatus("Enter an email and a password of at least 6 characters."); return; }
    ex.sync.url = serverBase(); ex.sync.email = email; saveEx();
    api(isLogin ? "/api/login" : "/api/register", {
      method: "POST",
      body: JSON.stringify({ email: email, password: pass, name: (window.state && state.user.name) || "BIBALE8 gardener", household: (window.state && state.user.household) || "", village: (window.state && state.user.village) || "", phone: "" })
    }).then(function (j) {
      ex.sync.token = j.token; saveEx();
      syncStatus("✓ Signed in as " + email + ". Tap Sync now.");
      toast2("Sync account ready ✓");
      refreshAcctUI();
      syncNow();
    }).catch(function (e) { syncStatus("Sign-in failed: " + e.message + " — is the server running at " + serverBase() + "?"); });
  }
  function syncNow() {
    if (!ex.sync.token) { syncStatus("Sign in first (create a sync account above)."); return; }
    syncStatus("Syncing…");
    api("/api/sync").then(function (remote) {
      var localDoc = { trees: state.trees, harvests: state.harvests, posts: state.posts, tasks: state.tasks, announcements: state.announcements, user: state.user };
      var hasRemote = remote && remote.doc && remote.rev > 0;
      if (hasRemote && remote.rev !== (ex.sync.rev || 0)) {
        /* server moved since we last synced: union-merge so nothing is lost, then push merged-back */
        function unionById(remoteArr, localArr, keyFn) {
          var seen = {}, out = [];
          (remoteArr || []).forEach(function (x) { seen[keyFn(x)] = 1; out.push(x); });
          (localArr || []).forEach(function (x) { if (!seen[keyFn(x)]) out.push(x); });
          return out;
        }
        state.trees = unionById(remote.doc.trees, localDoc.trees, function (x) { return x.id; });
        state.harvests = unionById(remote.doc.harvests, localDoc.harvests, function (x) { return x.tree + "|" + x.date + "|" + x.kg; });
        state.posts = unionById(remote.doc.posts, localDoc.posts, function (x) { return x.who + "|" + x.date + "|" + x.text; });
        state.tasks = unionById(remote.doc.tasks, localDoc.tasks, function (x) { return x.id || (x.title + "|" + x.when); });
        state.announcements = unionById(remote.doc.announcements, localDoc.announcements, function (x) { return x.title + "|" + x.date; });
        state.user = remote.doc.user || state.user;
        if (window.save) save(); if (window.renderAll) renderAll(); renderDue();
        localDoc = { trees: state.trees, harvests: state.harvests, posts: state.posts, tasks: state.tasks, announcements: state.announcements, user: state.user };
        syncStatus("Pulled newer server garden ✓ — now pushing merged copy…");
      }
      return api("/api/sync", { method: "PUT", body: JSON.stringify({ rev: ex.sync.rev || 0, doc: localDoc }) });
    }).then(function (j) {
      ex.sync.rev = j.rev; saveEx();
      syncStatus("✓ Synced · server revision " + j.rev + " · " + new Date().toLocaleTimeString());
      toast2("Synced with server ✓");
    }).catch(function (e) { syncStatus("Sync failed: " + e.message); });
  }
  /* ---------------- GitHub-only sync (Contents API, no server) ----------------
     Stores this household's garden document as households/<email-slug>.json
     in a private repo the user owns, using a fine-grained Contents token
     that lives only on this device. Admin announcements live in
     announcements.json in the same repo (admin edits it on github.com). */
  function ghStatus(t) { var el = $("ghStatus"); if (el) el.textContent = t; }
  function b64enc(s) { return btoa(unescape(encodeURIComponent(s))); }
  function b64dec(s) { return decodeURIComponent(escape(atob(String(s).replace(/\n/g, "")))); }
  function ghCfg() {
    ex.gh = ex.gh || {};
    return {
      repo: (($("ghRepo") && $("ghRepo").value) || ex.gh.repo || "").trim(),
      token: (($("ghToken") && $("ghToken").value) || ex.gh.token || "").trim(),
      email: ((($("ghEmail") && $("ghEmail").value) || ex.gh.email || "")).trim().toLowerCase()
    };
  }
  function ghApi(repo, path, opts) {
    opts = opts || {};
    var headers = { "Accept": "application/vnd.github+json", "Content-Type": "application/json" };
    var cfg = ghCfg();
    if (cfg.token) headers.Authorization = "Bearer " + cfg.token;
    return fetch("https://api.github.com/repos/" + repo + "/contents/" + path, Object.assign({ headers: headers }, opts))
      .then(function (r) {
        return r.text().then(function (txt) {
          var j = {}; try { j = JSON.parse(txt); } catch (e) {}
          if (!r.ok) { var err = new Error(j.message || ("GitHub " + r.status)); err.status = r.status; throw err; }
          return j;
        });
      });
  }
  function ghConnect() {
    var cfg = ghCfg();
    if (!cfg.repo || cfg.repo.indexOf("/") < 0) { ghStatus("Enter the repo as owner/name, e.g. Darkprincie/bibale8-data."); return; }
    if (!cfg.token) { ghStatus("Paste your fine-grained token first (Contents read/write on that repo only)."); return; }
    if (!cfg.email) { ghStatus("Enter your sync email — it names your data file in the repo."); return; }
    ex.gh = { repo: cfg.repo, token: cfg.token, email: cfg.email, rev: ex.gh.rev || 0 }; saveEx();
    ghApi(cfg.repo, "", {}).catch(function () { return null; }).then(function () {
      return fetch("https://api.github.com/user", { headers: { Authorization: "Bearer " + cfg.token, Accept: "application/vnd.github+json" } })
        .then(function (r) { return r.json(); });
    }).then(function (me) {
      var owner = cfg.repo.split("/")[0];
      if (me && me.login && me.login.toLowerCase() !== owner.toLowerCase()) {
        ghStatus("Connected, but token user is “" + me.login + "” while repo owner is “" + owner + "” — fine-grained tokens can only access repos owned by their user/org, so double-check the repo slug.");
        return;
      }
      ghStatus("✓ Connected to " + cfg.repo + " — tap “Sync via GitHub”.");
      toast2("GitHub storage connected ✓");
    }).catch(function (e) { ghStatus("Connect failed: " + e.message + " (check repo exists, token not expired, Contents permission granted)."); });
  }
  function ghFileFor(email) { return "households/" + email.replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") + ".json"; }
  function ghGetJson(repo, path) {
    return ghApi(repo, path, { method: "GET" }).then(function (j) {
      return { sha: j.sha, data: JSON.parse(b64dec(j.content)) };
    }).catch(function (e) {
      if (e.status === 404) return null;
      throw e;
    });
  }
  function ghPutJson(repo, path, data, message) {
    return ghGetJson(repo, path).then(function (existing) {
      var body = { message: message, content: b64enc(JSON.stringify(data, null, 2)), branch: "main" };
      if (existing) body.sha = existing.sha;
      return ghApi(repo, path, { method: "PUT", body: JSON.stringify(body) });
    });
  }
  function ghSyncNow() {
    var cfg = ghCfg();
    if (!cfg.token || !cfg.repo || !cfg.email) { ghStatus("Connect GitHub storage first (repo, token and email above)."); return; }
    ex.gh = { repo: cfg.repo, token: cfg.token, email: cfg.email, rev: ex.gh.rev || 0 }; saveEx();
    var path = ghFileFor(cfg.email);
    ghStatus("Syncing via GitHub…");
    var remote = null;
    ghGetJson(cfg.repo, path).then(function (r) {
      remote = r;
      var localDoc = { trees: state.trees, harvests: state.harvests, posts: state.posts, tasks: state.tasks, announcements: state.announcements, user: state.user };
      if (remote && remote.data && remote.data.doc && remote.data.rev !== (ex.gh.rev || 0)) {
        function union(remoteArr, localArr, keyFn) {
          var seen = {}, out = [];
          (remoteArr || []).forEach(function (x) { seen[keyFn(x)] = 1; out.push(x); });
          (localArr || []).forEach(function (x) { if (!seen[keyFn(x)]) out.push(x); });
          return out;
        }
        var rd = remote.data.doc;
        state.trees = union(rd.trees, localDoc.trees, function (x) { return x.id; });
        state.harvests = union(rd.harvests, localDoc.harvests, function (x) { return x.tree + "|" + x.date + "|" + x.kg; });
        state.posts = union(rd.posts, localDoc.posts, function (x) { return x.who + "|" + x.date + "|" + x.text; });
        state.tasks = union(rd.tasks, localDoc.tasks, function (x) { return x.id || (x.title + "|" + x.when); });
        state.announcements = union(rd.announcements, localDoc.announcements, function (x) { return x.title + "|" + x.date; });
        state.user = rd.user || state.user;
        if (window.save) save(); if (window.renderAll) renderAll(); renderDue();
        localDoc = { trees: state.trees, harvests: state.harvests, posts: state.posts, tasks: state.tasks, announcements: state.announcements, user: state.user };
      }
      var newRev = ((remote && remote.data && remote.data.rev) || ex.gh.rev || 0) + 1;
      return ghPutJson(cfg.repo, path, { rev: newRev, updatedAt: new Date().toISOString(), doc: localDoc }, "BIBALE8 sync " + cfg.email + " rev " + newRev)
        .then(function () { ex.gh.rev = newRev; saveEx(); return newRev; });
    }).then(function (newRev) {
      /* also pull shared announcements.json (admin-managed on github.com) */
      return ghGetJson(cfg.repo, "announcements.json").catch(function () { return null; }).then(function (ann) {
        if (ann && ann.data && ann.data.announcements) {
          ann.data.announcements.forEach(function (a) {
            if (!state.announcements.some(function (b) { return b.title === a.title && b.date === a.date; })) state.announcements.unshift(a);
          });
          if (window.save) save(); if (window.renderAll) renderAll();
        }
        ghStatus("✓ Synced via GitHub · revision " + newRev + " · " + new Date().toLocaleTimeString());
        toast2("Synced via GitHub ✓");
      });
    }).catch(function (e) { ghStatus("GitHub sync failed: " + e.message + " (token needs Contents read/write on " + cfg.repo + ")."); });
  }
  /* ---------------- Account security (sign-out, sessions, password) ---------------- */
  function acctStatus(t) { var el = $("acctStatus"); if (el) el.textContent = t; }
  function refreshAcctUI() {
    var note = $("sessNote");
    if (!ex.sync.token) { acctStatus("Not signed in to the sync server. Create an account or sign in above — your garden data is private to your account."); if (note) note.textContent = ""; return; }
    api("/api/me").then(function (j) {
      acctStatus("✓ Signed in as " + j.user.email + " (" + (j.user.role === "admin" ? "control center admin" : "household") + "). Only this account can access this garden on the server.");
      return api("/api/sessions");
    }).then(function (j) {
      if (note && j && j.sessions) note.textContent = j.sessions.length + " active session(s) on your account.";
    }).catch(function (e) { acctStatus("Signed-in check failed: " + e.message); });
  }
  function syncLogout() {
    if (!ex.sync.token) { acctStatus("You are not signed in."); return; }
    api("/api/logout", { method: "POST", body: "{}" }).catch(function () {}).then(function () {
      ex.sync.token = ""; ex.sync.rev = 0; saveEx();
      syncStatus("Signed out of the sync server on this device.");
      acctStatus("Signed out ✓ This device no longer holds a session for your account.");
      toast2("Signed out ✓");
    });
  }
  function revokeOtherSessions() {
    if (!ex.sync.token) { acctStatus("Sign in first."); return; }
    api("/api/sessions/revoke-others", { method: "POST", body: "{}" }).then(function () {
      acctStatus("✓ All your other devices are now signed out. This device stays signed in.");
      toast2("Other devices signed out ✓");
      refreshAcctUI();
    }).catch(function (e) { acctStatus("Failed: " + e.message); });
  }
  function changePassword() {
    if (!ex.sync.token) { acctStatus("Sign in first, then change your password."); return; }
    var cur = $("acctCur").value, nw = $("acctNew").value;
    if (!cur || nw.length < 8) { acctStatus("Enter your current password and a new password of 8+ characters."); return; }
    api("/api/password/change", { method: "POST", body: JSON.stringify({ currentPassword: cur, newPassword: nw }) }).then(function () {
      $("acctCur").value = ""; $("acctNew").value = "";
      acctStatus("✓ Password changed.");
      toast2("Password changed ✓");
    }).catch(function (e) { acctStatus("Change failed: " + e.message); });
  }
  function requestReset() {
    var email = (($("syncEmail").value || "")).trim();
    if (!email) { acctStatus("Enter your account email above first, then tap Email me a reset link."); return; }
    ex.sync.email = email; ex.sync.url = serverBase(); saveEx();
    fetch(serverBase() + "/api/password-reset/request", { method: "POST", headers: Object.assign({ "Content-Type": "application/json" }, pubHeaders()), body: JSON.stringify({ email: email }) })
      .then(function (r) { return r.json().catch(function () { return {}; }); })
      .then(function (j) { acctStatus(j.message || "If an account exists for that email, a single-use reset link is on its way (valid 1 hour). Check your inbox (and spam folder)."); })
      .catch(function (e) { acctStatus("Reset request failed: " + e.message + " — is the server URL correct and online?"); });
  }
  function confirmReset() {
    var token = ($("resetToken").value || "").trim(), nw = $("resetNew").value;
    if (!token || nw.length < 8) { acctStatus("Paste the reset token from your email and choose a new password (8+ characters)."); return; }
    fetch(serverBase() + "/api/password-reset/confirm", { method: "POST", headers: Object.assign({ "Content-Type": "application/json" }, pubHeaders()), body: JSON.stringify({ token: token, newPassword: nw }) })
      .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || "Reset failed"); return j; }); })
      .then(function () {
        ex.sync.token = ""; ex.sync.rev = 0; saveEx();
        $("resetToken").value = ""; $("resetNew").value = "";
        acctStatus("✓ Password reset. All old sessions were signed out — sign in above with your new password.");
        syncStatus("Password reset — sign in with the new password.");
        toast2("Password reset ✓ Sign in now");
        refreshAcctUI();
      })
      .catch(function (e) { acctStatus("Reset failed: " + e.message); });
  }
  /* pull admin announcements whenever the app boots (if signed in) */
  function pullAnnouncements() {
    if (!ex.sync.token) return;
    api("/api/announcements").then(function (j) {
      if (j && j.announcements && j.announcements.length && window.state) {
        var added = 0;
        j.announcements.forEach(function (a) {
          if (!state.announcements.some(function (b) { return b.title === a.title && b.date === a.date; })) { state.announcements.unshift(a); added++; }
        });
        if (added) { save(); if (window.renderAll) renderAll(); }
      }
    }).catch(function () {});
  }

  /* ---------------- PWA install + SW ---------------- */
  var deferredPrompt = null;
  window.addEventListener("beforeinstallprompt", function (e) {
    e.preventDefault(); deferredPrompt = e;
    var b = $("installBtn"); if (b) b.style.display = "";
  });
  document.addEventListener("click", function (e) {
    if (e.target && e.target.id === "installBtn" && deferredPrompt) {
      deferredPrompt.prompt();
      deferredPrompt.userChoice.then(function () { deferredPrompt = null; var b = $("installBtn"); if (b) b.style.display = "none"; });
    }
  });
  if ("serviceWorker" in navigator && /^https?:$/.test(location.protocol)) {
    window.addEventListener("load", function () {
      navigator.serviceWorker.register("sw.js").catch(function () {});
    });
  }

  /* ---------------- Live admin control center ---------------- */
  var adminWired = false;
  function renderAdminLive() {
    var tag = $("adminRoleTag");
    if (!ex.sync.token) { if (tag) tag.textContent = "Control center — sign in at Tools for live data"; return; }
    api("/api/admin/overview").then(function (j) {
      if (tag) tag.textContent = "● Live control center (server database)";
      var t = j.totals;
      var tiles = [
        { k: "Registered accounts", v: t.users, d: t.activeUsers + " active" },
        { k: "Trees registered", v: t.trees, d: t.fruiting + " fruit-producing" },
        { k: "Harvest recorded", v: t.kg + " kg", d: "Across all households" },
        { k: "Announcements", v: t.announcements, d: "Published by admins" }
      ];
      $("adminTiles").innerHTML = tiles.map(function (x) { return '<div class="card flat"><div class="kicker">' + x.k + '</div><div class="bigNum">' + x.v + '</div><div class="sub">' + x.d + '</div></div>'; }).join("");
      $("adminUsers").innerHTML = j.users.map(function (u) {
        var acts = (u.status === "disabled"
          ? '<button class="chip" type="button" data-admin-act="enable" data-uid="' + u.id + '">Enable</button>'
          : '<button class="chip" type="button" data-admin-act="disable" data-uid="' + u.id + '">Disable</button>')
          + ' <button class="chip" type="button" data-admin-act="reset" data-uid="' + u.id + '" data-email="' + esc(u.email) + '">Reset pw</button>'
          + ' <button class="chip gold" type="button" data-admin-act="delete" data-uid="' + u.id + '" data-email="' + esc(u.email) + '">Delete</button>';
        return '<tr><td><b>' + esc(u.name || u.email) + '</b><br><span class="sub">' + esc(u.email) + (u.role === "admin" ? " · <b>ADMIN</b>" : "") + '</span></td>'
          + '<td>' + esc(u.household || "—") + '<br><span class="sub">' + esc(u.village || "") + '</span></td>'
          + '<td>' + u.trees + '</td><td>' + u.fruiting + '</td>'
          + '<td>' + (u.status === "disabled" ? '<span class="tag">disabled</span>' : '<span class="tag green">active</span>') + '<br><span class="sub">last login ' + (u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleDateString() : "never") + '</span></td>'
          + '<td style="white-space:nowrap">' + acts + '</td></tr>';
      }).join("") || '<tr><td colspan="6">No accounts yet.</td></tr>';
      return api("/api/admin/audit");
    }).then(function (j) {
      if (!j || !j.audit) return;
      var card = $("auditCard");
      if (!card) {
        card = document.createElement("section");
        card.className = "card mt"; card.id = "auditCard";
        var usersCard = $("adminUsers") ? $("adminUsers").closest(".card") : null;
        if (usersCard && usersCard.parentNode) usersCard.parentNode.insertBefore(card, usersCard.nextSibling);
        else return;
      }
      card.innerHTML = '<h3 style="font-size:22px">Security & admin audit log</h3><div class="mt">'
        + j.audit.slice(0, 25).map(function (a) {
          return '<div class="kv"><span><b>' + esc(a.action) + "</b> <span class='sub'>" + esc(a.detail || a.target || "") + "</span></span><b>" + esc(new Date(a.at).toLocaleString()) + "</b></div>";
        }).join("") + '</div><p class="small mt">Every login, password change/reset, disable, deletion and announcement is recorded here.</p>';
    }).catch(function (e) {
      if (tag) tag.textContent = "Admins only";
      $("adminTiles").innerHTML = '<div class="card flat" style="grid-column:1/-1"><b>Control center is for BIBALE8 admins.</b><div class="sub" style="margin-top:6px">You are signed in as a household user (' + esc(e.message.includes("Admins only") ? "admin role required" : e.message) + '). To become admin, your email must be listed in the server’s ADMIN_EMAILS before you register.</div></div>';
    });
  }
  function wireAdminActions() {
    if (adminWired) return; adminWired = true;
    document.addEventListener("click", function (e) {
      var b = e.target.closest && e.target.closest("[data-admin-act]");
      if (!b || !ex.sync.token) return;
      var uid = b.dataset.uid, act = b.dataset.adminAct;
      if (act === "disable" || act === "enable") {
        api("/api/admin/users/" + uid + "/status", { method: "POST", body: JSON.stringify({ status: act === "disable" ? "disabled" : "active" }) })
          .then(function () { toast2("Account " + (act === "disable" ? "disabled — sessions revoked" : "re-enabled") + " ✓"); renderAdminLive(); })
          .catch(function (err) { toast2("Failed: " + err.message); });
      } else if (act === "reset") {
        api("/api/admin/users/" + uid + "/reset-password", { method: "POST", body: "{}" }).then(function (j) {
          if (window.openSheet) openSheet('<div class="fabRow" style="justify-content:space-between"><h3>Temporary password</h3><button class="chip" type="button" onclick="closeSheet()">✕</button></div>'
            + '<p class="sub">For <b>' + esc(b.dataset.email) + '</b>. Give this to the account owner securely (in person / phone call — never email). All their sessions were signed out; they should change it after signing in.</p>'
            + '<div class="diagOut" style="font-size:20px;font-weight:800;text-align:center">' + esc(j.temporaryPassword || "") + '</div>');
        }).catch(function (err) { toast2("Reset failed: " + err.message); });
      } else if (act === "delete") {
        if (!b.dataset.armed) {
          b.dataset.armed = "1"; b.textContent = "Confirm delete?";
          setTimeout(function () { if (b.isConnected) { delete b.dataset.armed; b.textContent = "Delete"; } }, 3500);
          return;
        }
        api("/api/admin/users/" + uid, { method: "DELETE" }).then(function () { toast2("Account deleted ✓"); renderAdminLive(); })
          .catch(function (err) { toast2("Delete failed: " + err.message); });
      }
    });
    /* publish announcements through the server when signed in */
    document.addEventListener("submit", function (e) {
      if (!e.target || e.target.id !== "announceForm" || !ex.sync.token) return;
      e.preventDefault(); e.stopPropagation();
      var title = $("annTitle").value.trim(), body = $("annBody").value.trim();
      if (!title || !body) return;
      api("/api/announcements", { method: "POST", body: JSON.stringify({ title: title, body: body }) }).then(function (j) {
        $("annTitle").value = ""; $("annBody").value = "";
        if (window.state && j.announcement) { state.announcements.unshift(j.announcement); save(); if (window.renderAnnouncements) renderAnnouncements(); }
        toast2("Published to all households ✓");
        renderAdminLive();
      }).catch(function (err) { toast2("Publish failed: " + err.message); });
    }, true);
  }

  /* ---------------- Boot ---------------- */
  function boot() {
    var sheet = $("sheet");
    if (sheet) sheetObs.observe(sheet, { childList: true, subtree: true });
    buildToolsView();
    wireAdminActions();
    /* password-reset email links land as #reset=<token> — prefill the form */
    try {
      var rt = sessionStorage.getItem("bibale8_reset") || "";
      if (rt && $("resetToken")) {
        $("resetToken").value = rt;
        acctStatus("Reset link detected — choose a new password below and tap “Reset password with token”.");
        if (window.show) show("tools");
      }
    } catch (e) {}
    pullAnnouncements();
    if (ex.gh && ex.gh.token && ex.gh.repo) {
      ghGetJson(ex.gh.repo, "announcements.json").then(function (ann) {
        if (ann && ann.data && ann.data.announcements && window.state) {
          var added = false;
          ann.data.announcements.forEach(function (a) {
            if (!state.announcements.some(function (b) { return b.title === a.title && b.date === a.date; })) { state.announcements.unshift(a); added = true; }
          });
          if (added && window.save) { save(); if (window.renderAll) renderAll(); }
        }
      }).catch(function () {});
    }
    checkReminders(false);
    /* keep due list + map fresh after core renders */
    var origRender = window.renderAll;
    if (typeof origRender === "function") {
      window.renderAll = function () { origRender(); renderDue(); if (map) initMap(); };
    }
    var hash = (location.hash || "").replace("#", "");
    if (window.show) {
      var origShow = window.show;
      window.show = function (id) { origShow(id); if (id === "tools") setTimeout(initMap, 80); if (id === "admin") setTimeout(renderAdminLive, 60); };
    }
    if (hash === "tools" && window.show) show("tools");
    if (window.show) { /* re-apply current view so Tools button state is right */ show(hash && VIEWS.indexOf(hash) >= 0 ? hash : "home"); }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot); else boot();
})();
