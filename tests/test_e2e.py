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
    RANK = {"FULLSCREEN_DIALOG": 5, "TOOLTIP": 6}
    def rank(r):
        while r is not None:
            if r.strata: return RANK.get(r.strata, 1)
            r = r.parent
        return 0
    for r in sorted(list(g.ALL_FRAMES.values()), key=rank):   # wie im Spiel: höhere Ebene obenauf (Python sortiert stabil)
        if r.kind != "tex" or not g.IsVisible(r): continue
        if r.all and r.parent and not r.point:   # SetAllPoints: so groß wie der Elternrahmen
            x, y = g.AbsPos(r.parent); rw, rh = r.parent.w, r.parent.h
        else:
            x, y = g.AbsPos(r); rw, rh = r.w, r.h
        px, py = round(x / unit), round(y / unit); pw, ph = round(rw / unit), round(rh / unit)
        if r.color: col = tuple(int(round(r.color[i] * 255)) for i in (1, 2, 3))
        elif r.tex:
            t = int(r.tex) if not isinstance(r.tex, str) else sum(map(ord, r.tex))
            col = (60 + t % 150, 90 + (t // 7) % 120, 50 + (t // 13) % 100)
            if r.vc: col = tuple(int(round(col[i] * r.vc[i + 1])) for i in range(3))
        else: continue
        if px >= w or py >= h: continue
        if pw <= 0 or ph <= 0: continue
        a = r.alpha if (r.color and r.alpha is not None) else 1
        if a >= 1: d.rectangle([px, py, px + pw - 1, py + ph - 1], fill=col)
        else:   # halbtransparente Fläche (Abdunklung der Charakterbilder)
            box = (max(0, px), max(0, py), min(w, px + pw), min(h, py + ph))
            if box[2] > box[0] and box[3] > box[1]:
                region_ = img.crop(box); img.paste(Image.blend(region_, Image.new("RGB", region_.size, col), a), box)
                d = ImageDraw.Draw(img)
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

# Bildübertragung (Zonenkarte + Kontinentkarte beim Betreten der Zone, Charakterbild beim Login) Schritt für Schritt
PAGES = os.path.join(OUT, "pages"); os.makedirs(PAGES)
page, seen = None, set()
for step in range(400):
    strip.scripts["OnUpdate"](strip, 0.25)
    sig = lua.eval("function(ns) return ns.Capture.signal end")(ns)
    if sig and sig.token not in seen:
        seen.add(sig.token)
        shot = render()
        crop = shot.crop((sig.l, sig.t, sig.l + sig.w, sig.t + sig.h))
        if page is None:
            orig_page = crop; orig_page.save(os.path.join(OUT, "mappage_sdr.png"))
            page = hdr(orig_page)
        hdr(crop).save(os.path.join(PAGES, "page%02d.png" % len(seen)))
    if not g.StepTimer(): break
assert page is not None, "Karte wurde nicht übertragen"
assert len(seen) >= 3, "erwartet: Zonenkarte, Kontinentkarte, Charakterbilder (%d Seiten)" % len(seen)
g.RunTimers()
# ganzer Kontinent (erkundete Gebiete im echten Spiel-Format) muss bis zum Ende durchlaufen
g.SlashCmdList["ASCANDIRXEW"]("kontinent")
running = lua.eval("function(ns) return ns.Capture.IsRunning() end")
assert running(ns), "Kontinent-Übertragung startet nicht"
for _ in range(300):
    if not running(ns) or not g.StepTimer(): break
assert not running(ns), "Kontinent-Übertragung bleibt hängen"
errs = lua.eval("function(ns) return ns.Capture.errors end")(ns)
assert errs == 0, "Bildfehler: %s" % errs
assert any("übertragen" in str(p_) for p_ in g.PRINTS.values()), list(g.PRINTS.values())[-5:]
assert not g.AscandirXEW_CapturePage.shown, "Übertragungsfenster muss danach verschwinden"

# ---------------------------------------------------------------- OpenMap (nachgebaute Schnittstelle)
lua.execute("""
  local RECT = { [1415] = { 0.50, 0.20, 0.90, 0.80 }, [1431] = { 0.60, 0.50, 0.68, 0.60 }, [1429] = { 0.58, 0.40, 0.70, 0.52 } }
  local view = { 0.5, 0.5, 1 }
  WorldMapFrame = CreateFrame("Frame", nil, nil)
  WorldMapFrame.shown = false
  local sc = CreateFrame("Frame", nil, nil)
  sc:SetPoint("TOPLEFT", nil, "TOPLEFT", 300, -150) sc:SetSize(800, 520)
  function sc:GetLeft() return 300 end
  function sc:GetRight() return 1100 end
  function sc:GetTop() return 768 - 150 end
  function sc:GetBottom() return 768 - 670 end
  WorldMapFrame.ScrollContainer = sc
  -- "Kartenbild" von OpenMap: Farbe hängt vom Ausschnitt ab
  local art = sc:CreateTexture()
  art:SetPoint("TOPLEFT", sc, "TOPLEFT", 0, 0) art:SetSize(800, 520)
  local pin = { a = 1 } function pin:GetAlpha() return self.a end function pin:SetAlpha(a) self.a = a end
  OM_PIN = pin
  function WorldMapFrame:EnumeratePinsByTemplate() local done = false return function() if done then return nil end done = true return pin end end
  function ShowUIPanel(f) f.shown = true end
  function HideUIPanel(f) f.shown = false end
  OM_HELD = false
  OpenMapAPI = { major = 1, version = 6,
    IsStitched = function() return true end,
    WorldFromMap = function(id, x, y) local r = RECT[id] if not r then return nil end return r[1] + (r[3] - r[1]) * x, r[2] + (r[4] - r[2]) * y end,
    GetView = function() return view[1], view[2], view[3] end,
    ShowWorld = function(u, v, z) view = { u, v, z or view[3] } art:SetColorTexture(0.2 + u * 0.6, 0.3 + v * 0.5, 0.35, 1) return true end,
    HoldWindow = function(owner, on) OM_HELD = on end,
  }
""")
g.SlashCmdList["ASCANDIRXEW"]("openmap")
# erst Vorbereitung: Karte offen, Fenster mit Startknopf, noch keine Aufnahme
assert not running(ns), "darf erst nach Klick auf Start loslegen"
assert g.AscandirXEW_OMPrep.shown and g.WorldMapFrame.shown, "Vorbereitungsfenster fehlt"
g.AscandirXEW_OMPrep.scripts["OnUpdate"](g.AscandirXEW_OMPrep, 0.3)
assert "Bereit" in str(g.AscandirXEW_OMPrep.text.txt or "Bereit"), "Status"
g.AscandirXEW_OMPrepStart.scripts["OnClick"](g.AscandirXEW_OMPrepStart)
assert not running(ns), "Countdown fehlt"
for _ in range(10):
    if running(ns): break
    g.StepTimer()
assert running(ns), "OpenMap-Übertragung startet nach dem Countdown nicht: %s" % list(g.PRINTS.values())[-3:]
assert not g.AscandirXEW_OMPrep.shown
seen_om = set(); om_tiles = 0
for step in range(2000):
    sig = lua.eval("function(ns) return ns.Capture.signal end")(ns)
    if sig and sig.token not in seen_om:
        seen_om.add(sig.token); om_tiles += 1
        strip.scripts["OnUpdate"](strip, 0.25)
        shot = render(); crop = shot.crop((sig.l, sig.t, sig.l + sig.w, sig.t + sig.h))
        if om_tiles == 1: crop.save(os.path.join(OUT, "ompage_sdr.png"))
        hdr(crop).save(os.path.join(PAGES, "om%02d.png" % om_tiles))
    if not running(ns) or not g.StepTimer(): break
assert not running(ns), "OpenMap-Übertragung bleibt hängen"
assert om_tiles >= 2, om_tiles
assert not g.OM_HELD and not g.WorldMapFrame.shown and g.OM_PIN.a == 1, "Kartenfenster muss danach zurückgegeben werden"
print("OpenMap: %d Kacheln aufgenommen" % om_tiles)
frames(140)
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
proc = subprocess.Popen(["mono", os.path.join(APP, "Harness.exe"), WOW, FRAMES, PAGES], stdout=subprocess.PIPE, text=True)
try:
    line = ""
    for _ in range(2):
        line += proc.stdout.readline()
    print("App:", line.strip().replace("\n", " | "))
    assert "FRAMES" in line and "SNAPSHOT True" in line and "map-1431" in line and "map-1415" in line, line
    for i in range(8): assert "model-%d" % i in line, ("Charakterbild fehlt", i, line)
    assert line.count("om-") == om_tiles, ("OpenMap-Kacheln", line)
    fig = Image.open(os.path.join(DATA, "karten", "model-0.png"))
    assert fig.mode == "RGBA" and fig.getpixel((2, 2))[3] == 0 and fig.getpixel((fig.width // 2, fig.height // 2))[3] == 255, "Hintergrund muss durchsichtig sein"
    got = Image.open(os.path.join(DATA, "karten", "map-1431.png")).convert("RGB")
    ref = orig_page.convert("RGB").point(lambda v: min(255, round(v / 0.4)))
    # Kartenbild mit dem Original vergleichen: Farben müssen trotz HDR zurückgerechnet sein
    from PIL import ImageChops, ImageStat
    ref_crop = ref.crop((8, 12, 8 + got.size[0], 12 + got.size[1]))
    err = ImageStat.Stat(ImageChops.difference(got, ref_crop)).mean
    raw = ImageStat.Stat(ImageChops.difference(page.convert("RGB").crop((8, 12, 8 + got.size[0], 12 + got.size[1])), ref_crop)).mean
    print("Kartenfarben: Abweichung ohne Korrektur %s, mit Korrektur %s" % ([round(v) for v in raw], [round(v) for v in err]))
    assert max(err) < 6, err   # dank Abdunklung schneidet HDR nichts mehr ab
    time.sleep(1.5)   # Harness speist den Streifen laufend nach (Position "frisch")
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
    om = live["om"]
    assert abs(om["ratio"] - 1.5 * 0.10 / 0.08) < 0.01, om["ratio"]
    assert len(om["tiles"]) == om_tiles and om["zones"]["1431"] == [0.6, 0.5, 0.68, 0.6], (len(om["tiles"]), om["zones"])
    assert live["bounds"]["1431"] == [1415, -1000, -1000, -2000, -2500] and live["bounds"]["1415"] == [1415, 4000, 4000, -4000, -8000], live.get("bounds")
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
        # Charakter-Modi: Standard mit Charakterbild, ohne Bild, nur Werte
        for modus, expect_model, expect_slots in [("Mit Charakterbild", 1, True), ("Ohne Charakterbild", 0, True), ("Nur Werte", 0, False)]:
            pg = b.new_page(viewport={"width": 1688, "height": 696})
            pg.add_init_script("window.anzeige = 'Charakter'; window.charModus = %r; window.iCUE_initialized = true;" % modus)
            pg.goto("http://localhost:47800/widget/wow/index.html")
            pg.wait_for_timeout(1800)
            assert pg.locator(".char-photo:not([hidden])").count() == expect_model, (modus, pg.locator(".char-photo").count())
            if expect_model:
                assert pg.evaluate("document.querySelector('.char-photo').naturalWidth") > 0, "Charakterbild nicht geladen"
                src0 = pg.evaluate("document.querySelector('.char-photo').src")
                pg.mouse.move(844, 300); pg.mouse.down(); pg.mouse.move(700, 300, steps=6); pg.mouse.up(); pg.wait_for_timeout(300)
                assert pg.evaluate("document.querySelector('.char-photo').src") != src0, "Wischen muss den Blickwinkel ändern"
            assert (pg.locator(".slot.filled").count() > 0) == expect_slots, modus
            assert "Allgemein" in pg.locator(".info").inner_text()
            pg.screenshot(path=os.path.join(OUT, "w_modus_%s.png" % modus.replace(" ", "_")))
            pg.close()
        # Karte: OpenMap-Kacheln (Standard), nahtlos aus WoW-Karten, einzelne Zone
        for stil, seam in [("OpenMap-Karte", True), ("Nahtlos (WoW-Karten)", True), ("Einzelne Zone", False)]:
            pg = b.new_page(viewport={"width": 840, "height": 696})
            errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
            pg.add_init_script("window.anzeige = 'Karte'; window.kartenStil = %r; window.iCUE_initialized = true;" % stil)
            pg.goto("http://localhost:47800/widget/wow/index.html")
            pg.wait_for_timeout(2000)
            assert not errs, errs
            plus = pg.locator(".map-zoom .wow-btn", has_text="+")
            assert plus.is_visible() == seam, (stil, plus.is_visible())
            if stil == "OpenMap-Karte":
                assert "OpenMap" in pg.locator(".titlebar").inner_text(), pg.locator(".titlebar").inner_text()
                pg.screenshot(path=os.path.join(OUT, "w_karte_openmap.png"))
            elif seam:
                assert "Östliche Königreiche" in pg.locator(".titlebar").inner_text()
                pg.screenshot(path=os.path.join(OUT, "w_karte_nahtlos.png"))
                plus.click(); pg.wait_for_timeout(300)
                pg.mouse.move(420, 400); pg.mouse.down(); pg.mouse.move(250, 300, steps=5); pg.mouse.up(); pg.wait_for_timeout(300)
                pg.locator(".map-zoom .wow-btn", has_text="−").click(); pg.locator(".map-zoom .wow-btn", has_text="−").click(); pg.wait_for_timeout(300)
                pg.screenshot(path=os.path.join(OUT, "w_karte_nahtlos_weit.png"))
            else:
                pg.screenshot(path=os.path.join(OUT, "w_karte_zone.png"))
            pg.close()
        # Ansicht-Buttons unten: Wechsel per Touch, aktive Ansicht markiert
        pg = b.new_page(viewport={"width": 1688, "height": 696})
        pg.add_init_script("window.anzeige = 'Charakter'; window.iCUE_initialized = true;")
        pg.goto("http://localhost:47800/widget/wow/index.html")
        pg.wait_for_timeout(1500)
        assert pg.locator("#viewNav .nav-btn").count() == 5 and "Charakter" in pg.locator(".nav-btn.active").inner_text()
        pg.screenshot(path=os.path.join(OUT, "w_nav_char.png"))
        pg.locator(".nav-btn", has_text="Karte").click(); pg.wait_for_timeout(1800)
        assert "Karte" in pg.locator(".nav-btn.active").inner_text() and pg.locator(".map-canvas").count() == 1
        pg.locator(".nav-btn", has_text="Taschen").click(); pg.wait_for_timeout(1800)
        assert pg.locator(".bag-slot").count() > 0
        pg.screenshot(path=os.path.join(OUT, "w_nav_taschen.png"))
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
