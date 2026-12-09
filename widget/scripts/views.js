/* Ascandir - WoW Forever - Xeneon Edge: Ansichten (Karte, Charakter, Talente, Taschen, Quests) */
(function () {
  "use strict";
  var D = window.XewData;
  var S = D.store;

  function el(tag, cls, html) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html != null) e.innerHTML = html;
    return e;
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }
  function fmtNum(n) {
    if (n == null) return "–";
    return Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  }
  function money(copper) {
    copper = Math.max(0, Math.floor(copper || 0));
    var g = Math.floor(copper / 10000), s = Math.floor(copper / 100) % 100, c = copper % 100;
    var out = "";
    if (g) out += '<span class="coin gold">' + fmtNum(g) + "</span>";
    if (g || s) out += '<span class="coin silver">' + s + "</span>";
    out += '<span class="coin copper">' + c + "</span>";
    return '<span class="money">' + out + "</span>";
  }
  function qColor(q) { return D.QUALITY[q == null ? 1 : q] || "#fff"; }
  function initials(name) {
    return esc((name || "?").split(/\s+/).map(function (w) { return w.charAt(0); }).join("").slice(0, 2));
  }

  // Icon-Kachel: echtes Spiel-Icon (per /xew bilder übertragen) oder Platzhalter
  function iconHtml(fileID, name, extraCls) {
    var url = D.iconUrl(fileID);
    if (url) return '<img class="icon ' + (extraCls || "") + '" src="' + url + '" alt="" draggable="false" />';
    return '<div class="icon placeholder ' + (extraCls || "") + '">' + initials(name) + "</div>";
  }

  /* ------------------------------------------------------------------ Tooltip */
  var tipTimer = null;
  function showTooltip(html, anchor) {
    var tip = document.getElementById("tooltip");
    tip.innerHTML = html;
    tip.hidden = false;
    var r = anchor.getBoundingClientRect();
    var tw = tip.offsetWidth, th = tip.offsetHeight;
    var x = r.right + 8, y = r.top;
    if (x + tw > innerWidth - 4) x = r.left - tw - 8;
    if (x < 4) x = 4;
    if (y + th > innerHeight - 4) y = innerHeight - th - 4;
    tip.style.left = x + "px";
    tip.style.top = Math.max(4, y) + "px";
    clearTimeout(tipTimer);
    tipTimer = setTimeout(hideTooltip, 5000);
  }
  function hideTooltip() {
    document.getElementById("tooltip").hidden = true;
  }
  document.addEventListener("pointerdown", function (e) {
    if (!e.target.closest || !e.target.closest("[data-tip]")) hideTooltip();
  });

  function itemTooltip(it, slotName) {
    var h = '<div class="tt-title" style="color:' + qColor(it.q) + '">' + esc(it.name || "Unbekannt") + "</div>";
    if (it.bound) h += '<div class="tt-line">Seelengebunden</div>';
    if (slotName || it.subType) {
      h += '<div class="tt-row"><span>' + esc(slotName || "") + "</span><span>" + esc(it.subType || "") + "</span></div>";
    }
    if (it.ilvl) h += '<div class="tt-line tt-gold">Gegenstandsstufe ' + it.ilvl + "</div>";
    if (it.dur) h += '<div class="tt-line">Haltbarkeit ' + it.dur[0] + " / " + it.dur[1] + "</div>";
    if (it.count > 1) h += '<div class="tt-line">Anzahl: ' + it.count + "</div>";
    return h;
  }

  /* ------------------------------------------------------------------ Karte */
  var mapView = (function () {
    var root, canvas, ctx, title, coords, hint, zoomBtns, zoom = 1, imgCache = {}, focus = null, raf = null;

    function build(container) {
      root = el("div", "map-view");
      var top = el("div", "map-head");
      title = el("div", "map-title", "Karte");
      coords = el("div", "map-coords", "");
      top.appendChild(title);
      top.appendChild(coords);
      root.appendChild(top);
      var wrap = el("div", "map-canvas-wrap");
      canvas = el("canvas", "map-canvas");
      wrap.appendChild(canvas);
      hint = el("div", "map-hint", "");
      wrap.appendChild(hint);
      zoomBtns = el("div", "map-zoom");
      [1, 2, 4].forEach(function (z) {
        var b = el("button", "wow-btn small" + (z === zoom ? " active" : ""), z === 1 ? "Zone" : z + "×");
        b.addEventListener("click", function () {
          zoom = z;
          Array.prototype.forEach.call(zoomBtns.children, function (c) { c.classList.remove("active"); });
          b.classList.add("active");
        });
        zoomBtns.appendChild(b);
      });
      wrap.appendChild(zoomBtns);
      root.appendChild(wrap);
      ctx = canvas.getContext("2d");
      container.appendChild(root);
      if (!raf) loop();
    }

    function getImage(url) {
      if (!url) return null;
      var c = imgCache[url];
      if (!c) {
        c = imgCache[url] = new Image();
        c.src = url;
      }
      return c.complete && c.naturalWidth ? c : null;
    }

    function position() {
      var l = S.live, s = S.snapshot;
      if (l && l.map != null) return { map: l.map, x: l.x, y: l.y, facing: l.facing, live: true };
      if (s && s.pos && s.pos.map) return { map: s.pos.map, x: s.pos.x, y: s.pos.y, facing: s.pos.facing, live: false };
      return null;
    }

    function mapName(id) {
      var s = S.snapshot;
      if (!s) return null;
      if (s.mapNames && s.mapNames[id]) return s.mapNames[id];
      if (s.pos && s.pos.map === id) return s.pos.name;
      return null;
    }

    function drawArrow(x, y, facing, size) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(-(facing || 0));
      ctx.beginPath();
      ctx.moveTo(0, -size);
      ctx.lineTo(size * 0.62, size * 0.75);
      ctx.lineTo(0, size * 0.38);
      ctx.lineTo(-size * 0.62, size * 0.75);
      ctx.closePath();
      ctx.fillStyle = "#ffd100";
      ctx.strokeStyle = "#1a1000";
      ctx.lineWidth = Math.max(1.5, size * 0.12);
      ctx.shadowColor = "rgba(0,0,0,.8)";
      ctx.shadowBlur = size * 0.4;
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    function drawQuestMarker(x, y, label, done, highlight, r) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = highlight ? "rgba(255,209,0,.95)" : "rgba(20,14,4,.85)";
      ctx.fill();
      ctx.lineWidth = Math.max(1.5, r * 0.16);
      ctx.strokeStyle = done ? "#ffd100" : "#e8c060";
      ctx.stroke();
      ctx.fillStyle = highlight ? "#1a1000" : (done ? "#ffd100" : "#fff");
      ctx.font = "bold " + Math.round(r * 1.25) + "px Georgia, serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(label, x, y + r * 0.05);
      ctx.restore();
    }

    function render() {
      if (!root || !root.isConnected) return;
      var wrap = canvas.parentNode;
      var dpr = window.devicePixelRatio || 1;
      var cw = wrap.clientWidth, ch = wrap.clientHeight;
      if (canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(ch * dpr)) {
        canvas.width = Math.round(cw * dpr);
        canvas.height = Math.round(ch * dpr);
        canvas.style.width = cw + "px";
        canvas.style.height = ch + "px";
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cw, ch);

      var pos = position();
      if (!pos) {
        title.textContent = "Karte";
        coords.textContent = "";
        hint.innerHTML = "Noch keine Position. Starte WoW mit dem Addon.";
        hint.hidden = false;
        return;
      }
      var name = mapName(pos.map) || ("Karte " + pos.map);
      var sub = S.snapshot && S.snapshot.char && S.snapshot.pos && S.snapshot.pos.map === pos.map ? S.snapshot.char.subZone : "";
      title.innerHTML = esc(name) + (sub ? ' <span class="sub">' + esc(sub) + "</span>" : "");
      coords.innerHTML = (pos.x != null ? (pos.x * 100).toFixed(1) + ", " + (pos.y * 100).toFixed(1) : "–") +
        (pos.live ? "" : ' <span class="dim">(gespeichert)</span>');

      var img = getImage(D.imageUrl("map-" + pos.map));
      var aspect = img ? img.naturalWidth / img.naturalHeight : 1.5;
      // Kartenfläche einpassen
      var mw = cw, mh = cw / aspect;
      if (mh > ch) { mh = ch; mw = ch * aspect; }
      mw *= zoom; mh *= zoom;
      var px = pos.x != null ? pos.x : 0.5, py = pos.y != null ? pos.y : 0.5;
      var ox, oy;
      if (zoom === 1) { ox = (cw - mw) / 2; oy = (ch - mh) / 2; }
      else {
        ox = cw / 2 - px * mw; oy = ch / 2 - py * mh;
        ox = Math.min(0, Math.max(cw - mw, ox));
        oy = Math.min(0, Math.max(ch - mh, oy));
        if (mw < cw) ox = (cw - mw) / 2;
        if (mh < ch) oy = (ch - mh) / 2;
      }

      if (img) {
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(img, ox, oy, mw, mh);
        hint.hidden = true;
      } else {
        // Pergament-Platzhalter mit Raster
        var g = ctx.createLinearGradient(ox, oy, ox + mw, oy + mh);
        g.addColorStop(0, "#3b2f1c"); g.addColorStop(1, "#241b0e");
        ctx.fillStyle = g;
        ctx.fillRect(ox, oy, mw, mh);
        ctx.strokeStyle = "rgba(255,220,150,.08)";
        ctx.lineWidth = 1;
        for (var i = 1; i < 10; i++) {
          ctx.beginPath(); ctx.moveTo(ox + mw * i / 10, oy); ctx.lineTo(ox + mw * i / 10, oy + mh); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(ox, oy + mh * i / 10); ctx.lineTo(ox + mw, oy + mh * i / 10); ctx.stroke();
        }
        hint.innerHTML = "Kartenbild fehlt – im Spiel <b>/xew karte</b> eingeben.";
        hint.hidden = false;
      }
      ctx.strokeStyle = "rgba(0,0,0,.6)";
      ctx.lineWidth = 2;
      ctx.strokeRect(ox, oy, mw, mh);

      var base = Math.min(cw, ch);
      // Spur
      var trail = S.trail[pos.map];
      if (trail && trail.length > 1) {
        ctx.save();
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.strokeStyle = "rgba(255,209,0,.45)";
        ctx.setLineDash([base * 0.008, base * 0.012]);
        ctx.lineWidth = Math.max(2, base * 0.006);
        ctx.beginPath();
        trail.forEach(function (p, i) {
          var tx = ox + p[0] * mw, ty = oy + p[1] * mh;
          if (i === 0) ctx.moveTo(tx, ty); else ctx.lineTo(tx, ty);
        });
        ctx.stroke();
        ctx.restore();
      }

      // Quest-Markierungen
      var s = S.snapshot;
      if (s && s.quests) {
        var r = Math.max(8, base * 0.022);
        var shown = {};
        s.quests.forEach(function (q, idx) {
          if (q.wp && q.wp.map === pos.map) {
            shown[q.id] = true;
            drawQuestMarker(ox + q.wp.x * mw, oy + q.wp.y * mh, q.complete ? "?" : String(idx + 1),
              q.complete, focus === q.id, r);
          }
        });
        var pois = s.questPOIs && s.questPOIs[String(pos.map)];
        if (pois) pois.forEach(function (p) {
          if (shown[p.id]) return;
          var qi = -1, qq = null;
          s.quests.forEach(function (q, i) { if (q.id === p.id) { qi = i; qq = q; } });
          drawQuestMarker(ox + p.x * mw, oy + p.y * mh, qq && qq.complete ? "?" : (qi >= 0 ? String(qi + 1) : "!"),
            qq && qq.complete, focus === p.id, r);
        });
      }

      if (pos.x != null) {
        drawArrow(ox + pos.x * mw, oy + pos.y * mh, pos.facing, Math.max(10, base * 0.035) * (zoom > 1 ? 1.15 : 1));
      }
    }

    function loop() {
      try { render(); } catch (e) { console.error(e); }
      raf = requestAnimationFrame(loop);
    }

    return {
      build: build,
      focusQuest: function (id) { focus = focus === id ? null : id; }
    };
  })();

  /* ------------------------------------------------------------------ Charakter */
  var modelHost = el("div", "model3d");
  var modelStatus = el("div", "model-status");
  var charRefs = {};

  function slotEl(entry, slotID) {
    var e = el("div", "slot");
    var it = entry && entry.id ? entry : null;
    if (it) {
      e.innerHTML = iconHtml(it.icon, it.name);
      e.style.setProperty("--q", qColor(it.q));
      e.classList.add("filled", "q" + (it.q || 0));
      if (it.dur && it.dur[1] > 0) {
        var ratio = it.dur[0] / it.dur[1];
        if (ratio <= 0.2) e.classList.add(ratio === 0 ? "broken" : "damaged");
      }
      e.setAttribute("data-tip", "1");
      e.addEventListener("click", function () { showTooltip(itemTooltip(it, D.SLOT_NAMES[slotID]), e); });
    } else {
      var empty = entry && D.iconUrl(entry.emptyIcon);
      e.innerHTML = empty ? '<img class="icon empty" src="' + empty + '" alt="" />' : '<div class="icon placeholder empty"></div>';
      e.title = D.SLOT_NAMES[slotID];
    }
    return e;
  }

  function bar(cls) {
    var b = el("div", "wow-bar " + cls);
    b.innerHTML = '<div class="fill"></div><div class="fill2"></div><div class="txt"></div>';
    return b;
  }

  function setBar(b, frac, text, frac2) {
    b.querySelector(".fill").style.width = (Math.max(0, Math.min(1, frac || 0)) * 100) + "%";
    b.querySelector(".fill2").style.width = (Math.max(0, Math.min(1, frac2 || 0)) * 100) + "%";
    b.querySelector(".txt").textContent = text;
  }

  function statRow(label, value, cls) {
    return '<div class="stat-row"><span class="stat-label">' + esc(label) + '</span><span class="stat-val ' + (cls || "") + '">' + value + "</span></div>";
  }
  function pct(v) { return v == null ? "–" : v.toFixed(2).replace(".", ",") + "%"; }

  function statsHtml(c) {
    var h = '<div class="stat-group"><div class="stat-head">Attribute</div>';
    D.STAT_ORDER.forEach(function (s) {
      var st = c.stats && c.stats[s[0]];
      if (!st) return;
      var cls = (st.plus || 0) > 0 ? "up" : ((st.minus || 0) < 0 ? "down" : "");
      h += statRow(st.label || s[1], fmtNum(st.value), cls);
    });
    h += statRow("Rüstung", fmtNum(c.armor));
    h += "</div>";
    h += '<div class="stat-group"><div class="stat-head">Nahkampf</div>';
    if (c.damage) h += statRow("Schaden", c.damage[0] + " – " + c.damage[1]);
    if (c.attackSpeed) h += statRow("Tempo", c.attackSpeed.toFixed(2).replace(".", ","));
    h += statRow("Angriffskraft", fmtNum(c.attackPower));
    h += statRow("Kritisch", pct(c.crit));
    h += "</div>";
    h += '<div class="stat-group"><div class="stat-head">Zauber &amp; Distanz</div>';
    h += statRow("Zaubermacht", fmtNum(c.spellPower));
    h += statRow("Heilung", fmtNum(c.healing));
    h += statRow("Zauberkrit", pct(c.spellCrit));
    h += statRow("Distanz-AK", fmtNum(c.rangedAttackPower));
    h += "</div>";
    h += '<div class="stat-group"><div class="stat-head">Verteidigung</div>';
    h += statRow("Ausweichen", pct(c.dodge));
    h += statRow("Parieren", pct(c.parry));
    h += statRow("Blocken", pct(c.block));
    h += "</div>";
    if (c.resist) {
      var names = [["Arkan", "#ffffff"], ["Feuer", "#ff5a3c"], ["Natur", "#5cd65c"], ["Frost", "#7fd4ff"], ["Schatten", "#b07cff"]];
      h += '<div class="resists">';
      c.resist.forEach(function (v, i) {
        h += '<div class="resist" style="--rc:' + names[i][1] + '" title="' + names[i][0] + '"><span>' + v + "</span></div>";
      });
      h += "</div>";
    }
    return h;
  }

  var ANIMS = [["Stand", "Stehen"], ["Dance", "Tanzen"], ["EmoteCheer", "Jubeln"], ["Run", "Laufen"], ["Attack1H", "Angriff"], ["SpellCastOmni", "Zaubern"]];
  var APPEAR = [["skin", "Haut"], ["face", "Gesicht"], ["hairStyle", "Frisur"], ["hairColor", "Haarfarbe"], ["facialStyle", "Bart/Details"]];

  function appearanceEditor(onChange) {
    var key = D.charKey();
    var ap = (window.XewApp && XewApp.appearance(key)) || {};
    var box = el("div", "appear-editor");
    box.innerHTML = '<div class="stat-head">Aussehen anpassen</div><div class="dim small">Das Spiel gibt Gesicht und Frisur nicht an Addons weiter. Stell sie hier einmal passend ein.</div>';
    APPEAR.forEach(function (a) {
      var row = el("div", "appear-row");
      var max = XewModel.choiceCount(a[0]) || 20;
      var val = ap[a[0]] || 0;
      row.innerHTML = '<span class="stat-label">' + a[1] + '</span>';
      var minus = el("button", "wow-btn small", "◀");
      var num = el("span", "appear-val", String(val + 1));
      var plus = el("button", "wow-btn small", "▶");
      function set(v) {
        val = (v + max) % max;
        num.textContent = String(val + 1);
        ap[a[0]] = val;
        onChange(key, ap);
      }
      minus.addEventListener("click", function () { set(val - 1); });
      plus.addEventListener("click", function () { set(val + 1); });
      row.appendChild(minus); row.appendChild(num); row.appendChild(plus);
      box.appendChild(row);
    });
    var close = el("button", "wow-btn", "Fertig");
    close.addEventListener("click", function () { box.remove(); });
    box.appendChild(close);
    return box;
  }

  function renderCharacter(container, settings) {
    var s = S.snapshot;
    container.innerHTML = "";
    if (!s || !s.char) { container.appendChild(emptyState()); return; }
    var c = s.char;
    var classColor = D.CLASS_COLORS[c.classFile] || "#ffd100";
    var view = el("div", "char-view");

    // Kopfzeile
    var head = el("div", "char-top");
    var portrait = D.imageUrl("portrait");
    head.innerHTML =
      '<div class="portrait">' + (portrait ? '<img src="' + portrait + '" alt="" />' : '<div class="portrait-ph">' + initials(c.name) + "</div>") +
      '<div class="lvl" data-ref="lvl">' + (c.level || "") + "</div></div>" +
      '<div class="char-ident"><div class="char-name" style="color:' + classColor + '">' + esc(c.name) + "</div>" +
      '<div class="char-sub">Stufe <span data-ref="lvl2">' + c.level + "</span> " + esc(c.race || "") + " " +
      '<span style="color:' + classColor + '">' + esc(c["class"] || "") + "</span></div>" +
      (c.guild ? '<div class="char-guild">&lt;' + esc(c.guild) + "&gt;</div>" : "") + "</div>";
    var bars = el("div", "char-bars");
    charRefs.hp = bar("hp");
    charRefs.power = bar("power");
    charRefs.power.style.setProperty("--pc", D.POWER_COLORS[c.powerToken] || "#0066ff");
    charRefs.xp = bar("xp");
    bars.appendChild(charRefs.hp); bars.appendChild(charRefs.power); bars.appendChild(charRefs.xp);
    head.appendChild(bars);
    var meta = el("div", "char-meta");
    meta.innerHTML = '<div data-ref="money">' + money(c.money) + "</div>" +
      (c.avgItemLevel ? '<div class="dim">Ø Gegenstandsstufe <b class="gold-txt">' + c.avgItemLevel + "</b></div>" : "");
    head.appendChild(meta);
    view.appendChild(head);

    // Charakterfenster: Plätze links/rechts, Modell in der Mitte, Waffen unten
    var body = el("div", "char-body");
    var byslot = {};
    (s.equipment || []).forEach(function (e) { byslot[e.slot] = e; });
    var left = el("div", "slot-col");
    D.SLOT_LAYOUT.left.forEach(function (id) { left.appendChild(slotEl(byslot[id], id)); });
    var right = el("div", "slot-col");
    D.SLOT_LAYOUT.right.forEach(function (id) { right.appendChild(slotEl(byslot[id], id)); });
    var center = el("div", "model-col");
    var modelWrap = el("div", "model-wrap");
    modelWrap.appendChild(modelHost);
    modelWrap.appendChild(modelStatus);
    var tools = el("div", "model-tools");
    ANIMS.forEach(function (a) {
      var b = el("button", "wow-btn small" + (XewModel.state.anim === a[0] ? " active" : ""), a[1]);
      b.addEventListener("click", function () {
        XewModel.setAnimation(a[0]);
        Array.prototype.forEach.call(tools.querySelectorAll(".anim"), function (x) { x.classList.remove("active"); });
        b.classList.add("active");
      });
      b.classList.add("anim");
      tools.appendChild(b);
    });
    var apBtn = el("button", "wow-btn small", "Aussehen");
    apBtn.addEventListener("click", function () {
      var old = center.querySelector(".appear-editor");
      if (old) { old.remove(); return; }
      center.appendChild(appearanceEditor(function (key, ap) { XewApp.saveAppearance(key, ap); }));
    });
    tools.appendChild(apBtn);
    modelWrap.appendChild(tools);
    center.appendChild(modelWrap);
    var bottom = el("div", "slot-row");
    D.SLOT_LAYOUT.bottom.forEach(function (id) { bottom.appendChild(slotEl(byslot[id], id)); });
    center.appendChild(bottom);
    body.appendChild(left);
    body.appendChild(center);
    body.appendChild(right);
    var stats = el("div", "stats-panel", statsHtml(c));
    body.appendChild(stats);
    view.appendChild(body);
    container.appendChild(view);

    charRefs.money = view.querySelector('[data-ref="money"]');
    updateCharacterLive();

    if (settings.showModel) {
      modelHost.style.display = "";
      requestAnimationFrame(function () {
        XewModel.show(modelHost, s, XewApp.appearance(D.charKey()), function (msg) {
          modelStatus.textContent = msg || "";
          modelStatus.hidden = !msg;
        });
      });
    } else {
      XewModel.destroy();
      modelHost.style.display = "none";
      modelStatus.textContent = "3D-Charakter ist in den Widget-Einstellungen ausgeschaltet.";
      modelStatus.hidden = false;
    }
  }

  function updateCharacterLive() {
    var s = S.snapshot, l = S.live;
    if (!s || !s.char || !charRefs.hp || !charRefs.hp.isConnected) return;
    var c = s.char;
    var hpPct = l && l.hp != null ? l.hp / 100 : 1;
    var pwPct = l && l.power != null ? l.power / 100 : 1;
    setBar(charRefs.hp, hpPct, fmtNum((c.hpMax || 0) * hpPct) + " / " + fmtNum(c.hpMax));
    setBar(charRefs.power, pwPct, fmtNum((c.powerMax || 0) * pwPct) + " / " + fmtNum(c.powerMax));
    var level = (l && l.level) || c.level;
    var maxLevel = c.maxLevel || 60;
    if (level >= maxLevel) {
      setBar(charRefs.xp, 1, "Höchststufe");
    } else {
      var xpFrac = l && l.xp != null ? l.xp : (c.xpMax ? c.xp / c.xpMax : 0);
      var restFrac = c.xpMax && c.rested ? Math.min(1, xpFrac + c.rested / c.xpMax) : 0;
      setBar(charRefs.xp, xpFrac, "EP " + (xpFrac * 100).toFixed(1).replace(".", ",") + "%" + (c.rested ? " (erholt)" : ""), restFrac);
    }
    if (l && charRefs.money && l.money != null) charRefs.money.innerHTML = money(l.money);
  }

  /* ------------------------------------------------------------------ Talente */
  function renderTalents(container) {
    var s = S.snapshot;
    container.innerHTML = "";
    if (!s || !s.talents || !s.talents.trees || !s.talents.trees.length) { container.appendChild(emptyState("Keine Talentdaten.")); return; }
    var c = s.char || {};
    var view = el("div", "talent-view");
    var trees = el("div", "talent-trees");
    var maxTier = 0;
    s.talents.trees.forEach(function (t) { maxTier = Math.max(maxTier, t.tiers || 0); });
    maxTier = Math.max(maxTier, 7);

    s.talents.trees.forEach(function (tree, ti) {
      var col = el("div", "talent-tree");
      var bg = D.imageUrl("talentbg-" + (c.classID || 0) + "-" + (ti + 1));
      if (bg) col.style.backgroundImage = "url('" + bg + "')";
      var head = el("div", "tree-head");
      head.innerHTML = iconHtml(tree.icon, tree.name, "tree-icon") + '<span class="tree-name">' + esc(tree.name) + '</span><span class="tree-points">' + (tree.spent || 0) + "</span>";
      col.appendChild(head);
      var grid = el("div", "tree-grid");
      grid.style.setProperty("--tiers", maxTier);
      var byPos = {};
      tree.talents.forEach(function (t) { byPos[t.tier + ":" + t.col] = t; });

      // Pfeile für Voraussetzungen
      tree.talents.forEach(function (t) {
        if (!t.req) return;
        var src = byPos[t.req[0] + ":" + t.req[1]] || {};
        var a = el("div", "talent-arrow" + ((t.rank > 0 || (src.max && src.rank === src.max)) ? " lit" : ""));
        var fromTier = t.req[0], fromCol = t.req[1];
        if (fromCol === t.col) {
          a.classList.add("v");
          a.style.gridColumn = String(t.col);
          a.style.gridRow = fromTier + " / " + (t.tier + 1);
        } else {
          a.classList.add("h");
          a.style.gridRow = String(t.tier);
          a.style.gridColumn = Math.min(fromCol, t.col) + " / " + (Math.max(fromCol, t.col) + 1);
        }
        grid.appendChild(a);
      });

      tree.talents.forEach(function (t) {
        var node = el("div", "talent");
        node.style.gridRow = String(t.tier);
        node.style.gridColumn = String(t.col);
        var state = t.rank >= t.max ? "maxed" : (t.rank > 0 ? "partial" : "none");
        node.classList.add(state);
        node.innerHTML = iconHtml(t.icon, t.name) + '<span class="rank">' + t.rank + "/" + t.max + "</span>";
        node.setAttribute("data-tip", "1");
        node.addEventListener("click", function () {
          showTooltip('<div class="tt-title">' + esc(t.name) + '</div><div class="tt-line">Rang ' + t.rank + "/" + t.max + "</div>" +
            '<div class="tt-line dim">' + esc(tree.name) + ", Reihe " + t.tier + "</div>", node);
        });
        grid.appendChild(node);
      });
      col.appendChild(grid);
      trees.appendChild(col);
    });
    view.appendChild(trees);
    var foot = el("div", "talent-foot");
    var spent = s.talents.trees.map(function (t) { return t.spent || 0; }).join(" / ");
    foot.innerHTML = '<span class="gold-txt">Verteilung: ' + spent + "</span>" +
      (s.talents.unspent ? '<span>Verfügbare Talentpunkte: <b class="green-txt">' + s.talents.unspent + "</b></span>" : "");
    view.appendChild(foot);
    container.appendChild(view);
  }

  /* ------------------------------------------------------------------ Taschen */
  var bagMode = "bags";
  function renderBags(container) {
    var s = S.snapshot;
    container.innerHTML = "";
    if (!s || !s.bags) { container.appendChild(emptyState()); return; }
    var view = el("div", "bag-view");
    var head = el("div", "bag-head");
    var source = bagMode === "bank" && s.bank ? s.bank.bags : s.bags;
    var total = 0, free = 0;
    source.forEach(function (b) { if (!b.keyring) { total += b.size; free += b.free; } });
    var left = el("div", "bag-title");
    left.innerHTML = '<span class="gold-txt">' + (bagMode === "bank" ? "Bank" : "Taschen") + '</span> <span class="dim">' + (total - free) + "/" + total + " belegt</span>";
    head.appendChild(left);
    var bagIcons = el("div", "bag-icons");
    source.forEach(function (b) {
      var bi = el("div", "bag-icon");
      bi.innerHTML = iconHtml(b.icon, b.name);
      bi.setAttribute("data-tip", "1");
      bi.addEventListener("click", function () {
        showTooltip('<div class="tt-title">' + esc(b.name || "Tasche") + '</div><div class="tt-line">' + b.size + " Plätze, " + b.free + " frei</div>", bi);
      });
      bagIcons.appendChild(bi);
    });
    head.appendChild(bagIcons);
    var right = el("div", "bag-right");
    if (s.bank) {
      var sw = el("button", "wow-btn small", bagMode === "bank" ? "Taschen" : "Bank");
      sw.addEventListener("click", function () { bagMode = bagMode === "bank" ? "bags" : "bank"; renderBags(container); });
      right.appendChild(sw);
    }
    var m = el("div", "", money((S.live && S.live.money != null) ? S.live.money : (s.char && s.char.money)));
    right.appendChild(m);
    head.appendChild(right);
    view.appendChild(head);

    var grid = el("div", "bag-grid");
    source.forEach(function (b) {
      if (b.keyring) return;
      var map = {};
      (b.items || []).forEach(function (it) { map[it.slot] = it; });
      for (var i = 1; i <= b.size; i++) {
        var it = map[i];
        var cell = el("div", "bag-slot");
        if (it) {
          cell.classList.add("filled", "q" + (it.q || 0));
          cell.style.setProperty("--q", qColor(it.q));
          cell.innerHTML = iconHtml(it.icon, it.name) + (it.count > 1 ? '<span class="count">' + it.count + "</span>" : "");
          (function (item, node) {
            node.setAttribute("data-tip", "1");
            node.addEventListener("click", function () { showTooltip(itemTooltip(item), node); });
          })(it, cell);
        }
        grid.appendChild(cell);
      }
    });
    view.appendChild(grid);
    if (bagMode === "bank" && s.bank && s.bank.time) {
      view.appendChild(el("div", "dim small bag-note", "Bankstand vom " + new Date(s.bank.time * 1000).toLocaleString("de-DE")));
    }
    container.appendChild(view);
  }

  /* ------------------------------------------------------------------ Quests */
  var trackedOnly = false;
  function diffColor(qLevel, pLevel) {
    if (!qLevel || !pLevel) return "#ffd100";
    var d = qLevel - pLevel;
    if (d >= 5) return "#ff1a1a";
    if (d >= 3) return "#ff8040";
    if (d >= -2) return "#ffff00";
    var gray = pLevel <= 5 ? 0 : (pLevel <= 39 ? pLevel - Math.floor(pLevel / 10) - 5 : pLevel - Math.floor(pLevel / 5) - 1);
    if (qLevel > gray) return "#40c040";
    return "#808080";
  }

  function renderQuests(container) {
    var s = S.snapshot;
    container.innerHTML = "";
    if (!s || !s.quests) { container.appendChild(emptyState()); return; }
    var view = el("div", "quest-view");
    var head = el("div", "quest-head");
    var pLevel = (S.live && S.live.level) || (s.char && s.char.level);
    head.innerHTML = '<span class="gold-txt">Questlog</span> <span class="dim">' + s.quests.length + "/20</span>";
    var tb = el("button", "wow-btn small" + (trackedOnly ? " active" : ""), "Nur verfolgte");
    tb.addEventListener("click", function () { trackedOnly = !trackedOnly; renderQuests(container); });
    head.appendChild(tb);
    view.appendChild(head);
    var list = el("div", "quest-list");
    var lastHeader = null;
    s.quests.forEach(function (q, idx) {
      if (trackedOnly && !q.tracked) return;
      if (q.header !== lastHeader) {
        lastHeader = q.header;
        list.appendChild(el("div", "quest-zone", esc(q.header || "Sonstiges")));
      }
      var item = el("div", "quest" + (q.complete ? " complete" : ""));
      var objs = (q.objectives || []).map(function (o) {
        var prog = (o.need > 1 && o.have != null) ? '<div class="obj-bar"><div style="width:' + Math.min(100, o.have / o.need * 100) + '%"></div></div>' : "";
        return '<div class="obj' + (o.done ? " done" : "") + '">– ' + esc(o.text || "") + prog + "</div>";
      }).join("");
      item.innerHTML = '<div class="quest-title" style="color:' + diffColor(q.level, pLevel) + '">' +
        '<span class="qnum">' + (idx + 1) + "</span>[" + (q.level || "?") + (q.group ? "+" : "") + "] " + esc(q.title) +
        (q.complete ? ' <span class="green-txt">(Abgeschlossen)</span>' : "") + (q.failed ? ' <span class="red-txt">(Fehlgeschlagen)</span>' : "") +
        (q.tracked ? ' <span class="tracked" title="verfolgt">◆</span>' : "") + "</div>" + objs;
      item.addEventListener("click", function () {
        mapView.focusQuest(q.id);
        item.classList.toggle("focus");
      });
      list.appendChild(item);
    });
    view.appendChild(list);
    container.appendChild(view);
  }

  function emptyState(msg) {
    var e = el("div", "empty-state");
    e.innerHTML = '<div class="gold-txt big">' + esc(msg || "Noch keine Charakterdaten") + "</div>" +
      '<div class="dim">Im Spiel <b>/xew sync</b> eingeben. Das speichert die Daten fürs Widget.</div>';
    return e;
  }

  window.XewViews = {
    map: mapView,
    renderCharacter: renderCharacter,
    updateCharacterLive: updateCharacterLive,
    renderTalents: renderTalents,
    renderBags: renderBags,
    renderQuests: renderQuests,
    hideTooltip: hideTooltip
  };
})();
