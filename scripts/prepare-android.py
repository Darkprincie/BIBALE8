#!/usr/bin/env python3
"""Prepare the generated Capacitor Android project for BIBALE8:
- BIBALE8 launcher icons at every density (from app/icons/icon-512.png)
- GPS permissions in AndroidManifest.xml (for tree pinning / weather)
- versionName 2.0.0
Run after `npx cap add android` (locally and in CI). Requires Pillow.
"""
import pathlib, re
try:
    from PIL import Image
except ImportError:
    raise SystemExit("Pillow required: pip install pillow")

root = pathlib.Path(__file__).resolve().parent.parent
res = root / "android/app/src/main/res"
src = Image.open(root / "app/icons/icon-512.png")
sizes = {"mipmap-mdpi": 48, "mipmap-hdpi": 72, "mipmap-xhdpi": 96, "mipmap-xxhdpi": 144, "mipmap-xxxhdpi": 192}
for folder, px in sizes.items():
    d = res / folder
    if not d.is_dir():
        continue
    icon = src.resize((px, px), Image.LANCZOS)
    icon.save(d / "ic_launcher.png")
    icon.save(d / "ic_launcher_round.png")
    icon.save(d / "ic_launcher_foreground.png")
    print("icons:", folder, px)

manifest = root / "android/app/src/main/AndroidManifest.xml"
xml = manifest.read_text()
perms = ["android.permission.ACCESS_FINE_LOCATION", "android.permission.ACCESS_COARSE_LOCATION"]
for p in perms:
    if p not in xml:
        xml = xml.replace('<uses-permission android:name="android.permission.INTERNET" />',
                          '<uses-permission android:name="android.permission.INTERNET" />\n    <uses-permission android:name="%s" />' % p)
manifest.write_text(xml)
print("manifest permissions ensured")

bg = root / "android/app/build.gradle"
gradle = bg.read_text()
gradle = re.sub(r"versionCode \d+", "versionCode 2", gradle)
gradle = re.sub(r'versionName "[^"]*"', 'versionName "2.0.0"', gradle)
bg.write_text(gradle)
print("version set: 2.0.0 (code 2)")
