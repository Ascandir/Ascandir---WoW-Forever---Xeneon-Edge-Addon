import sys, asyncio
from playwright.sync_api import sync_playwright
W, H = int(sys.argv[1]), int(sys.argv[2])
with sync_playwright() as p:
    b = p.chromium.launch()
    pg = b.new_page(viewport={"width": W, "height": H})
    errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.on("console", lambda m: m.type == "error" and errs.append(m.text))
    pg.goto("http://localhost:47800/widget/index.html")
    pg.wait_for_timeout(2500)
    for tab in ["Charakter", "Talente", "Taschen", "Quests", "Karte"]:
        btn = pg.locator(".wow-tab", has_text=tab)
        if btn.count() == 0: continue
        btn.first.click(); pg.wait_for_timeout(700)
        pg.screenshot(path=f"tests/out/shot_{W}_{tab}.png")
    print("errors:", [e for e in errs if "404" not in e and "Failed to load" not in e][:8])
    b.close()
