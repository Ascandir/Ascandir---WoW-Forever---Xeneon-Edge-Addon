"""Test ohne WoW und ohne iCUE:
1) Addon mit nachgebauter WoW-API laufen lassen -> SavedVariables-Datei wie WoW schreiben
2) Widget im Browser öffnen, iCUE-Dateizugriff nachbauen, SavedVariables + Kampflog einspeisen
3) Werte, Talente, Taschen und Damage-Meter prüfen, Screenshots ablegen"""
import json, os, threading, http.server, functools
from lupa import LuaRuntime
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ADDON = os.path.join(ROOT, "addon", "Ascandir_XeneonEdge")
OUT = os.path.join(ROOT, "tests", "out")
os.makedirs(OUT, exist_ok=True)

# ---------------------------------------------------------------- 1) Addon
lua = LuaRuntime(unpack_returned_tuples=True)
lua.execute(open(os.path.join(ROOT, "tests", "wow_mock.lua"), encoding="utf-8").read())
toc = open(os.path.join(ADDON, "Ascandir_XeneonEdge.toc"), encoding="utf-8").read()
ns = lua.eval("{}")
for f in [l.strip() for l in toc.splitlines() if l.strip().endswith(".lua")]:
    chunk = lua.eval("function(src, name) local f, e = load(src, '@'..name) if not f then error(e) end return f end")(
        open(os.path.join(ADDON, f), encoding="utf-8").read(), f)
    chunk("Ascandir_XeneonEdge", ns)
g = lua.globals()
ev = [fr for fr in g.ALL_FRAMES.values() if fr.scripts and fr.scripts["OnEvent"]][0]
on = ev.scripts["OnEvent"]
on(ev, "ADDON_LOADED", "Ascandir_XeneonEdge")
on(ev, "PLAYER_ENTERING_WORLD", True, False)
g.RunTimers()
assert g.LOGGING is True, "Kampflog muss eingeschaltet sein"
data = json.loads(g.AscandirXEW_JSON)
assert data["char"]["name"] == "Magnus" and len(data["talents"]["trees"]) == 3 and data["bags"][0]["size"] == 16
print("Addon OK:", len(g.AscandirXEW_JSON), "Zeichen")

def lua_quote(s):
    out = bytearray(b'"')
    for b in s.encode("utf-8"):
        if b == 34: out += b'\\"'
        elif b == 92: out += b'\\\\'
        elif b == 10: out += b'\\n'
        elif b < 32: out += b'\\%d' % b
        else: out.append(b)
    out += b'"'
    return bytes(out)
sv = (b"\nAscandirXEW_JSON = " + lua_quote(g.AscandirXEW_JSON) + b"\nAscandirXEW_Settings = {\n[\"combatLog\"] = true,\n}\n").decode("utf-8")

# Kampflog im Retail-Format mit erweitertem Log (17 Zusatzfelder)
def adv(info, owner="0000000000000000"):
    return [info, owner, "800", "1000", "0", "0", "0", "0", "0", "-1", "0", "0", "0", "-1234.56", "567.89", "1431", "1.2345", "42"]
ME, JO, PET, MOB = "Player-1-0000AAAA", "Player-1-0000BBBB", "Pet-0-1-2-3-4-0000CCCC", "Creature-0-1-2-3-4-5"
lines = ["12/9/2026 20:15:00.0000  COMBAT_LOG_VERSION,22,ADVANCED_LOG_ENABLED,1,BUILD_VERSION,12.0.0,PROJECT_ID,1"]
def L(t, *f): lines.append("12/9/2026 20:15:%06.3f  " % t + ",".join(f))
L(1, "SPELL_SUMMON", JO, '"Joscha-Everlook"', "0x512", "0x0", PET, '"Wolf"', "0x1112", "0x0", "883", '"Begleiter rufen"', "0x1")
for i in range(10):
    t = 2 + i
    L(t, "SPELL_DAMAGE", ME, '"Magnus-Everlook"', "0x511", "0x0", MOB, '"Ghul"', "0x10a48", "0x0", "12294", '"Tödlicher Stoß"', "0x1",
      *adv(MOB), "300", "300", "-1", "1", "0", "0", "0", "nil", "nil", "nil", "nil")
    L(t + .2, "SWING_DAMAGE", JO, '"Joscha-Everlook"', "0x512", "0x0", MOB, '"Ghul"', "0x10a48", "0x0",
      *adv(JO), "150", "150", "-1", "1", "0", "0", "0", "nil", "nil", "nil", "nil")
    L(t + .4, "SWING_DAMAGE", PET, '"Wolf"', "0x1112", "0x0", MOB, '"Ghul"', "0x10a48", "0x0",
      *adv(PET, JO), "50", "50", "-1", "1", "0", "0", "0", "nil", "nil", "nil", "nil")
    L(t + .5, "SPELL_HEAL", JO, '"Joscha-Everlook"', "0x512", "0x0", ME, '"Magnus-Everlook"', "0x511", "0x0", "2061", '"Blitzheilung"', "0x2",
      *adv(JO), "400", "400", "100", "0", "nil")
L(11, "SPELL_DAMAGE", MOB, '"Ghul"', "0x10a48", "0x0", ME, '"Magnus-Everlook"', "0x511", "0x0", "1", '"Biss"', "0x1",
  *adv(ME), "999", "999", "-1", "1", "0", "0", "0", "nil", "nil", "nil", "nil")

# ---------------------------------------------------------------- 2) Widget im Browser
Handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=ROOT)
Handler.log_message = lambda *a: None
srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
threading.Thread(target=srv.serve_forever, daemon=True).start()
url = "http://127.0.0.1:%d/widget/index.html" % srv.server_address[1]

STUB = """
window.__watched = [];
function sig(){ var fns=[]; return { connect:function(f){fns.push(f)}, emit:function(){var a=arguments; fns.forEach(function(f){f.apply(null,a)})} }; }
window.plugins = { Filesystemprovider: { fileChanged: sig(), fileContentDiff: sig(), fileAdded: sig(), fileRemoved: sig(),
  watchPath: function(p){ window.__watched.push(p) }, unwatchPath: function(){}, clearPaths: function(){ window.__watched = [] } } };
window.pluginFilesystemprovider_initialized = true;
window.fetch = function(){ return Promise.reject(new Error('offline')) };
"""
BASE = "D:/Battle.net/Games/World of Warcraft/_forever_"
with sync_playwright() as p:
    b = p.chromium.launch()
    for W, H in [(2536, 696), (840, 696)]:
        pg = b.new_page(viewport={"width": W, "height": H})
        errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.add_init_script(STUB)
        pg.goto(url)
        pg.wait_for_timeout(400)
        watched = pg.evaluate("window.__watched")
        assert BASE + "/WTF/Account/134976785#1/SavedVariables/Ascandir_XeneonEdge.lua" in watched, watched
        assert BASE + "/Logs" in watched, watched
        svpath = BASE + "/WTF/Account/134976785#1/SavedVariables/Ascandir_XeneonEdge.lua"
        pg.evaluate("([p, c]) => window.plugins.Filesystemprovider.fileChanged.emit(p, c)", [svpath, sv])
        logp = BASE + "/Logs/WoWCombatLog-120926_201500.txt"
        pg.evaluate("([p]) => window.plugins.Filesystemprovider.fileAdded.emit(p, '')", [logp])
        pg.evaluate("([p, l]) => window.plugins.Filesystemprovider.fileContentDiff.emit(p, l, [])", [logp, lines])
        pg.wait_for_timeout(500)
        if W > 2000:
            names = pg.locator(".meter-name").all_inner_texts()
            vals = pg.locator(".meter-val").all_inner_texts()
            print("Meter:", list(zip(names, vals)))
            assert names[0].endswith("Magnus") and names[1].endswith("Joscha") and len(names) == 2, names
            assert vals[0].startswith("3.000") and vals[1].startswith("2.000"), vals  # Wolf zählt zu Joscha
            pg.locator("[data-k=heal]").click(); pg.wait_for_timeout(200)
            hv = pg.locator(".meter-val").all_inner_texts()
            assert hv[0].startswith("3.000"), hv  # 10 x (400 - 100 Überheilung)
            pg.locator("[data-k=dmg]").click(); pg.wait_for_timeout(200)
            assert pg.locator(".talent").count() == 18
            assert pg.locator(".bag-slot.filled").count() == 5
            assert "Magnus" in pg.locator(".char-name").inner_text()
            pg.screenshot(path=os.path.join(OUT, "widget_wide.png"))
        else:
            for tab in ["Werte", "Talente", "Taschen", "Damage"]:
                pg.locator(".wow-tab", has_text=tab).click(); pg.wait_for_timeout(200)
                pg.screenshot(path=os.path.join(OUT, "widget_small_%s.png" % tab))
        assert not errs, errs
        pg.close()
    b.close()
srv.shutdown()
print("ALLE TESTS BESTANDEN")
