"""End-to-end-Test ohne WoW: Addon mit Mock-API laufen lassen, Pixel-Streifen und
Bildseiten rendern und mit einem Python-Nachbau der Begleit-App-Dekodierung (XewCore.cs) prüfen."""
import json, os, sys, re
from lupa import LuaRuntime
from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ADDON = os.path.join(ROOT, "addon", "Ascandir_XeneonEdge")
OUT = os.path.join(ROOT, "tests", "out")
os.makedirs(OUT, exist_ok=True)

lua = LuaRuntime(unpack_returned_tuples=True)
lua.execute(open(os.path.join(ROOT, "tests", "wow_mock.lua"), encoding="utf-8").read())
toc = open(os.path.join(ADDON, "Ascandir_XeneonEdge.toc"), encoding="utf-8").read()
files = [l.strip() for l in toc.splitlines() if l.strip().endswith(".lua")]
ns = lua.eval("{}")
for f in files:
    chunk = lua.eval("function(src, name) local f, e = load(src, '@'..name) if not f then error(e) end return f end")(
        open(os.path.join(ADDON, f), encoding="utf-8").read(), f)
    chunk("Ascandir_XeneonEdge", ns)

g = lua.globals()
# Ereignisse auslösen wie im Spiel
frames = list(g.ALL_FRAMES.values())
evframe = [fr for fr in frames if fr.scripts and fr.scripts["OnEvent"] and fr.events and fr.events["PLAYER_LOGIN"]][0]
on = evframe.scripts["OnEvent"]
on(evframe, "ADDON_LOADED", "Ascandir_XeneonEdge")
on(evframe, "PLAYER_LOGIN")
on(evframe, "PLAYER_ENTERING_WORLD")
g.RunTimers()

js = g.AscandirXEW_JSON
assert js, "kein Schnappschuss"
data = json.loads(js)
assert data["char"]["name"] == "Magnus"
assert data["char"]["zone"] == "Dämmerwald"
assert len(data["equipment"]) == 19
assert data["equipment"][15]["name"] == 'Großschwert "Zorn"', data["equipment"][15]
assert data["bags"][0]["size"] == 16 and len(data["bags"][0]["items"]) == 5
assert len(data["talents"]["trees"]) == 3 and data["talents"]["trees"][0]["talents"][2]["req"] == [1, 1]
assert data["quests"][0]["header"] == "Dämmerwald" and data["quests"][0]["tracked"] is True
assert data["quests"][1]["complete"] is True
print("Schnappschuss OK:", len(js), "Zeichen")

# --- SavedVariables wie WoW schreiben (Lua-String mit Escapes) und wie die App lesen
def lua_quote(s):
    out = []
    for ch in s.encode("utf-8"):
        c = chr(ch)
        if c == '"': out.append('\\"')
        elif c == '\\': out.append('\\\\')
        elif c == '\n': out.append('\\n')
        elif ch < 32: out.append('\\%d' % ch)
        else: out.append(None); out[-1] = bytes([ch])
    b = b"".join(x if isinstance(x, bytes) else x.encode() for x in out)
    return b'"' + b + b'"'

sv = b"\nAscandirXEW_JSON = " + lua_quote(js) + b"\nAscandirXEW_Settings = {\n[\"pixel\"] = true,\n}\n"

def extract_lua_string(b, var):  # Nachbau von XewCore.ExtractLuaString
    key = var.encode()
    i = b.find(b"\n" + key)
    assert i >= 0
    j = i + 1 + len(key)
    while b[j:j+1] in (b" ", b"\t"): j += 1
    assert b[j:j+1] == b"="; j += 1
    while b[j:j+1] in (b" ", b"\t"): j += 1
    assert b[j:j+1] == b'"'; j += 1
    out = bytearray()
    esc = {ord('n'): 10, ord('t'): 9, ord('r'): 13, ord('\\'): 92, ord('"'): 34, ord("'"): 39}
    while j < len(b):
        c = b[j]
        if c == 34: break
        if c != 92: out.append(c); j += 1; continue
        j += 1; e = b[j]
        if e in esc: out.append(esc[e]); j += 1
        elif 48 <= e <= 57:
            v = 0; n = 0
            while n < 3 and 48 <= b[j] <= 57: v = v * 10 + b[j] - 48; j += 1; n += 1
            out.append(v & 255)
        else: out.append(e); j += 1
    return out.decode("utf-8")

assert json.loads(extract_lua_string(sv, "AscandirXEW_JSON")) == data
print("SavedVariables-Rundreise OK")

PHYS_W, PHYS_H = 2560, 1440
# --- Rendern
def render(w=PHYS_W, h=PHYS_H, only=None):
    img = Image.new("RGB", (w, h), (40, 60, 80))
    d = ImageDraw.Draw(img)
    unit = 768 / PHYS_H
    for r in list(g.ALL_FRAMES.values()):
        if r.kind != "tex" or not g.IsVisible(r):
            continue
        x, y = g.AbsPos(r)
        px, py = round(x / unit), round(y / unit)
        pw, ph = round(r.w / unit), round(r.h / unit)
        if r.color:
            col = tuple(int(round(r.color[i] * 255)) for i in (1, 2, 3))
        elif r.tex:
            # Spieltextur: deterministische Pseudo-Farbe ohne Magenta
            t = int(r.tex) if not isinstance(r.tex, str) else sum(map(ord, r.tex))
            col = (60 + t % 150, 40 + (t // 7) % 160, 50 + (t // 13) % 120)
        else:
            continue
        if pw > 0 and ph > 0:
            d.rectangle([px, py, px + pw - 1, py + ph - 1], fill=col)
    return img

PHYS_W, PHYS_H = 2560, 1440
on(evframe, "UI_SCALE_CHANGED")

def nib(c):
    return max(0, min(15, int(round(c / 17.0))))

def is_magenta(p):
    return p[0] > 230 and p[1] < 25 and p[2] > 230

def decode_strip(img):  # Nachbau von XewCore.DecodeStrip
    px = img.load()
    if not is_magenta(px[1, 1]): return None
    bs = next(x for x in range(1, img.width) if not is_magenta(px[x, 1]))
    cy = bs // 2
    gr = px[bs + bs // 2, cy]
    assert nib(gr[0]) == 0 and nib(gr[1]) == 15 and nib(gr[2]) == 0
    n = []
    for b in range(19):
        c = px[(b + 2) * bs + bs // 2, cy]
        n += [nib(c[0]), nib(c[1]), nib(c[2])]
    assert sum(n[:55]) % 256 == n[55] * 16 + n[56], "Prüfsumme"
    pos = 0
    def rd(k):
        nonlocal pos
        v = 0
        for _ in range(k): v = v * 16 + n[pos]; pos += 1
        return v
    keys = [("ver", 1), ("seq", 2), ("flags", 1), ("map", 4), ("x", 4), ("y", 4), ("facing", 3), ("level", 2),
            ("xp", 3), ("hp", 2), ("power", 2), ("money", 8), ("tok", 2), ("l", 4), ("t", 4), ("w", 4), ("h", 4)]
    r = {k: rd(c) for k, c in keys}
    r["bs"] = bs
    return r

# OnUpdate des Streifens auslösen
strip = g.AscandirXEW_PixelStrip
strip.scripts["OnUpdate"](strip, 0.2)
img = render()
img.crop((0, 0, 200, 20)).resize((800, 80), Image.NEAREST).save(os.path.join(OUT, "strip.png"))
live = decode_strip(img.crop((0, 0, 200, 20)))
assert live["map"] == 1431 and live["level"] == 42 and live["money"] == 1234567, live
assert abs(live["x"] / 65534 - 0.4321) < 0.0001 and abs(live["y"] / 65534 - 0.6789) < 0.0001
assert live["hp"] == 85 and live["power"] == 30 and live["xp"] == 300 and live["bs"] == 4
print("Live-Streifen OK:", {k: live[k] for k in ("map", "x", "y", "facing", "level", "hp", "power", "money")})

# --- Bildübertragung: /xew bilder
g.SlashCmdList["ASCANDIRXEW"]("bilder")
captured = {}
for step in range(300):
    strip.scripts["OnUpdate"](strip, 0.2)
    shot = render()
    l = decode_strip(shot.crop((0, 0, 200, 20)))
    if l and (l["flags"] & 8) and l["tok"] not in captured:
        captured[l["tok"]] = (shot.crop((l["l"], l["t"], l["l"] + l["w"], l["t"] + l["h"])), l["bs"])
        captured[l["tok"]][0].save(os.path.join(OUT, "page%d.png" % l["tok"]))
    if not g.StepTimer():
        break

def extract_cells(page, bs):  # Nachbau von XewCore.ExtractCells
    px = page.load(); W, H = page.size
    cells = []
    y = 1
    while y + bs <= H:
        x = 1
        while x + 7 * bs <= W:
            if is_magenta(px[x, y]) and not is_magenta(px[x - 1, y]) and not is_magenta(px[x, y - 1]) \
               and all(is_magenta(px[x + k, y]) for k in range(bs)) and not is_magenta(px[x + bs, y]):
                cy = y + bs // 2
                n = []
                for b in range(6):
                    c = px[x + (b + 1) * bs + bs // 2, cy]
                    n += [nib(c[0]), nib(c[1]), nib(c[2])]
                if sum(n[:16]) % 256 == n[16] * 16 + n[17]:
                    v = lambda a, b: int("".join("%x" % d for d in n[a:b]), 16)
                    cid, w, h = v(0, 8), v(8, 12), v(12, 16)
                    if 0 < w and 0 < h and x + w <= W and y + bs + h <= H:
                        cells.append((cid, w, h))
                        x += 7 * bs
                        continue
            x += 1
        y += 1
    return cells

def name_for(i):
    if i >= 0xF2000000: r = i - 0xF2000000; return "talentbg-%d-%d" % (r // 16, r % 16)
    if i >= 0xF1000000: return "portrait"
    if i >= 0xE0000000: return "map-%d" % (i - 0xE0000000)
    return "file-%d" % i

names = []
for tok, (page, bs) in sorted(captured.items()):
    names += [name_for(c[0]) for c in extract_cells(page, bs)]
print("Seiten:", len(captured), "Bilder:", len(names))
expect = {"portrait", "map-1431", "talentbg-1-1", "talentbg-1-3", "file-134001", "file-135002", "file-132111"}
missing = expect - set(names)
assert not missing, missing
assert not g.AscandirXEW_CapturePage.shown, "Seite muss danach verschwinden"
print("Bildübertragung OK:", sorted(names)[:6], "...")
print([p for p in g.PRINTS.values()][-2:])
print("ALLE TESTS BESTANDEN")

# Testdaten für die Widget-Vorschau ablegen
json.dump(data, open(os.path.join(OUT, "snapshot.json"), "w", encoding="utf-8"), ensure_ascii=False)
