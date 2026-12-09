// Testserver: spielt die Begleit-App nach (gleiche Endpunkte), für die Widget-Vorschau.
const http = require("http"), fs = require("fs"), path = require("path");
const ROOT = path.resolve(__dirname, "..");
const OUT = path.join(__dirname, "out");
const snap = JSON.parse(fs.readFileSync(path.join(OUT, "snapshot.json"), "utf8"));
// etwas mehr Inhalt für realistische Bilder
for (let i = 6; i <= 14; i++) snap.bags[0].items.push({ id: 30000 + i, icon: 134100 + i, count: i % 4 ? 1 : 20, q: i % 5, name: "Beute " + i, slot: i });
snap.quests.push({ id: 200, title: "Ein Gespenst in Dunkelhain", level: 38, header: "Dämmerwald", complete: false, objectives: [{ text: "Geisterstaub: 2/5", have: 2, need: 5 }], wp: { map: 1431, x: 0.7, y: 0.3 } });
const imgDir = path.join(OUT, "img"); fs.mkdirSync(imgDir, { recursive: true });
const images = {};
for (const f of fs.readdirSync(imgDir)) images[f.replace(".png", "")] = 1765300000;
let t0 = Date.now();
http.createServer((req, res) => {
  const u = new URL(req.url, "http://x");
  const send = (code, type, body) => { res.writeHead(code, { "Content-Type": type, "Access-Control-Allow-Origin": "*" }); res.end(body); };
  if (u.pathname === "/live") {
    const k = (Date.now() - t0) / 1000;
    return send(200, "application/json", JSON.stringify({ ok: true, wow: true, stripVisible: true, age: 50, snapshotTime: 1765300000, addonData: true,
      live: { map: 1431, x: 0.43 + 0.05 * Math.sin(k / 5), y: 0.67 - 0.03 * k % 0.2, facing: k / 3, level: 42, xp: 0.3, hp: 85, power: 30, money: 1234567, combat: false, dirty: true } }));
  }
  if (u.pathname === "/snapshot") return send(200, "application/json", JSON.stringify({ time: 1765300000, data: snap }));
  if (u.pathname === "/images") return send(200, "application/json", JSON.stringify(images));
  if (u.pathname === "/appearance") return send(200, "application/json", "{}");
  if (u.pathname.startsWith("/img/")) { const f = path.join(imgDir, path.basename(u.pathname)); if (fs.existsSync(f)) return send(200, "image/png", fs.readFileSync(f)); return send(404, "text/plain", ""); }
  if (u.pathname.startsWith("/item/") || u.pathname.startsWith("/modelviewer/")) return send(404, "application/json", "{}");
  if (u.pathname.startsWith("/widget/")) { const f = path.join(ROOT, u.pathname); if (fs.existsSync(f)) { const ext = path.extname(f); return send(200, { ".html": "text/html", ".js": "application/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png" }[ext] || "application/octet-stream", fs.readFileSync(f)); } }
  send(404, "text/plain", "nf");
}).listen(47800, () => console.log("mock on 47800"));
