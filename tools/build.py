"""Baut die Download-Pakete in dist/: Addon-ZIP und das iCUE-Widget."""
import os, re, shutil, subprocess, zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIST = os.path.join(ROOT, "dist")
os.makedirs(DIST, exist_ok=True)
toc = open(os.path.join(ROOT, "addon/Ascandir_XeneonEdge/Ascandir_XeneonEdge.toc"), encoding="utf-8").read()
VERSION = re.search(r"## Version: (\S+)", toc).group(1)

def crlf(data, name):
    if name.endswith((".bat", ".ps1", ".cs")):
        data = data.replace(b"\r\n", b"\n").replace(b"\n", b"\r\n")
    return data

def add_tree(z, src, arc):
    for base, _, files in os.walk(src):
        for f in sorted(files):
            p = os.path.join(base, f)
            rel = os.path.join(arc, os.path.relpath(p, src)).replace("\\", "/")
            z.writestr(rel, crlf(open(p, "rb").read(), f))

# 1) Addon
with zipfile.ZipFile(os.path.join(DIST, "Ascandir_XeneonEdge-Addon.zip"), "w", zipfile.ZIP_DEFLATED) as z:
    add_tree(z, os.path.join(ROOT, "addon/Ascandir_XeneonEdge"), "Ascandir_XeneonEdge")

# 3) iCUE-Widget
subprocess.run(["icuewidget", "package", "widget"], cwd=ROOT, check=True)
pkgs = [f for f in os.listdir(ROOT) if f.endswith(".icuewidget")] + \
       [os.path.join("widget", f) for f in os.listdir(os.path.join(ROOT, "widget")) if f.endswith(".icuewidget")]
for p in pkgs:
    shutil.move(os.path.join(ROOT, p), os.path.join(DIST, "AscandirWoWForever.icuewidget"))
print("Version", VERSION, "->", sorted(os.listdir(DIST)))
