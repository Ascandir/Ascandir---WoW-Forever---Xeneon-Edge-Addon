/* Ascandir – WoW Forever – Karten-Widget: Zonenkarte mit Live-Position, Laufspur und Quest-Markierungen.
 * Kartenbilder überträgt das Addon automatisch beim ersten Betreten einer Zone (oder mit /xew karte). */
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
  var zoom = 1, trail = {}, imgCache = {};

  [1, 2, 4].forEach(function (z) {
    var b = el("button", "wow-btn" + (z === zoom ? " active" : ""), z === 1 ? "Zone" : z + "×");
    b.addEventListener("click", function () {
      zoom = z;
      Array.prototype.forEach.call(zoomBox.children, function (c) { c.classList.remove("active"); });
      b.classList.add("active");
    });
    zoomBox.appendChild(b);
  });

  function image(url) {
    if (!url) return null;
    var i = imgCache[url];
    if (!i) { i = imgCache[url] = new Image(); i.src = url; }
    return i.complete && i.naturalWidth ? i : null;
  }

  function pos() {
    var l = S.live && S.live.live;
    if (l && l.map != null) return { map: l.map, x: l.x, y: l.y, facing: l.facing, live: true };
    return null;
  }

  function mapName(id) {
    var s = S.snapshot;
    return s && s.mapNames && s.mapNames[id] || null;
  }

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

  var lastDraw = "";
  function draw() {
    var dpr = window.devicePixelRatio || 1, cw = wrap.clientWidth, ch = wrap.clientHeight;
    var p = pos();
    var key = [cw, ch, zoom, p && p.map, p && p.x, p && p.y, p && p.facing, S.images["map-" + (p && p.map)], S.snapshotTime].join("|");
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
      return;
    }
    if (p.x != null) {
      var t = trail[p.map] || (trail[p.map] = []), last = t[t.length - 1];
      if (!last || Math.abs(last[0] - p.x) + Math.abs(last[1] - p.y) > 0.0015) { t.push([p.x, p.y]); if (t.length > 400) t.shift(); }
    }
    var sub = S.snapshot && S.snapshot.char && S.snapshot.char.subZone;
    title.innerHTML = '<span class="ttl">' + esc(mapName(p.map) || "Karte " + p.map) + "</span>" +
      '<span class="right coords">' + (p.x != null ? (p.x * 100).toFixed(1) + ", " + (p.y * 100).toFixed(1) : "–") + "</span>";
    var img = image(X.imageUrl("map-" + p.map));
    var aspect = img ? img.naturalWidth / img.naturalHeight : 1.5;
    var mw = cw, mh = cw / aspect;
    if (mh > ch) { mh = ch; mw = ch * aspect; }
    mw *= zoom; mh *= zoom;
    var px = p.x != null ? p.x : 0.5, py = p.y != null ? p.y : 0.5, ox, oy;
    if (zoom === 1) { ox = (cw - mw) / 2; oy = (ch - mh) / 2; }
    else {
      ox = Math.min(0, Math.max(cw - mw, cw / 2 - px * mw));
      oy = Math.min(0, Math.max(ch - mh, ch / 2 - py * mh));
      if (mw < cw) ox = (cw - mw) / 2;
      if (mh < ch) oy = (ch - mh) / 2;
    }
    if (img) { ctx.imageSmoothingQuality = "high"; ctx.drawImage(img, ox, oy, mw, mh); hint.hidden = true; }
    else {
      var g = ctx.createLinearGradient(ox, oy, ox + mw, oy + mh);
      g.addColorStop(0, "#3b2f1c"); g.addColorStop(1, "#241b0e");
      ctx.fillStyle = g; ctx.fillRect(ox, oy, mw, mh);
      ctx.strokeStyle = "rgba(255,220,150,.08)"; ctx.lineWidth = 1;
      for (var i = 1; i < 10; i++) {
        ctx.beginPath(); ctx.moveTo(ox + mw * i / 10, oy); ctx.lineTo(ox + mw * i / 10, oy + mh); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(ox, oy + mh * i / 10); ctx.lineTo(ox + mw, oy + mh * i / 10); ctx.stroke();
      }
      hint.innerHTML = "Kartenbild kommt automatisch – oder im Spiel <b>/xew karte</b>.";
      hint.hidden = false;
    }
    var base = Math.min(cw, ch);
    var tr = trail[p.map];
    if (tr && tr.length > 1) {
      ctx.save();
      ctx.strokeStyle = "rgba(255,209,0,.45)"; ctx.setLineDash([base * 0.008, base * 0.012]); ctx.lineWidth = Math.max(2, base * 0.006);
      ctx.beginPath();
      tr.forEach(function (q, i) { var tx = ox + q[0] * mw, ty = oy + q[1] * mh; if (i === 0) ctx.moveTo(tx, ty); else ctx.lineTo(tx, ty); });
      ctx.stroke(); ctx.restore();
    }
    var s = S.snapshot;
    if (s && s.quests) {
      var r = Math.max(8, base * 0.022);
      s.quests.forEach(function (q, idx) {
        if (q.wp && q.wp.map === p.map) marker(ox + q.wp.x * mw, oy + q.wp.y * mh, q.complete ? "?" : String(idx + 1), q.complete, r);
      });
    }
    if (p.x != null) arrow(ox + p.x * mw, oy + p.y * mh, p.facing, Math.max(10, base * 0.035));
  }

  function loop() { try { draw(); } catch (e) { console.error(e); } setTimeout(function () { requestAnimationFrame(loop); }, 100); }
  window.XewApp = { applySettings: function () { X.setScale(X.setting("uiScale", 100)); lastDraw = ""; } };
  X.on(function () { lastDraw = lastDraw === "" ? "" : lastDraw; });
  X.start({ live: 300, images: true });
  loop();
})();
