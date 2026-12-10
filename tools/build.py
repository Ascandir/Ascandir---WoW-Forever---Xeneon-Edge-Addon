"""Baut alles, was ausgeliefert wird:
  build/widgets/<name>/   fertige Widget-Ordner (gemeinsame Teile hineinkopiert)
  dist/*.icuewidget       die fünf Widgets für iCUE
  dist/Ascandir_XeneonEdge-Addon.zip
  build/app/              Begleit-App (EXE) samt Widget-Vorschau
  dist/AscandirXeneonEdge-Setup.exe (Installer, wenn makensis vorhanden)"""
import json, os, re, shutil, subprocess, zipfile, glob
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
W = os.path.join(ROOT, "widgets")
BUILD = os.path.join(ROOT, "build")
DIST = os.path.join(ROOT, "dist")
VERSION = re.search(r"## Version: (\S+)", open(os.path.join(ROOT, "addon/Ascandir_XeneonEdge/Ascandir_XeneonEdge.toc"), encoding="utf-8").read()).group(1)

HEAD = """<!DOCTYPE html>
<html lang="de">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>tr('{title}')</title>
  <link rel="icon" href="resources/icon.svg" type="image/svg+xml" />
  <link rel="stylesheet" href="shared/xew.css" />
{css}
  <meta name="x-icue-widget-preview" content="resources/preview.png" />
  <meta name="x-icue-property" content="uiScale" data-label="tr('Text size')" data-type="slider" data-default="100" data-min="70" data-max="140" data-step="5" data-unit-label="'%'" />
{props}
  <script id="x-icue-groups" type="application/json">
[
  {{ "title": "tr('{title}')", "properties": [{names}] }}
]
  </script>
</head>
<body>
  <div id="app"></div>
  <div id="statusBar"></div>
  <script src="shared/xew.js"></script>
{scripts}
  <script>
    icueEvents = {{ onICUEInitialized: function () {{ XewApp.applySettings(); }}, onDataUpdated: function () {{ XewApp.applySettings(); }} }};
    if (typeof iCUE_initialized !== "undefined" && iCUE_initialized) {{ XewApp.applySettings(); }}
  </script>
</body>
</html>
"""

def preview(path, label):
    im = Image.new("RGBA", (128, 56), (11, 9, 6, 255)); d = ImageDraw.Draw(im)
    d.rectangle([1, 1, 126, 54], outline=(138, 109, 47, 255), width=2)
    d.polygon([(16, 12), (25, 34), (16, 29), (7, 34)], fill=(255, 209, 0, 255))
    try: f = ImageFont.truetype("DejaVuSans-Bold.ttf", 13)
    except Exception: f = ImageFont.load_default()
    d.text((34, 10), "WoW", fill=(255, 209, 0, 255), font=f)
    d.text((34, 28), label, fill=(240, 240, 240, 255), font=f)
    im.save(path)

def build_widget(name):
    src = os.path.join(W, name)
    meta = json.load(open(os.path.join(src, "widget.json"), encoding="utf-8"))
    out = os.path.join(BUILD, "widgets", name)
    shutil.rmtree(out, ignore_errors=True)
    os.makedirs(os.path.join(out, "resources"))
    os.makedirs(os.path.join(out, "shared"))
    for f in ["xew.js", "xew.css"]:
        shutil.copy(os.path.join(W, "shared", f), os.path.join(out, "shared", f))
    if meta.get("model"):
        shutil.copy(os.path.join(W, "shared", "model.js"), os.path.join(out, "shared", "model.js"))
        shutil.copytree(os.path.join(W, "shared", "vendor"), os.path.join(out, "shared", "vendor"))
    for f in os.listdir(src):
        if f not in ("widget.json", "icon.svg"): shutil.copy(os.path.join(src, f), os.path.join(out, f))
    shutil.copy(os.path.join(src, "icon.svg"), os.path.join(out, "resources", "icon.svg"))
    preview(os.path.join(out, "resources", "preview.png"), meta["name"].replace(" (WoW)", ""))
    props = "\n".join('  <meta name="x-icue-property" content="%s" data-label="tr(\'%s\')" data-type="%s" data-default="%s" />' % (p[0], p[1], p[2], p[3]) for p in meta["props"])
    names = ", ".join('"%s"' % n for n in ["uiScale"] + [p[0] for p in meta["props"]])
    html = HEAD.format(title=meta["title"], css="\n".join('  <link rel="stylesheet" href="%s" />' % c for c in meta["css"]),
                       props=props, names=names, scripts="\n".join('  <script src="%s"></script>' % s for s in meta["scripts"]))
    open(os.path.join(out, "index.html"), "w", encoding="utf-8").write(html)
    manifest = {
        "author": "Ascandir", "id": meta["id"], "name": meta["name"], "description": meta["description"] + " Benötigt die Begleit-App.",
        "version": VERSION, "preview_icon": "resources/icon.svg", "min_app_version": "5.45", "min_framework_version": "1.4.0",
        "os": [{"platform": "windows"}], "supported_devices": [{"type": "dashboard_lcd", "features": ["sensor-screen"]}],
        "interactive": True, "permissions": [{"type": "url", "domain": "localhost", "port": 47800}]
    }
    json.dump(manifest, open(os.path.join(out, "manifest.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=2)
    tr = {"widget_name": meta["name"], "Text size": "Textgröße"}
    tr.update(meta["translations"])
    json.dump(tr, open(os.path.join(out, "translation.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=2)
    r = subprocess.run(["icuewidget", "validate", out], capture_output=True, text=True)
    if "Widget is valid" not in r.stdout: print(r.stdout); raise SystemExit("Widget ungültig: " + name)
    warn = re.findall(r"! (.*)", r.stdout)
    if warn: print("  Hinweise", name, warn)
    for f in glob.glob(os.path.join(BUILD, "widgets", "*.icuewidget")) + glob.glob(os.path.join(ROOT, "*.icuewidget")): os.remove(f)
    subprocess.run(["icuewidget", "package", out], cwd=os.path.join(BUILD, "widgets"), capture_output=True, check=True)
    pk = glob.glob(os.path.join(BUILD, "widgets", "*.icuewidget")) + glob.glob(os.path.join(ROOT, "*.icuewidget"))
    target = os.path.join(DIST, "widgets", "%s.icuewidget" % meta["name"])
    os.makedirs(os.path.dirname(target), exist_ok=True)
    shutil.move(pk[0], target)
    return target

def scope_css(css, scope):
    """Setzt vor jede Regel der Ansicht ihren Body-Klassen-Selektor, damit sich Ansichten nicht stören."""
    out = []
    for m in re.finditer(r"([^{}]+)\{([^{}]*)\}", re.sub(r"/\*.*?\*/", "", css, flags=re.S)):
        sels = []
        for sel in m.group(1).split(","):
            sel = sel.strip()
            if not sel: continue
            if sel == ":root": sels.append(scope)
            elif sel.startswith("body."): sels.append(scope + sel[4:])
            else: sels.append(scope + " " + sel)
        out.append(", ".join(sels) + " {" + m.group(2) + "}")
    return "\n".join(out) + "\n"

COMBINED_HEAD_PROPS = """  <meta name="x-icue-property" content="anzeige" data-label="'Anzeige'" data-type="combobox" data-default="'Charakter'" data-values="['Charakter', 'Taschen', 'Karte', 'Damage-Meter', 'Quests']" />
  <meta name="x-icue-property" content="charModus" data-label="'Charakter'" data-type="combobox" data-default="'Mit Charakterbild'" data-values="['Mit Charakterbild', 'Ohne Charakterbild', 'Nur Werte']" />
  <meta name="x-icue-property" content="autoRotate" data-label="tr('Rotate character')" data-type="switch" data-default="true" />
  <meta name="x-icue-property" content="navLeiste" data-label="'Ansicht-Buttons unten'" data-type="switch" data-default="true" />
  <meta name="x-icue-property" content="kartenStil" data-label="'Karte'" data-type="combobox" data-default="'OpenMap-Karte'" data-values="['OpenMap-Karte', 'Nahtlos (WoW-Karten)', 'Einzelne Zone']" />"""

def build_combined():
    src = os.path.join(W, "wow")
    meta = json.load(open(os.path.join(src, "widget.json"), encoding="utf-8"))
    out = os.path.join(BUILD, "widgets", "wow")
    shutil.rmtree(out, ignore_errors=True)
    for d in ["resources", "shared", "views"]: os.makedirs(os.path.join(out, d))
    for f in ["xew.js", "xew.css", "main.js"]:
        shutil.copy(os.path.join(W, "shared", f), os.path.join(out, "shared", f))
    css, scripts = [], []
    for name in meta["combined"]:
        vmeta = json.load(open(os.path.join(W, name, "widget.json"), encoding="utf-8"))
        key = meta["views"][name]
        for c in vmeta["css"]:
            open(os.path.join(out, "views", name + ".css"), "a", encoding="utf-8").write(
                scope_css(open(os.path.join(W, name, c), encoding="utf-8").read(), "body.v-" + key))
        css.append("views/%s.css" % name)
        for js in vmeta["scripts"]:
            if js.startswith("shared/"): continue
            code = open(os.path.join(W, name, js), encoding="utf-8").read()
            if js == "app.js":
                code = code.replace("(function () {", "window.XEWViews = window.XEWViews || {};\nXEWViews[%r] = (function () {" % key, 1)
                i = code.rstrip().rfind("})();")
                code = code[:i] + "});\n"
                target = "views/%s.js" % name
            else:
                target = "views/%s-%s" % (name, js)
            open(os.path.join(out, target), "w", encoding="utf-8").write(code)
            scripts.append(target)
    scripts.append("shared/main.js")
    shutil.copy(os.path.join(src, "icon.svg"), os.path.join(out, "resources", "icon.svg"))
    preview(os.path.join(out, "resources", "preview.png"), "Forever")
    html = HEAD.format(title=meta["title"], css="\n".join('  <link rel="stylesheet" href="%s" />' % c for c in css),
                       props=COMBINED_HEAD_PROPS, names='"anzeige", "navLeiste", "charModus", "kartenStil", "uiScale", "autoRotate"',
                       scripts="\n".join('  <script src="%s"></script>' % x for x in scripts))
    html = html.replace('"properties": ["uiScale", "anzeige", "navLeiste", "charModus", "kartenStil", "uiScale", "autoRotate"]', '"properties": ["anzeige", "navLeiste", "charModus", "kartenStil", "uiScale", "autoRotate"]')
    html = html.replace('[{ "title"', '[{ "title"')
    open(os.path.join(out, "index.html"), "w", encoding="utf-8").write(html)
    manifest = {
        "author": "Ascandir", "id": meta["id"], "name": meta["name"], "description": meta["description"] + " Benötigt die Begleit-App.",
        "version": VERSION, "preview_icon": "resources/icon.svg", "min_app_version": "5.45", "min_framework_version": "1.4.0",
        "os": [{"platform": "windows"}], "supported_devices": [{"type": "dashboard_lcd", "features": ["sensor-screen"]}],
        "interactive": True, "permissions": [{"type": "url", "domain": "localhost", "port": 47800}]
    }
    json.dump(manifest, open(os.path.join(out, "manifest.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=2)
    tr = {"widget_name": meta["name"]}; tr.update(meta["translations"])
    json.dump(tr, open(os.path.join(out, "translation.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=2)
    r = subprocess.run(["icuewidget", "validate", out], capture_output=True, text=True)
    if "Widget is valid" not in r.stdout: print(r.stdout); raise SystemExit("Widget ungültig")
    warn = re.findall(r"! (.*)", r.stdout)
    if warn: print("  Hinweise", warn)
    for f in glob.glob(os.path.join(BUILD, "widgets", "*.icuewidget")) + glob.glob(os.path.join(ROOT, "*.icuewidget")): os.remove(f)
    subprocess.run(["icuewidget", "package", out], cwd=os.path.join(BUILD, "widgets"), capture_output=True, check=True)
    pk = glob.glob(os.path.join(BUILD, "widgets", "*.icuewidget")) + glob.glob(os.path.join(ROOT, "*.icuewidget"))
    target = os.path.join(DIST, "WoW Forever.icuewidget")
    if os.path.exists(target): os.remove(target)
    shutil.move(pk[0], target)
    return target

def main():
    os.makedirs(DIST, exist_ok=True)
    shutil.rmtree(os.path.join(DIST, "widgets"), ignore_errors=True)
    shutil.rmtree(os.path.join(BUILD, "widgets"), ignore_errors=True)
    os.makedirs(os.path.join(BUILD, "widgets"))
    print("Widget:", os.path.basename(build_combined()))

    # Addon
    with zipfile.ZipFile(os.path.join(DIST, "Ascandir_XeneonEdge-Addon.zip"), "w", zipfile.ZIP_DEFLATED) as z:
        base = os.path.join(ROOT, "addon", "Ascandir_XeneonEdge")
        for f in sorted(os.listdir(base)): z.write(os.path.join(base, f), "Ascandir_XeneonEdge/" + f)

    # Begleit-App
    app = os.path.join(BUILD, "app"); shutil.rmtree(app, ignore_errors=True); os.makedirs(app)
    src = sorted(glob.glob(os.path.join(ROOT, "companion", "src", "*.cs")))
    subprocess.run(["mcs", "-sdk:4.5", "-target:winexe", "-optimize+", "-nowarn:618", "-out:" + os.path.join(app, "AscandirXeneonEdge.exe"),
                    "-win32icon:" + os.path.join(ROOT, "companion", "app.ico"), "-r:System.Drawing.dll", "-r:System.Windows.Forms.dll",
                    "-r:System.Web.Extensions.dll", "-r:System.Xml.dll"] + src, check=True)
    shutil.copy(os.path.join(ROOT, "companion", "AscandirXeneonEdge.exe.config"), app)
    shutil.copytree(os.path.join(BUILD, "widgets"), os.path.join(app, "widget"), ignore=shutil.ignore_patterns("*.icuewidget"))
    print("App:", os.path.getsize(os.path.join(app, "AscandirXeneonEdge.exe")) // 1024, "KB")

    # Installer
    if shutil.which("makensis") and os.path.exists(os.path.join(ROOT, "installer", "setup.nsi")):
        r = subprocess.run(["makensis", "-V2", "-DVERSION=" + VERSION, os.path.join(ROOT, "installer", "setup.nsi")], capture_output=True, text=True)
        if r.returncode != 0: print(r.stdout[-3000:], r.stderr[-2000:]); raise SystemExit("Installer fehlgeschlagen")
        print("Installer:", os.path.getsize(os.path.join(DIST, "AscandirXeneonEdge-Setup.exe")) // 1024, "KB")

if __name__ == "__main__":
    main()
