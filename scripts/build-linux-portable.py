#!/usr/bin/env python3
"""Build BIBALE8 Linux deliverables from a locally-cached Electron binary.

Why manual? electron-builder needs to download Electron per-platform; on this
machine those downloads are blocked, but Electron zips are already cached in
~/.cache/electron. This script assembles:
  dist/BIBALE8-Linux-portable.zip   (unzip anywhere, run ./BIBALE8)
  dist/bibale8_2.0.0_amd64.deb      (Debian/Ubuntu/Kali installer)
On a normal machine / CI, use desktop/ with electron-builder instead
(AppImage + deb) — see .github/workflows/release.yml.

Usage: python3 scripts/build-linux-portable.py [path-to-electron-zip]
Defaults to the newest cached electron-v*-linux-x64.zip.
"""
import glob, os, pathlib, shutil, subprocess, sys, zipfile

root = pathlib.Path(__file__).resolve().parent.parent
stage = root / "dist-electron" / "BIBALE8-linux-x64"

if len(sys.argv) > 1:
    src = sys.argv[1]
else:
    import re as _re
    def _ver(z):
        m = _re.search(r"electron-v([0-9.]+)-", z)
        return tuple(int(x) for x in m.group(1).split(".")) if m else (0,)
    zips = sorted(glob.glob(str(pathlib.Path.home() / ".cache/electron/*/electron-v*-linux-x64.zip")), key=_ver)
    if not zips:
        sys.exit("No cached Electron zip found in ~/.cache/electron — install desktop deps via npm instead.")
    src = zips[-1]
print("Electron:", src)

if stage.exists():
    shutil.rmtree(stage)
stage.mkdir(parents=True)
zipfile.ZipFile(src).extractall(stage)
os.rename(stage / "electron", stage / "BIBALE8")
os.chmod(stage / "BIBALE8", 0o755)

res_app = stage / "resources" / "app"
res_app.mkdir(parents=True, exist_ok=True)
(res_app / "package.json").write_text('{"name":"bibale8","version":"2.0.0","main":"main.js"}')
shutil.copy(root / "desktop/main.js", res_app / "main.js")
shutil.copy(root / "desktop/preload.js", res_app / "preload.js")
for item in ["index.html", "v2.js", "v2.css", "manifest.webmanifest", "sw.js"]:
    shutil.copy(root / "app" / item, res_app / item)
shutil.copytree(root / "app/vendor", res_app / "vendor")
shutil.copytree(root / "app/icons", res_app / "icons")
print("staged portable app:", stage)

dist = root / "dist"
dist.mkdir(exist_ok=True)
zip_path = dist / "BIBALE8-Linux-portable.zip"
if zip_path.exists():
    zip_path.unlink()
print("zipping portable (this takes a moment)...")
with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED) as z:
    for p in sorted(stage.rglob("*")):
        if p.is_file() and not p.is_symlink():
            z.write(p, p.relative_to(stage.parent))
print("wrote", zip_path, zip_path.stat().st_size // (1024 * 1024), "MB")

# ---- .deb ----
pkgroot = root / "dist-electron" / "debroot"
if pkgroot.exists():
    shutil.rmtree(pkgroot)
(pkgroot / "usr/lib").mkdir(parents=True)
shutil.copytree(stage, pkgroot / "usr/lib/bibale8")
bin_dir = pkgroot / "usr/bin"; bin_dir.mkdir(parents=True)
wrapper = bin_dir / "bibale8"
wrapper.write_text('#!/bin/sh\nexec /usr/lib/bibale8/BIBALE8 "$@"\n')
os.chmod(wrapper, 0o755)
apps = pkgroot / "usr/share/applications"; apps.mkdir(parents=True)
(apps / "bibale8.desktop").write_text(
    "[Desktop Entry]\nName=BIBALE8\nComment=Plant Once, Harvest Forever — fruit garden app\n"
    "Exec=/usr/bin/bibale8\nIcon=bibale8\nTerminal=false\nType=Application\nCategories=Utility;Office;\n"
    "Keywords=garden;fruit;trees;harvest;bibale8;\n")
pix = pkgroot / "usr/share/pixmaps"; pix.mkdir(parents=True)
shutil.copy(root / "app/icons/icon-512.png", pix / "bibale8.png")
icons_dir = pkgroot / "usr/share/icons/hicolor/512x512/apps"; icons_dir.mkdir(parents=True)
shutil.copy(root / "app/icons/icon-512.png", icons_dir / "bibale8.png")
control = pkgroot / "DEBIAN/control"
control.parent.mkdir(parents=True)
control.write_text(
    "Package: bibale8\nVersion: 2.0.0\nSection: utils\nPriority: optional\nArchitecture: amd64\n"
    "Maintainer: BIBALE8\nDescription: BIBALE8 — Plant Once, Harvest Forever\n"
    " Sustainable fruit-gardening app: register trees with QR codes and photos,\n"
    " weather-driven care reminders, harvest tracking, savings and community impact.\n")
deb = dist / "bibale8_2.0.0_amd64.deb"
if deb.exists():
    deb.unlink()
subprocess.run(["dpkg-deb", "--build", "--root-owner-group", str(pkgroot), str(deb)], check=True)
print("wrote", deb, deb.stat().st_size // (1024 * 1024), "MB")
