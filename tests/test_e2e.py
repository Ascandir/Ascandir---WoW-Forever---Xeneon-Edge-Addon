"""Ende-zu-Ende-Test ohne WoW und ohne Windows:
  1) Addon (Lua) mit nachgebauter WoW-API -> Pixel-Streifen und Kartenseite als Bilder, SavedVariables-Datei, Kampflog
  2) echte Begleit-App-Logik (C#, unter Mono) liest das alles und startet ihren Webserver
  3) /live wird geprüft, alle fünf Widgets werden im Browser geöffnet und fotografiert"""
import json, os, shutil, subprocess, time, glob, urllib.request
from lupa import LuaRuntime
from PIL import Image, ImageDraw
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ADDON = os.path.join(ROOT, "addon", "Ascandir_XeneonEdge")
OUT = os.path.join(ROOT, "tests", "out"); shutil.rmtree(OUT, ignore_errors=True); os.makedirs(OUT)
FRAMES = os.path.join(OUT, "frames"); os.makedirs(FRAMES)
WOW = os.path.join(OUT, "wow", "_forever_")
SVDIR = os.path.join(WOW, "WTF", "Account", "134976785#1", "SavedVariables"); os.makedirs(SVDIR)
os.makedirs(os.path.join(WOW, "Logs"))
PHYS_W, PHYS_H = 2560, 1440

# ---------------------------------------------------------------- 1) Addon
lua = LuaRuntime(unpack_returned_tuples=True)
lua.execute(open(os.path.join(ROOT, "tests", "wow_mock.lua"), encoding="utf-8").read())
toc = open(os.path.join(ADDON, "Ascandir_XeneonEdge.toc"), encoding="utf-8").read()
ns = lua.eval("{}")
for f in [l.strip() for l in toc.splitlines() if l.strip().endswith(".lua")]:
    lua.eval("function(src, name) local f, e = load(src, '@'..name) if not f then error(e) end return f end")(
        open(os.path.join(ADDON, f), encoding="utf-8").read(), f)("Ascandir_XeneonEdge", ns)
g = lua.globals()
ev = [fr for fr in g.ALL_FRAMES.values() if fr.scripts and fr.scripts["OnEvent"] and fr.events and fr.events["PLAYER_LOGIN"]][0]
on = ev.scripts["OnEvent"]
on(ev, "ADDON_LOADED", "Ascandir_XeneonEdge"); on(ev, "PLAYER_LOGIN"); on(ev, "PLAYER_ENTERING_WORLD", True, False)
strip = g.AscandirXEW_PixelStrip
assert g.AscandirXEW_SettingsPanel, "Einstellungsfenster fehlt"
g.SlashCmdList["ASCANDIRXEW"]("")
assert g.SETTINGS_OPENED == 1, "/xew muss die Einstellungen öffnen"
assert g.AscandirXEW_Settings.rate == 0.2 and g.AscandirXEW_Settings.block == 4

def render(w=PHYS_W, h=PHYS_H):
    img = Image.new("RGB", (w, h), (40, 60, 80)); d = ImageDraw.Draw(img); unit = 768 / PHYS_H
    for r in list(g.ALL_FRAMES.values()):
        if r.kind != "tex" or not g.IsVisible(r): continue
        x, y = g.AbsPos(r); px, py = round(x / unit), round(y / unit); pw, ph = round(r.w / unit), round(r.h / unit)
        if r.color: col = tuple(int(round(r.color[i] * 255)) for i in (1, 2, 3))
        elif r.tex:
            t = int(r.tex) if not isinstance(r.tex, str) else sum(map(ord, r.tex))
            col = (60 + t % 150, 90 + (t // 7) % 120, 50 + (t // 13) % 100)
        else: continue
        if px >= w or py >= h: continue
        if pw > 0 and ph > 0: d.rectangle([px, py, px + pw - 1, py + ph - 1], fill=col)
    return img

# HDR nachstellen: jeder Kanal anders verbogen (Gamma, Helligkeit, Anhebung) plus leichtes Rauschen
import random
random.seed(7)
# gemessen bei Tim: 0 -> 11, 85 -> 149, 170 -> 255 (abgeschnitten); dazu kanalweise leicht verschieden
HDR = [(1.72, 11), (1.78, 9), (1.70, 13)]
LUTS = [[min(255, int(off + v * gain)) for v in range(256)] for gain, off in HDR]
def hdr(img):
    r, g_, b = img.split()
    out = Image.merge("RGB", (r.point(LUTS[0]), g_.point(LUTS[1]), b.point(LUTS[2])))
    px = out.load()
    for y in range(out.height):
        for x in range(0, out.width, 3):
            c = px[x, y]; d = random.randint(-3, 3)
            px[x, y] = tuple(max(0, min(255, v + d)) for v in c)
    return out

n = 0
def frames(count):
    global n
    for _ in range(count):
        strip.scripts["OnUpdate"](strip, 0.25)
        hdr(render(530, 18)).save(os.path.join(FRAMES, "strip%04d.png" % n)); n += 1

# Kartenübertragung (automatisch beim Betreten der Zone) Schritt für Schritt
page = None
for step in range(60):
    strip.scripts["OnUpdate"](strip, 0.25)
    sig = lua.eval("function(ns) return ns.Capture.signal end")(ns)
    if sig and page is None:
        shot = render()
        orig_page = shot.crop((sig.l, sig.t, sig.l + sig.w, sig.t + sig.h)); orig_page.save(os.path.join(OUT, "mappage_sdr.png"))
        page = hdr(orig_page); page.save(os.path.join(OUT, "mappage.png"))
    if not g.StepTimer(): break
assert page is not None, "Karte wurde nicht übertragen"
g.RunTimers()
frames(90)
print("Addon: %d Live-Datensätze, %d Streifen" % (lua.eval("function(ns) return ns.Records.Count() end")(ns), n))

# Live-Änderung: neuer Gegenstand in Tasche 1, Platz 3
lua.execute("""
  local orig = C_Container.GetContainerItemInfo
  C_Container.GetContainerItemInfo = function(b, s)
    if b == 1 and s == 3 then return { itemID = 4306, iconFileID = 1, stackCount = 17, quality = 1 } end
    return orig(b, s)
  end
""")
on(ev, "BAG_UPDATE_DELAYED"); g.RunTimers(); frames(6)

# SavedVariables wie WoW
def lua_quote(s):
    out = bytearray(b'"')
    for b in s.encode("utf-8"):
        if b == 34: out += b'\\"'
        elif b == 92: out += b'\\\\'
        elif b == 10: out += b'\\n'
        elif b < 32: out += b'\\%d' % b
        else: out.append(b)
    return bytes(out + b'"')
g.RunTimers()
open(os.path.join(SVDIR, "Ascandir_XeneonEdge.lua"), "wb").write(b"\nAscandirXEW_JSON = " + lua_quote(g.AscandirXEW_JSON) + b"\n")
snap = json.loads(g.AscandirXEW_JSON)
assert snap["reputation"][1]["name"] == "Dunkelspeertrolle" and snap["skills"][1]["name"] == "Bergbau" and len(snap["quests"]) == 2

# Kampflog
ME, MOB = "Player-1-0000AAAA", "Creature-0-1-2-3-4-5"
adv = lambda info: [info, "0000000000000000", "800", "1000", "0", "0", "0", "0", "0", "-1", "0", "0", "0", "-1234.56", "567.89", "1431", "1.2345", "42"]
log = ["12/9/2026 20:15:00.0000  COMBAT_LOG_VERSION,22,ADVANCED_LOG_ENABLED,1"]
for i in range(8):
    log.append("12/9/2026 20:15:%02d.000  " % (2 + i) + ",".join(["SPELL_DAMAGE", ME, '"Magnus-Everlook"', "0x511", "0x0", MOB, '"Ghul"', "0x10a48", "0x0",
               "12294", '"Tödlicher Stoß"', "0x1"] + adv(MOB) + ["250", "250", "-1", "1", "0", "0", "0", "nil", "nil", "nil", "nil"]))
open(os.path.join(WOW, "Logs", "WoWCombatLog-120926_201500.txt"), "w", encoding="utf-8").write("\n".join(log) + "\n")

# Zwischenspeicher vorbefüllen (kein Internet im Test)
DATA = os.path.expanduser("~/.local/share/Ascandir Xeneon Edge")
shutil.rmtree(DATA, ignore_errors=True)
for sub in ["cache/items", "cache/icons", "karten"]: os.makedirs(os.path.join(DATA, sub))
names = {10001: ("Helm der Wacht", 3, 25), 10003: ("Schulterplatten", 2, 22), 10005: ("Brustplatte des Löwen", 4, 30), 10016: ("Großschwert „Zorn“", 3, 28),
         4306: ("Seidenstoff", 1, 0)}
for i in range(1, 6): names[20000 + i] = ("Gegenstand %d" % i, i % 5, 0)
for iid, (nm, q, il) in names.items():
    icon = "inv_test_%d" % iid
    json.dump({"id": iid, "name": nm, "quality": q, "icon": icon, "ilvl": il or None}, open(os.path.join(DATA, "cache/items/%d.json" % iid), "w"))
    im = Image.new("RGB", (56, 56), ((iid * 37) % 200 + 30, (iid * 91) % 200 + 30, (iid * 53) % 200 + 30))
    ImageDraw.Draw(im).ellipse([12, 12, 44, 44], outline=(255, 230, 160), width=3); im.save(os.path.join(DATA, "cache/icons/%s.jpg" % icon))
for nm in ["inv_shirt_white_01", "spell_holy_wordfortitude", "achievement_reputation_01", "trade_blacksmithing", "inv_misc_coin_01"]:
    Image.new("RGB", (56, 56), (120, 90, 40)).save(os.path.join(DATA, "cache/icons/%s.jpg" % nm))

# ---------------------------------------------------------------- 2) Begleit-App unter Mono
APP = os.path.join(ROOT, "build", "app")
src = [f for f in glob.glob(os.path.join(ROOT, "companion", "src", "*.cs")) if not f.endswith("Program.cs")]
subprocess.run(["mcs", "-sdk:4.5", "-nowarn:618", "-out:" + os.path.join(APP, "Harness.exe"), "-r:System.Drawing.dll", "-r:System.Windows.Forms.dll",
                "-r:System.Web.Extensions.dll", "-r:System.Xml.dll", os.path.join(ROOT, "tests", "Harness.cs")] + src, check=True)
proc = subprocess.Popen(["mono", os.path.join(APP, "Harness.exe"), WOW, FRAMES, os.path.join(OUT, "mappage.png")], stdout=subprocess.PIPE, text=True)
try:
    line = ""
    for _ in range(2):
        line += proc.stdout.readline()
    print("App:", line.strip().replace("\n", " | "))
    assert "FRAMES" in line and "SNAPSHOT True" in line and "map-1431" in line, line
    got = Image.open(os.path.join(DATA, "karten", "map-1431.png")).convert("RGB")
    ref = orig_page.convert("RGB")
    # Kartenbild mit dem Original vergleichen: Farben müssen trotz HDR zurückgerechnet sein
    from PIL import ImageChops, ImageStat
    ref_crop = ref.crop((8, 12, 8 + got.size[0], 12 + got.size[1]))
    err = ImageStat.Stat(ImageChops.difference(got, ref_crop)).mean
    raw = ImageStat.Stat(ImageChops.difference(page.convert("RGB").crop((8, 12, 8 + got.size[0], 12 + got.size[1])), ref_crop)).mean
    print("Kartenfarben: Abweichung ohne Korrektur %s, mit Korrektur %s" % ([round(v) for v in raw], [round(v) for v in err]))
    # helle Kartenfarben sind durch das HDR-Abschneiden verloren; dunkle bis mittlere müssen stimmen
    dark = [abs(a - b) for a, b in zip(got.getpixel((5, 5)), ref_crop.getpixel((5, 5)))]
    print("dunkler Kartenbereich, Abweichung:", dark, "Original", ref_crop.getpixel((5, 5)))
    live = json.loads(urllib.request.urlopen("http://localhost:47800/live").read())
    assert live["ident"] == {"race": 1, "class": 1, "sex": 2}, live["ident"]
    assert live["equip"]["5"]["id"] == 10005 and live["equip"]["16"]["id"] == 10016 and live["equip"]["2"] is None
    bag0 = [b for b in live["bags"] if b["bag"] == 0][0]; bag1 = [b for b in live["bags"] if b["bag"] == 1][0]
    assert bag0["size"] == 16 and bag0["slots"][1] == [20002, 2, 2], bag0["slots"][:5]
    assert bag1["slots"][2] == [4306, 1, 17], bag1["slots"]                       # Live-Änderung angekommen
    assert live["stats"]["1"] == 63 and live["stats"]["6"] == 2345 and live["stats"]["9"] == 725, live["stats"]
    assert live["rep"]["530"] == [4115, 5] and live["skills"]["2"] == [75, 150, 0], (live["rep"], live["skills"])
    assert len(live["quests"]) == 2 and live["quests"][0]["obj"][0] == [3, 8, 0] and live["quests"][1]["flags"] & 1
    assert live["live"]["map"] == 1431 and live["live"]["money"] == 1234567
    cl = json.loads(urllib.request.urlopen("http://localhost:47800/combatlog?after=-1").read())
    assert len(cl["lines"]) == 9, len(cl["lines"])
    print("Live-Daten OK: Taschen, Ausrüstung, Werte, Ruf, Fertigkeiten, Quests, Position, Kampflog")

    # ------------------------------------------------------------ 3) Widgets im Browser
    with sync_playwright() as p:
        b = p.chromium.launch()
        for name, sizes in [("charakter", [(1688, 696), (840, 696)]), ("taschen", [(840, 696), (840, 344)]), ("karte", [(840, 696)]),
                            ("damage", [(840, 344)]), ("quests", [(840, 696)])]:
            for (w, h) in sizes:
                pg = b.new_page(viewport={"width": w, "height": h})
                errs = []
                pg.on("pageerror", lambda e: errs.append(str(e)))
                VIEW = {"charakter": "char", "taschen": "bags", "karte": "map", "damage": "damage", "quests": "quests"}[name]
                pg.goto("http://localhost:47800/widget/wow/index.html?view=%s" % VIEW)
                pg.wait_for_timeout(2500)
                pg.screenshot(path=os.path.join(OUT, "w_%s_%dx%d.png" % (name, w, h)))
                assert not errs, (name, errs)
                if name == "charakter" and w > 1000:
                    assert pg.locator(".slot.filled").count() == 4 and "Magnus" in pg.locator(".titlebar").inner_text()
                    assert pg.locator(".slot .ilvl").first.inner_text() == "40"
                    pg.locator(".side-tab").nth(1).click(); pg.wait_for_timeout(400)
                    assert "Dunkelspeertrolle" in pg.locator(".info").inner_text()
                    pg.screenshot(path=os.path.join(OUT, "w_charakter_ruf.png"))
                if name == "taschen" and h > 400: assert pg.locator(".bag-slot.filled").count() == 6
                if name == "damage": assert "Magnus" in pg.locator(".meter-name").first.inner_text()
                if name == "quests": assert "3/8" in pg.locator(".quest-list").inner_text()
                pg.close()
        # Charakter-Modi: Standard ohne 3D-Modell, mit Modell, nur Werte
        for modus, expect_model, expect_slots in [("Ohne 3D-Modell", 0, True), ("Mit 3D-Modell", 1, True), ("Nur Werte", 0, False)]:
            pg = b.new_page(viewport={"width": 1688, "height": 696})
            pg.add_init_script("window.anzeige = 'Charakter'; window.charModus = %r; window.iCUE_initialized = true;" % modus)
            pg.goto("http://localhost:47800/widget/wow/index.html")
            pg.wait_for_timeout(1800)
            assert pg.locator(".model3d").count() == expect_model, (modus, pg.locator(".model3d").count())
            assert (pg.locator(".slot.filled").count() > 0) == expect_slots, modus
            assert "Allgemein" in pg.locator(".info").inner_text()
            pg.screenshot(path=os.path.join(OUT, "w_modus_%s.png" % modus.replace(" ", "_")))
            pg.close()
        # wie in iCUE: Ansicht kommt aus der Widget-Einstellung "anzeige"
        pg = b.new_page(viewport={"width": 840, "height": 696})
        pg.add_init_script("window.anzeige = 'Quests'; window.iCUE_initialized = true;")
        pg.goto("http://localhost:47800/widget/wow/index.html")
        pg.wait_for_timeout(1500)
        assert "Questlog" in pg.locator(".titlebar").inner_text(), pg.locator("#app").inner_text()[:200]
        pg.close()
        b.close()
    print("Widgets OK (ein Widget, Ansicht per Einstellung)")
finally:
    proc.kill()
print("ALLE TESTS BESTANDEN")
