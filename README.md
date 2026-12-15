# BIBALE8 — Plant Once, Harvest Forever

Sustainable fruit-gardening platform: households register fruit trees, get
weather-driven care reminders, track harvests and savings, learn, and connect
as a community — with an admin dashboard for BIBALE8 coordinators.

Brand: Forest Green `#174D35` · Leaf Green `#75A95B` · Cream `#F5F1E5` ·
Harvest Gold `#DDAE51`. Phone-first layout (like your reference screens),
expands gracefully on desktop.

---

## 📥 Get BIBALE8 on your device

All finished downloads are in the **`dist/`** folder:

| Platform | File | How to install |
|---|---|---|
| **Android** | `dist/BIBALE8-Android-v2.0.0.apk` (4.2 MB) | Copy to phone → tap it → Allow “install from this source” → Install. Debug-signed (installable anywhere; for Play Store you'd sign a release build). |
| **Linux** | `dist/bibale8_2.0.0_amd64.deb` | `sudo dpkg -i bibale8_2.0.0_amd64.deb` (or double-click in Software store) |
| **Linux (any distro)** | `dist/BIBALE8-Linux-portable.zip` | Unzip anywhere → run `./BIBALE8/BIBALE8` (verified launching) |
| **Windows / macOS / iOS / Android — web app** | `dist/BIBALE8-Web-PWA.zip` | Host the `app/` folder (see INSTALL.txt inside the zip), then: Chrome/Edge address-bar **Install** icon (Windows/macOS/Linux/Android), or Safari **Share → Add to Home Screen** (iPhone/iPad). Full offline PWA. |
| **Windows .exe / macOS .dmg / Linux AppImage / iOS** | Built by CI | Push this folder to GitHub and run the included **Actions → “Build BIBALE8 apps”** workflow (`.github/workflows/release.yml`). It builds: Windows Setup `.exe`+zip, macOS `.dmg`+zip (unsigned), Linux AppImage+deb, Android APK, and an unsigned iOS `.ipa`. Unsigned desktop/iOS builds: Windows SmartScreen “More info → Run anyway”; macOS right-click → Open; iOS sideloading needs your own Apple signing (free personal team in Xcode works). |

Also just open **`app/index.html`** in any browser to run it (best served via
the included server, below). `bibale8-standalone.html` + `index.html` at the
repo root are the original v1 core the v2 app is assembled from
(`scripts/build-app.py`).

### Run the sync server (accounts + multi-device sync + admin)
```bash
node server/server.js                 # serves app + API on http://localhost:8787
ADMIN_EMAILS=you@example.com node server/server.js   # make yourself admin
```
Zero dependencies (Node ≥18 only). Data in `server/data.json`
(passwords scrypt-hashed, sessions expire in 30 days).
Test it anytime: `node server/test-api.js` — 12 end-to-end checks.

In the app: **Tools → Backup & sync** → enter the server address → create an
account → Sync now. Your garden then follows you across phone/computer, and
admin announcements published on the server appear on every household's Home.

---

## ✨ What's real in v2 (not mock-ups)

- **Live weather & watering advice** — Open-Meteo 7-day forecast for your GPS
  or village location; advice changes with rain/heat (“skip watering — 18 mm
  coming”, “hot & dry: water deeply, mulch now”). Cached for offline use.
- **Real map** — OpenStreetMap/Leaflet with a pin per tree; pin new trees to
  your exact GPS, tap a pin to open that tree.
- **Real QR codes** — standards-compliant QR (qrcode-generator) encoding
  `BIBALE8:<tree-id>` on every tree page, plus printable labels for all trees
  (Tools → Print tree labels; great for tags tied to the trunk).
- **Care log + scheduler** — log Watered/Fed/Pruned per tree; the app computes
  each tree's next due date from species guides and shows overdue first.
  Optional browser notifications when care falls due.
- **Plant Doctor** — tap symptoms (yellow leaves, spots, fruit fly…) + severity
  → likely causes and ordered actions for that species.
- **Feed & harvest calculator** — compost kg, watering litres/rhythm, first-fruit
  timing and expected kg/value for species × age × tree count.
- **Real accounts & sync** — register/sign in (hashed passwords, tokens),
  revision-checked sync with union merge (nothing lost on conflicts), admin-only
  announcements broadcast to households, admin overview of users/trees/harvests.
- **Camera photos, compressed** — phone camera capture with automatic resize
  (low-data friendly), shown on tree cards.
- **Backups you own** — export/import full garden JSON, harvests CSV for
  spreadsheets; import keeps a safety copy of the previous garden.
- **Offline-first PWA** — service-worker app shell, installable on all
  platforms, works with no connection (weather/map refresh when back online).
- **Everything from v1** — dashboard, My Garden (10 species, growth/health,
  unique `B8-XXX-####` IDs), harvest→savings tracking, Learn guides, Community,
  My Impact charts, Household/Admin switch (admin view uses **live server data**
  when signed in; without a server it shows community demo figures, clearly so).

Example data is pre-loaded (Amina — Mbeki Household, Green Valley) so every
screen is alive on first open. Change it via **Account**; reset by clearing
browser/site storage and reopening, or import a backup.

## 🗂 Project layout
```
app/            The installable web app (index.html assembled by scripts/build-app.py
                + v2.js/v2.css advanced layer, vendor QR/Leaflet, icons, PWA)
server/         Zero-dependency sync server + API tests (server.js, test-api.js)
desktop/        Electron desktop app (main.js/preload.js/package.json w/ builder config)
android/        Generated Capacitor Android project (scripts/prepare-android.py adds
                BIBALE8 icons, GPS permissions, version 2.0.0)
scripts/        build-app.py (assemble web app) · prepare-android.py · build-linux-portable.py
.github/workflows/release.yml   Builds APK + Windows/macOS/Linux/iOS artifacts on GitHub
dist/           Finished downloads (APK, Linux deb/portable, PWA zip) + SHA256SUMS.txt
```

## 🔨 Rebuilding everything yourself
```bash
npm install                       # Capacitor tooling
python3 scripts/build-app.py      # assemble app/index.html
npx cap sync android              # copy web app into Android project
python3 scripts/prepare-android.py
cd android && ./gradlew assembleDebug        # -> app/build/outputs/apk/debug/
cd ../desktop && npm install && npx electron-builder -mwl   # desktop installers
node server/test-api.js           # verify server
```

Notes & honesty: Android APK here is a **debug-signed** build (perfect for
household/field use; Play Store needs a release keystore). Desktop/iOS builds
from the workflow are **unsigned** — they install with the standard
“allow anyway” prompts; signing needs your developer certificates. Map tiles
and weather need internet occasionally; everything else works offline.
Prices for savings estimates live in the `SPECIES` table in the app —
adjust to your village market prices.

## Build status (GitHub Actions, repo Darkprincie/BIBALE8)
- ✅ Android APK, Windows Setup.exe + portable zip, macOS dmg (Intel + Apple Silicon) + zips, Linux AppImage + deb — built by `.github/workflows/release.yml` and downloaded into `dist/` (see `dist/windows`, `dist/macos`, `dist/linux-ci`).
- ✅ GitHub Pages live at https://darkprincie.github.io/BIBALE8/ — install on iPhone via Safari → Share → Add to Home Screen.
- ✅ iOS unsigned IPA built (`.github/workflows/ios.yml`: workspace build + `SWIFT_ENABLE_EXPLICIT_MODULES=NO` + Xcode 16 preference fixes the Capacitor 6/Xcode 26 module issue) — downloaded to `dist/ios/BIBALE8-unsigned.ipa`. The IPA is **unsigned**: install it by signing it with your free Apple ID via Xcode, AltStore or Sideloadly, or simply use the GitHub Pages PWA install above (no signing needed).
- Desktop builds are unsigned: Windows SmartScreen → "More info → Run anyway"; macOS right-click → Open on first launch.

## Public sync server
The sync server (`server/server.js`) is live-ready anywhere Node runs:
- **Permanent (recommended):** render.com → New → Blueprint → this repo. `render.yaml` + `Dockerfile` are included; set `ADMIN_EMAILS` to your email, Apply, and you get an `https://…onrender.com` URL (free tier sleeps when idle; attach a persistent disk at `/data` for keeps).
- **Instant from your own computer:** `node server/server.js` then `cloudflared tunnel --url http://127.0.0.1:8787` prints a public `https://….trycloudflare.com` URL while that computer stays on.
Paste whichever URL into the app under **Tools → Backup & sync → Server URL**, create your account, then Sync now on phone/desktop/browser.
- **GitHub-only sync (no server at all):** Tools → Backup & sync → GitHub storage. Create a *private* repo (e.g. `bibale8-data`), create a fine-grained token for that repo only (Contents: read/write), paste repo + token + your email into the app, then “Sync via GitHub”. Each household syncs to its own file (`households/<email>.json`) in that repo; union-merge prevents losses. Admin announcements: edit `announcements.json` in that repo on github.com and households pull it on sync/boot. The token is stored only on that device — never share it, and use a token limited to the data repo.

## Database, accounts & control center (server v3)
The sync server now runs on a **real SQLite database** (`server/bibale8.db`, or `$BIBALE8_DB`):
tables for `users`, `sessions`, `garden_docs`, `announcements`, `password_resets`, `audit_log`.

**Per-person accounts, owner-only access**
- Register with email + password (8+ characters). Passwords are scrypt-hashed; sessions are random tokens (only hashes stored, 30-day expiry).
- Each account's garden document is a separate row — an account can only ever sync **its own** garden. Sessions can be listed/revoked per device from Tools → Backup & sync.
- 5 wrong passwords lock the account for 15 minutes.
- **Password reset by email:** Tools → “Email me a reset link” → single-use link (1 hour) arrives by email → sign in with the new password; all old sessions are signed out. Works when SMTP env vars are set (`SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`; Gmail: smtp.gmail.com:587 with an App Password). Without SMTP the link is logged on the server console (local/dev only).

**Control center (admins only)** — set `ADMIN_EMAILS=you@example.com` on the server *before* you register; your account gets the admin role. Admin view in the app then goes live:
registered accounts, active/disabled, trees/fruiting/harvest totals, per-account controls
(**disable** → sessions revoked + login blocked, **enable**, **reset password** → issues a temporary password, **delete** with confirm), announcement publishing to all households, and a full audit log of logins/resets/admin actions.

**Deploy publicly:** the root `Dockerfile` + `render.yaml` are ready — render.com → New → Blueprint → this repo → set `ADMIN_EMAILS` (+ SMTP vars) → Apply. Mount/attach storage at `/data` for a persistent database (free tier DB resets on redeploy without it).
Server tests: `/usr/bin/node server/test-api.js` (40 checks).
