#!/usr/bin/env python3
"""Assemble app/index.html (the installable BIBALE8 v2 app) from the proven
v1 standalone core (bibale8-standalone.html) + v2 layers:
- vendor QR/Leaflet libs, v2.js, v2.css
- PWA manifest, icons, meta tags
- patches: 'tools' view registered in v1 router (null-guarded, since the
  tools <main> element is built by v2.js at boot)
Run from repo root: python3 scripts/build-app.py
"""
import pathlib

root = pathlib.Path(__file__).resolve().parent.parent
frag = (root / "bibale8-standalone.html").read_text()
body = frag[frag.index("<body>") + len("<body>"):frag.rindex("</body>")]

# --- router patches so #tools deep-links work from the first paint ---
old_views = 'var VIEWS=["home","garden","care","learn","community","impact","admin"];'
new_views = 'var VIEWS=["home","garden","care","learn","community","impact","admin","tools"];'
assert old_views in body, "VIEWS line not found — v1 core changed?"
body = body.replace(old_views, new_views)

old_toggle = 'VIEWS.forEach(function(v){$("view-"+v).classList.toggle("on",v===id)});'
new_toggle = 'VIEWS.forEach(function(v){var el=$("view-"+v); if(el) el.classList.toggle("on",v===id)});'
assert old_toggle in body, "show() toggle line not found — v1 core changed?"
body = body.replace(old_toggle, new_toggle)

# Preserve password-reset tokens (#reset=...) before v1 routing rewrites the hash.
old_show = 'show(location.hash.replace("#","")||"home")'
new_show = '(function(){try{if(location.hash.indexOf("#reset=")===0)sessionStorage.setItem("bibale8_reset",location.hash.slice(7))}catch(e){}})(),show(location.hash.replace("#","")||"home")'
assert old_show in body, "hash-routing call not found — v1 core changed?"
body = body.replace(old_show, new_show)

head_extra = """<link rel="manifest" href="manifest.webmanifest">
<link rel="icon" href="icons/favicon-64.png">
<link rel="apple-touch-icon" href="icons/apple-touch-icon.png">
<meta name="theme-color" content="#174D35">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="default">
<meta name="apple-mobile-web-app-title" content="BIBALE8">
<link rel="stylesheet" href="vendor/leaflet.css">
<link rel="stylesheet" href="v2.css">
<style>[hidden]{display:none!important}</style>
"""
scripts = """
<script src="vendor/qrcode.min.js"></script>
<script src="vendor/leaflet.js"></script>
<script src="v2.js"></script>
"""
full = f"""<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#174D35">
<meta name="description" content="BIBALE8 — Plant Once, Harvest Forever. Register fruit trees, weather-driven care, harvest tracking and community impact.">
<title>BIBALE8 — Plant Once, Harvest Forever</title>
{head_extra}</head><body>{body}{scripts}</body></html>
"""
out = root / "app" / "index.html"
out.write_text(full)
print("wrote", out, len(full), "bytes")
