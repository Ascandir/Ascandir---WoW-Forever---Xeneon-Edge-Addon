/* Ascandir – WoW Forever – Karten-Ansicht mit Live-Position, Laufspur und Quest-Markierungen.
 * Zwei Stile (Einstellung "kartenStil"):
 *  - Nahtlos (OpenMap-Stil): Kontinentkarte mit allen übertragenen Zonen an ihrem echten Platz,
 *    frei verschieb- und zoombar – von der Zone bis zum ganzen Kontinent.
 *  - Einzelne Zone: nur die aktuelle Zonenkarte.
 * Kartenbilder überträgt das Addon automatisch beim ersten Betreten einer Zone (/xew karte, /xew kontinent). */
(function () {
  "use strict";
  var X = XEW, S = X.store, el = X.el, esc = X.esc;
  var app = document.getElementById("app");
  var frame = el("div", "frame");
  var title = el("div", "titlebar");
  var wrap = el("div", "map-wrap");
  var canvas = el("canvas", "map-canvas");
  var hint = el("div", "map-hint");
  var zoomBox = el("div", "map-zoom");
  wrap.appendChild(canvas); wrap.appendChild(hint); wrap.appendChild(zoomBox);
  frame.appendChild(title); frame.appendChild(wrap); app.appendChild(frame);
  var ctx = canvas.getContext("2d");
  var trail = {}, imgCache = {};

  function styleKey() {
    var v = String(X.setting("kartenStil", "OpenMap-Karte"));
    if (v.indexOf("Zone") >= 0) return "zone";
    if (v.indexOf("OpenMap-Karte") >= 0) return "om";
    return "seam";
  }
  function seamless() { return styleKey() !== "zone"; }

  /* ---------------------------------------------------------------- Bedienung */
  // Zonen-Stil: feste Stufen. Nahtlos: freier Zoom (Bildschirmpixel je Kontinentbreite) + Verschieben.
  var zoneZoom = 1;
  var view = { scale: 0, cx: 0.5, cy: 0.5, follow: true, cont: null };
  var lastInput = 0;

  function btn(label, fn, cls) {
    var b = el("button", "wow-btn" + (cls ? " " + cls : ""), label);
    b.addEventListener("click", function (e) { e.stopPropagation(); fn(b); lastDraw = ""; });
    zoomBox.appendChild(b);
    return b;
  }
  var zoneBtns = [], seamBtns = [];
  [1, 2, 4].forEach(function (z) {
    zoneBtns.push(btn(z === 1 ? "Zone" : z + "×", function (b) {
      zoneZoom = z;
      zoneBtns.forEach(function (c) { c.classList.remove("active"); });
      b.classList.add("active");
    }, z === 1 ? "active" : ""));
  });
  seamBtns.push(btn("−", function () { zoomBy(1 / 1.6); }));
  seamBtns.push(btn("+", function () { zoomBy(1.6); }));
  var followBtn = btn("◎", function () { view.follow = true; view.scale = 0; }, "active");
  seamBtns.push(followBtn);
  followBtn.title = "Auf mich zentrieren";

  function zoomBy(f, ax, ay) {
    if (!view.scale) return;
    var cw = wrap.clientWidth, ch = wrap.clientHeight;
    ax = ax == null ? cw / 2 : ax; ay = ay == null ? ch / 2 : ay;
    var ns = Math.max(minScale(), Math.min(view.scale * f, 60000));
    var r = view.aspect || 1.5;
    // Punkt unter dem Finger bleibt stehen
    var ux = view.cx + (ax - cw / 2) / view.scale, uy = view.cy + (ay - ch / 2) / (view.scale / r);
    view.cx = ux - (ax - cw / 2) / ns; view.cy = uy - (ay - ch / 2) / (ns / r);
    view.scale = ns;
    lastInput = Date.now();
  }
  function minScale() { return Math.min(wrap.clientWidth, wrap.clientHeight * (view.aspect || 1.5)) * 0.9; }

  var pointers = {}, pinch = null;
  wrap.style.touchAction = "none";
  wrap.addEventListener("pointerdown", function (e) {
    if (!seamless() || e.target.tagName === "BUTTON") return;
    pointers[e.pointerId] = { x: e.clientX, y: e.clientY };
    try { wrap.setPointerCapture(e.pointerId); } catch (x) { }
    var ids = Object.keys(pointers);
    if (ids.length === 2) {
      var a = pointers[ids[0]], b = pointers[ids[1]];
      pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1 };
    }
  });
  wrap.addEventListener("pointermove", function (e) {
    var p = pointers[e.pointerId];
    if (!p || !view.scale) return;
    var ids = Object.keys(pointers);
    if (ids.length >= 2 && pinch) {
      p.x = e.clientX; p.y = e.clientY;
      var a = pointers[ids[0]], b = pointers[ids[1]];
      var d = Math.hypot(a.x - b.x, a.y - b.y) || 1, rect = wrap.getBoundingClientRect();
      zoomBy(d / pinch.d, (a.x + b.x) / 2 - rect.left, (a.y + b.y) / 2 - rect.top);
      pinch.d = d;
    } else {
      var dx = e.clientX - p.x, dy = e.clientY - p.y;
      if (Math.abs(dx) + Math.abs(dy) < 1) return;
      p.x = e.clientX; p.y = e.clientY;
      view.cx -= dx / view.scale; view.cy -= dy / (view.scale / (view.aspect || 1.5));
      view.follow = false;
    }
    lastInput = Date.now();
    lastDraw = "";
  });
  function up(e) { delete pointers[e.pointerId]; if (Object.keys(pointers).length < 2) pinch = null; }
  wrap.addEventListener("pointerup", up);
  wrap.addEventListener("pointercancel", up);
  wrap.addEventListener("wheel", function (e) {
    if (!seamless()) return;
    e.preventDefault();
    var rect = wrap.getBoundingClientRect();
    zoomBy(e.deltaY < 0 ? 1.25 : 0.8, e.clientX - rect.left, e.clientY - rect.top);
    lastDraw = "";
  }, { passive: false });

  /* ---------------------------------------------------------------- Hilfen */
  function image(url) {
    if (!url) return null;
    var i = imgCache[url];
    if (!i) { i = imgCache[url] = new Image(); i.onload = function () { lastDraw = ""; }; i.src = url; }
    return i.complete && i.naturalWidth ? i : null;
  }
  function mapImage(id) { return image(X.imageUrl("map-" + id)); }

  function rawPos() {
    var l = S.live && S.live.live;
    if (l && l.map != null) return { map: l.map, x: l.x, y: l.y, facing: l.facing, live: true };
    return null;
  }

  // Weiche Bewegung: Pfeil und Ansicht gleiten zwischen zwei Live-Werten (60 Bilder/s statt Sprüngen)
  var shown = null, lastT = 0;
  function pos() {
    var t = rawPos(), now = performance.now(), dt = Math.min(0.1, (now - (lastT || now)) / 1000);
    lastT = now;
    if (!t || t.x == null) { shown = t; return t; }
    if (!shown || shown.map !== t.map || shown.x == null || Math.abs(shown.x - t.x) + Math.abs(shown.y - t.y) > 0.05) {
      shown = { map: t.map, x: t.x, y: t.y, facing: t.facing, live: true };
      return shown;
    }
    var k = 1 - Math.exp(-dt / 0.09);   // Zeitkonstante ~90 ms
    shown.x += (t.x - shown.x) * k;
    shown.y += (t.y - shown.y) * k;
    if (t.facing != null) {
      if (shown.facing == null) shown.facing = t.facing;
      var d = ((t.facing - shown.facing + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
      shown.facing += d * k;
    }
    if (Math.abs(shown.x - t.x) < 1e-5) shown.x = t.x;
    if (Math.abs(shown.y - t.y) < 1e-5) shown.y = t.y;
    return shown;
  }

  function mapName(id) {
    var s = S.snapshot;
    return s && s.mapNames && s.mapNames[id] || null;
  }

  function bounds() { return (S.live && S.live.bounds) || {}; }

  function arrow(x, y, facing, size) {
    ctx.save();
    ctx.translate(x, y); ctx.rotate(-(facing || 0));
    ctx.beginPath();
    ctx.moveTo(0, -size); ctx.lineTo(size * 0.62, size * 0.75); ctx.lineTo(0, size * 0.38); ctx.lineTo(-size * 0.62, size * 0.75); ctx.closePath();
    ctx.fillStyle = "#ffd100"; ctx.strokeStyle = "#1a1000"; ctx.lineWidth = Math.max(1.5, size * 0.12);
    ctx.shadowColor = "rgba(0,0,0,.8)"; ctx.shadowBlur = size * 0.4;
    ctx.fill(); ctx.stroke();
    ctx.restore();
  }

  function marker(x, y, label, done, r) {
    ctx.save();
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(20,14,4,.85)"; ctx.fill();
    ctx.lineWidth = Math.max(1.5, r * 0.16); ctx.strokeStyle = done ? "#ffd100" : "#e8c060"; ctx.stroke();
    ctx.fillStyle = done ? "#ffd100" : "#fff";
    ctx.font = "bold " + Math.round(r * 1.25) + "px Georgia, serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(label, x, y + r * 0.05);
    ctx.restore();
  }

  function parchment(x, y, w, h) {
    var g = ctx.createLinearGradient(x, y, x + w, y + h);
    g.addColorStop(0, "#3b2f1c"); g.addColorStop(1, "#241b0e");
    ctx.fillStyle = g; ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = "rgba(255,220,150,.08)"; ctx.lineWidth = 1;
    for (var i = 1; i < 10; i++) {
      ctx.beginPath(); ctx.moveTo(x + w * i / 10, y); ctx.lineTo(x + w * i / 10, y + h); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x, y + h * i / 10); ctx.lineTo(x + w, y + h * i / 10); ctx.stroke();
    }
  }

  function addTrail(p) {
    p = rawPos() || p;
    if (p.x == null) return;
    var t = trail[p.map] || (trail[p.map] = []), last = t[t.length - 1];
    if (!last || Math.abs(last[0] - p.x) + Math.abs(last[1] - p.y) > 0.0015) { t.push([p.x, p.y]); if (t.length > 400) t.shift(); }
  }

  function setTitle(name, p) {
    title.innerHTML = '<span class="ttl">' + esc(name) + "</span>" +
      '<span class="right coords">' + (p && p.x != null ? (p.x * 100).toFixed(1) + ", " + (p.y * 100).toFixed(1) : "–") + "</span>";
  }

  function overlays(toScreen, curMap, base) {
    var tr = trail[curMap];
    if (tr && tr.length > 1) {
      ctx.save();
      ctx.strokeStyle = "rgba(255,209,0,.45)"; ctx.setLineDash([base * 0.008, base * 0.012]); ctx.lineWidth = Math.max(2, base * 0.006);
      ctx.beginPath();
      tr.forEach(function (q, i) { var s = toScreen(curMap, q[0], q[1]); if (!s) return; if (i === 0) ctx.moveTo(s[0], s[1]); else ctx.lineTo(s[0], s[1]); });
      ctx.stroke(); ctx.restore();
    }
    var snap = S.snapshot;
    if (snap && snap.quests) {
      var r = Math.max(8, base * 0.022);
      snap.quests.forEach(function (q, idx) {
        if (!q.wp) return;
        var s = toScreen(q.wp.map, q.wp.x, q.wp.y);
        if (s) marker(s[0], s[1], q.complete ? "?" : String(idx + 1), q.complete, r);
      });
    }
  }

  /* ---------------------------------------------------------------- Zonen-Stil */
  function drawZone(p, cw, ch) {
    setTitle(mapName(p.map) || "Karte " + p.map, p);
    var img = mapImage(p.map);
    var aspect = img ? img.naturalWidth / img.naturalHeight : 1.5;
    var mw = cw, mh = cw / aspect;
    if (mh > ch) { mh = ch; mw = ch * aspect; }
    mw *= zoneZoom; mh *= zoneZoom;
    var px = p.x != null ? p.x : 0.5, py = p.y != null ? p.y : 0.5, ox, oy;
    if (zoneZoom === 1) { ox = (cw - mw) / 2; oy = (ch - mh) / 2; }
    else {
      ox = Math.min(0, Math.max(cw - mw, cw / 2 - px * mw));
      oy = Math.min(0, Math.max(ch - mh, ch / 2 - py * mh));
      if (mw < cw) ox = (cw - mw) / 2;
      if (mh < ch) oy = (ch - mh) / 2;
    }
    if (img) { ctx.imageSmoothingQuality = "high"; ctx.drawImage(img, ox, oy, mw, mh); hint.hidden = true; }
    else {
      parchment(ox, oy, mw, mh);
      hint.innerHTML = "Kartenbild kommt automatisch – oder im Spiel <b>/xew karte</b>.";
      hint.hidden = false;
    }
    overlays(function (map, x, y) { return map === p.map ? [ox + x * mw, oy + y * mh] : null; }, p.map, Math.min(cw, ch));
    if (p.x != null) arrow(ox + p.x * mw, oy + p.y * mh, p.facing, Math.max(10, Math.min(cw, ch) * 0.035));
  }

  /* ---------------------------------------------------------------- Nahtlos (OpenMap-Stil) */
  // Kartenpunkt (0..1) einer Zone -> Weltkoordinate -> Punkt (0..1) auf dem Kontinent.
  // WoW: Karten-y läuft entlang Welt-x, Karten-x entlang Welt-y. b = [Kontinent, ax, ay, bx, by].
  function toCont(b, c, x, y) {
    var wx = b[1] + (b[3] - b[1]) * y, wy = b[2] + (b[4] - b[2]) * x;
    return [(wy - c[2]) / (c[4] - c[2]), (wx - c[1]) / (c[3] - c[1])];
  }

  function drawSeamless(p, cw, ch) {
    var B = bounds(), b = B[p.map];
    var contId = b ? b[0] : null, c = contId != null ? B[contId] : null;
    if (!b || !c || contId === p.map) return false;
    var cimg = mapImage(contId);
    view.aspect = cimg ? cimg.naturalWidth / cimg.naturalHeight : 1.5;
    if (view.cont !== contId) { view.cont = contId; view.scale = 0; view.follow = true; }
    var me = p.x != null ? toCont(b, c, p.x, p.y) : toCont(b, c, 0.5, 0.5);
    var zr = [toCont(b, c, 0, 0), toCont(b, c, 1, 1)];
    if (!view.scale) {
      // Start: aktuelle Zone füllt die Ansicht
      var zw = Math.abs(zr[1][0] - zr[0][0]) || 0.2, zh = Math.abs(zr[1][1] - zr[0][1]) || 0.2;
      view.scale = Math.max(minScale(), Math.min(cw / zw, ch / (zh / view.aspect)));
    }
    if (view.follow) { view.cx = me[0]; view.cy = me[1]; }
    var sx = view.scale, sy = view.scale / view.aspect;   // Bildschirmpixel je Kontinent-Einheit
    var ox = cw / 2 - view.cx * sx, oy = ch / 2 - view.cy * sy;
    var W = sx, H = sy;   // Kontinent auf dem Bildschirm

    ctx.fillStyle = "#0d2230"; ctx.fillRect(0, 0, cw, ch);   // Meer
    ctx.imageSmoothingQuality = "high";
    if (cimg) ctx.drawImage(cimg, ox, oy, W, H); else parchment(ox, oy, W, H);

    // Zonen: erst die anderen, dann die eigene obenauf (Ränder der Zonenbilder überlappen sich)
    var ids = Object.keys(B).map(Number).filter(function (id) { return id !== contId && B[id][0] === contId; });
    ids.sort(function (a, z) { return (a === p.map) - (z === p.map); });
    var missing = 0;
    ids.forEach(function (id) {
      var zb = B[id], img = mapImage(id);
      if (!img) { missing++; return; }
      var a = toCont(zb, c, 0, 0), e = toCont(zb, c, 1, 1);
      var x0 = ox + Math.min(a[0], e[0]) * W, y0 = oy + Math.min(a[1], e[1]) * H;
      var w = Math.abs(e[0] - a[0]) * W, h = Math.abs(e[1] - a[1]) * H;
      if (x0 > cw || y0 > ch || x0 + w < 0 || y0 + h < 0) return;
      ctx.save();
      ctx.globalAlpha = id === p.map ? 1 : 0.92;
      ctx.drawImage(img, x0, y0, w, h);
      ctx.restore();
    });

    var zoneName = mapName(p.map) || "Karte " + p.map, contName = mapName(contId);
    setTitle(contName ? zoneName + " · " + contName : zoneName, p);
    function toScreen(map, x, y) {
      var mb = B[map];
      if (!mb || mb[0] !== contId) return null;
      var q = toCont(mb, c, x, y);
      return [ox + q[0] * W, oy + q[1] * H];
    }
    overlays(toScreen, p.map, Math.min(cw, ch));
    if (p.x != null) arrow(ox + me[0] * W, oy + me[1] * H, p.facing, Math.max(10, Math.min(cw, ch) * 0.035));

    followBtn.classList.toggle("active", view.follow);
    if (!cimg || !mapImage(p.map)) {
      hint.innerHTML = "Karten fehlen noch – im Spiel <b>/xew kontinent</b> überträgt alle Zonen.";
      hint.hidden = false;
    } else hint.hidden = true;
    return true;
  }

  var imgKeyCache = { ref: null, key: "" };
  function imgKey() {
    if (imgKeyCache.ref !== S.images) { imgKeyCache.ref = S.images; imgKeyCache.key = JSON.stringify(S.images); }
    return imgKeyCache.key;
  }

  /* ---------------------------------------------------------------- OpenMap-Karte (abfotografierte Kacheln) */
  // Raum: OpenMaps nahtlose Welt, u/v = 0..1. Bildschirm: 1 u = scale px, 1 v = scale / ratio px.
  function drawOpenMap(p, cw, ch) {
    var om = S.live && S.live.om;
    if (!om || !om.ratio || !om.zones) return false;
    var z = om.zones[p.map];
    if (!z) return false;
    var tiles = Object.keys(om.tiles || {});
    if (!tiles.length) return false;
    var ratio = om.ratio;
    view.aspect = ratio;
    if (view.cont !== "om") { view.cont = "om"; view.scale = 0; view.follow = true; }
    var me = p.x != null ? [z[0] + (z[2] - z[0]) * p.x, z[1] + (z[3] - z[1]) * p.y] : [(z[0] + z[2]) / 2, (z[1] + z[3]) / 2];
    if (!view.scale) {
      var zw = Math.abs(z[2] - z[0]) || 0.05, zh = Math.abs(z[3] - z[1]) || 0.05;
      view.scale = Math.min(cw / zw, ch * ratio / zh);
    }
    if (view.follow) { view.cx = me[0]; view.cy = me[1]; }
    var sx = view.scale, sy = view.scale / ratio;
    var ox = cw / 2 - view.cx * sx, oy = ch / 2 - view.cy * sy;
    ctx.fillStyle = "#1d2a33"; ctx.fillRect(0, 0, cw, ch);
    ctx.imageSmoothingQuality = "high";
    var missing = 0;
    tiles.forEach(function (k) {
      var r = om.tiles[k], img = image(X.imageUrl("om-" + k));
      var x0 = ox + r[0] * sx, y0 = oy + r[1] * sy, w = (r[2] - r[0]) * sx, h = (r[3] - r[1]) * sy;
      if (x0 > cw || y0 > ch || x0 + w < 0 || y0 + h < 0) return;
      if (img) ctx.drawImage(img, x0, y0, w, h); else missing++;
    });
    var zoneName = mapName(p.map) || "Karte " + p.map;
    setTitle(zoneName + " · OpenMap", p);
    function toScreen(map, x, y) {
      var r = om.zones[map];
      if (!r) return null;
      return [ox + (r[0] + (r[2] - r[0]) * x) * sx, oy + (r[1] + (r[3] - r[1]) * y) * sy];
    }
    overlays(toScreen, p.map, Math.min(cw, ch));
    if (p.x != null) arrow(ox + me[0] * sx, oy + me[1] * sy, p.facing, Math.max(10, Math.min(cw, ch) * 0.035));
    followBtn.classList.toggle("active", view.follow);
    hint.hidden = true;
    return true;
  }

  /* ---------------------------------------------------------------- Zeichnen */
  var lastDraw = "";
  function draw() {
    var dpr = window.devicePixelRatio || 1, cw = wrap.clientWidth, ch = wrap.clientHeight;
    var p = pos(), seam = seamless();
    var key = [cw, ch, seam, zoneZoom, view.scale, view.cx, view.cy, view.follow, p && p.map, p && p.x, p && p.y, p && p.facing,
      imgKey(), S.snapshotTime, S.live && S.live.v, styleKey()].join("|");
    if (key === lastDraw) return;
    lastDraw = key;
    if (canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(ch * dpr)) {
      canvas.width = Math.round(cw * dpr); canvas.height = Math.round(ch * dpr);
      canvas.style.width = cw + "px"; canvas.style.height = ch + "px";
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cw, ch);
    if (!p) {
      title.innerHTML = '<span class="ttl">Karte</span>';
      hint.innerHTML = S.connected ? "Keine Position – WoW starten." : "Begleit-App starten.";
      hint.hidden = false;
      zoneBtns.concat(seamBtns).forEach(function (b) { b.hidden = true; });
      return;
    }
    addTrail(p);
    var st = styleKey(), drewSeam = false;
    if (st === "om") {
      drewSeam = drawOpenMap(p, cw, ch);
      if (!drewSeam) {
        drewSeam = drawSeamless(p, cw, ch);
        if (!drewSeam) drawZone(p, cw, ch);
        hint.innerHTML = "OpenMap-Karte fehlt noch – im Spiel <b>/xew openmap</b>.";
        hint.hidden = false;
      }
    } else {
      drewSeam = seam && drawSeamless(p, cw, ch);
      if (!drewSeam) drawZone(p, cw, ch);
    }
    zoneBtns.forEach(function (b) { b.hidden = drewSeam; });
    seamBtns.forEach(function (b) { b.hidden = !drewSeam; });
  }

  function loop() { try { draw(); } catch (e) { console.error(e); } requestAnimationFrame(loop); }
  window.XewApp = { applySettings: function () { X.setScale(X.setting("uiScale", 100)); lastDraw = ""; } };
  X.start({ live: 100, images: true });
  loop();
})();
