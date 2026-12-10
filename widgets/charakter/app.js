/* Ascandir – WoW Forever – Charakter-Widget: Charakterfenster mit 3D-Modell, Ausrüstung und Reitern
 * (Werte, Ruf, Fertigkeiten, Währungen) wie im Spiel. */
(function () {
  "use strict";
  var X = XEW, S = X.store, el = X.el, esc = X.esc, fmt = X.fmt;

  var LEFT = [1, 2, 3, 15, 5, 4, 19, 9], RIGHT = [10, 6, 7, 8, 11, 12, 13, 14], BOTTOM = [16, 17, 18];
  var SLOT_NAMES = { 1: "Kopf", 2: "Hals", 3: "Schulter", 4: "Hemd", 5: "Brust", 6: "Taille", 7: "Beine", 8: "Füße", 9: "Handgelenk",
    10: "Hände", 11: "Finger", 12: "Finger", 13: "Schmuck", 14: "Schmuck", 15: "Rücken", 16: "Waffenhand", 17: "Schildhand", 18: "Distanz", 19: "Wappenrock" };
  var TABS = [
    { id: "char", label: "Charakter", icon: "inv_shirt_white_01" },
    { id: "stats", label: "Werte", icon: "spell_holy_wordfortitude" },
    { id: "rep", label: "Ruf", icon: "achievement_reputation_01" },
    { id: "skills", label: "Fertigkeiten", icon: "trade_blacksmithing" },
    { id: "money", label: "Währungen", icon: "inv_misc_coin_01" }
  ];
  var STANDING = ["", "Hasserfüllt", "Feindselig", "Unfreundlich", "Neutral", "Freundlich", "Wohlwollend", "Respektvoll", "Ehrfürchtig"];
  var STANDING_COLOR = ["#888", "#cc2222", "#ff0000", "#ee6622", "#ffff00", "#00ff00", "#00ff88", "#00ffcc", "#00ffff"];
  var THRESH = [-42000, -6000, -3000, 0, 3000, 9000, 21000, 42000, 43000];
  var POWER = { 0: "Mana", 1: "Wut", 2: "Fokus", 3: "Energie", 6: "Runenmacht" };

  var tab = "stats", wide = true;
  // Einstellung "charModus": ohne 3D-Modell (Standard, schont iCUE), mit 3D-Modell oder nur Werte
  function modeKey() {
    var v = String(X.setting("charModus", "Ohne 3D-Modell"));
    return v === "Mit 3D-Modell" ? "model" : (v === "Nur Werte" ? "stats" : "gear");
  }
  var mode = modeKey();
  var app = document.getElementById("app");
  var dom = {};

  /* ------------------------------------------------------------ Daten zusammenführen */
  function equipment() {
    var l = S.live, s = S.snapshot, out = {};
    var snap = {};
    (s && s.equipment || []).forEach(function (e) { snap[e.slot] = e; });
    for (var i = 1; i <= 19; i++) {
      var le = l && l.equip ? l.equip[i] : undefined;
      if (le !== undefined) out[i] = le ? { id: le.id, q: le.q, dur: le.dur, invType: snap[i] && snap[i].id === le.id ? snap[i].invType : null } : null;
      else if (snap[i] && snap[i].id) out[i] = { id: snap[i].id, q: snap[i].q, dur: snap[i].dur ? Math.round(snap[i].dur[0] / snap[i].dur[1] * 100) : -1, invType: snap[i].invType };
      else out[i] = null;
    }
    return out;
  }
  function stat(i) {
    var l = S.live;
    if (l && l.stats && l.stats[i] != null) return l.stats[i];
    return null;
  }
  function ident() {
    var l = S.live, c = S.snapshot && S.snapshot.char;
    var race = l && l.ident && l.ident.race || c && c.raceID || 1;
    var sex = l && l.ident && l.ident.sex || c && c.sex || 2;
    return { race: race, sex: sex };
  }

  /* ------------------------------------------------------------ Aufbau */
  function build() {
    app.innerHTML = "";
    var frame = el("div", "frame char-frame");
    dom.title = el("div", "titlebar", "");
    frame.appendChild(dom.title);
    var body = el("div", "char-body");
    // Ausrüstung + Modell
    var doll = el("div", "doll");
    dom.sub = el("div", "doll-sub", "");
    doll.appendChild(dom.sub);
    var mid = el("div", "doll-mid");
    dom.left = el("div", "slot-col");
    dom.right = el("div", "slot-col");
    var center = el("div", "model-col");
    if (mode === "model") {
      dom.model = el("div", "model3d");
      dom.modelMsg = el("div", "model-msg");
      dom.tools = el("div", "model-tools");
      center.appendChild(dom.model);
      center.appendChild(dom.modelMsg);
      center.appendChild(dom.tools);
    } else {
      doll.classList.add("no-model");
    }
    mid.appendChild(dom.left); mid.appendChild(center); mid.appendChild(dom.right);
    doll.appendChild(mid);
    dom.bottom = el("div", "slot-row");
    doll.appendChild(dom.bottom);
    body.appendChild(doll);
    dom.doll = doll;
    // Infobereich mit Reitern
    dom.info = el("div", "info scroll");
    body.appendChild(dom.info);
    dom.tabs = el("div", "side-tabs");
    body.appendChild(dom.tabs);
    frame.appendChild(body);
    app.appendChild(frame);
    if (mode === "model") { XewModel.enableDrag(center); buildTools(); }
    layout();
  }

  function buildTools() {
    [["Stand", "Stehen"], ["Dance", "Tanzen"], ["EmoteCheer", "Jubeln"], ["Attack1H", "Angriff"]].forEach(function (a) {
      var b = el("button", "wow-btn" + (XewModel.state.anim === a[0] ? " active" : ""), a[1]);
      b.addEventListener("click", function () {
        XewModel.setAnimation(a[0]);
        Array.prototype.forEach.call(dom.tools.querySelectorAll(".anim"), function (x) { x.classList.remove("active"); });
        b.classList.add("active");
      });
      b.classList.add("anim");
      dom.tools.appendChild(b);
    });
    var ap = el("button", "wow-btn", "Aussehen");
    ap.addEventListener("click", toggleAppearance);
    dom.tools.appendChild(ap);
  }

  function layout() {
    wide = mode === "stats" || innerWidth / Math.max(1, innerHeight) >= (mode === "model" ? 1.3 : 1.0);
    document.body.classList.toggle("narrow", !wide);
    if (wide && tab === "char") tab = "stats";
    renderTabs();
    showTab();
  }

  function renderTabs() {
    dom.tabs.innerHTML = "";
    TABS.forEach(function (t) {
      if (wide && t.id === "char") return;
      var b = el("button", "side-tab" + (t.id === tab ? " active" : ""));
      b.title = t.label;
      b.innerHTML = '<img src="' + X.BASE + "/zamicon/" + t.icon + '" alt="" onerror="this.outerHTML=\'<span>' + t.label.charAt(0) + '</span>\'" />';
      b.addEventListener("click", function () { tab = t.id; X.hideTooltip(); renderTabs(); showTab(); });
      dom.tabs.appendChild(b);
    });
  }

  function showTab() {
    var showDoll = mode !== "stats" && (wide || tab === "char");
    dom.doll.style.display = showDoll ? "" : "none";
    dom.info.style.display = tab === "char" ? "none" : "";
    renderAll();
  }

  /* ------------------------------------------------------------ Ausrüstung */
  function slotEl(id, e) {
    var d = el("div", "slot");
    if (e && e.id) {
      var it = X.item(e.id);
      d.classList.add("filled", "q" + (e.q || 0));
      d.style.setProperty("--q", X.qColor(e.q));
      d.innerHTML = X.iconImg(e.id, it.name) + (it.ilvl ? '<span class="ilvl">' + it.ilvl + "</span>" : "");
      if (e.dur != null && e.dur >= 0 && e.dur <= 20) d.classList.add(e.dur === 0 ? "broken" : "damaged");
      d.setAttribute("data-tip", "1");
      d.addEventListener("click", function () {
        X.tooltip(X.itemTooltip(e.id, e.q, e.dur >= 0 ? '<div class="tt-line">Haltbarkeit ' + e.dur + "%</div>" : ""), d);
      });
    } else {
      d.innerHTML = '<div class="empty-lbl">' + SLOT_NAMES[id] + "</div>";
    }
    return d;
  }

  var lastGearKey = "";
  function renderDoll() {
    var eq = equipment();
    var c = X.character();
    dom.sub.innerHTML = '<span class="gold-txt">Stufe ' + (c.level || "?") + '</span> <span style="color:' + c.color + '">' + esc(c.className || "") + "</span>";
    var key = JSON.stringify(eq) + "|" + Object.keys(S.live && S.live.equip ? {} : {}).length;
    var html = function (list, box) {
      box.innerHTML = "";
      list.forEach(function (id) { box.appendChild(slotEl(id, eq[id])); });
    };
    html(LEFT, dom.left); html(RIGHT, dom.right); html(BOTTOM, dom.bottom);
    // 3D-Modell nur neu aufbauen, wenn sich Ausrüstung/Rasse ändert
    var gear = [];
    for (var i = 1; i <= 19; i++) if (eq[i] && eq[i].id) gear.push({ slot: i, id: eq[i].id, invType: eq[i].invType });
    var idn = ident();
    if (mode === "model" && (S.snapshot || (S.live && S.live.ident && S.live.ident.race))) {
      XewModel.show(dom.model, idn, gear, appearance(), function (msg) { dom.modelMsg.textContent = msg || ""; dom.modelMsg.hidden = !msg; });
    }
  }

  /* ------------------------------------------------------------ Reiter */
  function kv(k, v, cls) { return '<div class="kv"><span class="k">' + esc(k) + '</span><span class="v ' + (cls || "") + '">' + v + "</span></div>"; }
  function pct(v) { return v == null ? "–" : (v / 100).toFixed(2).replace(".", ",") + "%"; }

  function renderStats() {
    var s = S.snapshot && S.snapshot.char || {};
    var h = '<div class="sec-head">Allgemein</div>';
    h += kv("Leben", fmt(stat(17) != null ? stat(17) : s.hpMax));
    var pt = stat(28) != null ? stat(28) : s.powerType;
    h += kv((POWER[pt] || "Ressource") + ":", fmt(stat(18) != null ? stat(18) : s.powerMax));
    var avg = stat(24);
    h += kv("Gegenstandsstufe", avg != null ? (avg / 10).toFixed(1).replace(".", ",") : (s.avgItemLevel || "–"));
    h += '<div class="sec-head">Primärattribute</div>';
    ["Stärke", "Beweglichkeit", "Ausdauer", "Intelligenz", "Willenskraft"].forEach(function (n, i) {
      var v = stat(i + 1), plus = stat(29 + i), minus = stat(34 + i);
      h += kv(n, fmt(v), plus > 0 ? "up" : (minus > 0 ? "down" : ""));
    });
    h += '<div class="sec-head">Waffen</div>';
    if (stat(25) != null) h += kv("Waffenhand", fmt(stat(25)) + "–" + fmt(stat(26)));
    if (stat(27)) h += kv("Tempo", (stat(27) / 100).toFixed(2).replace(".", ","));
    h += kv("Angriffskraft", fmt(stat(7)));
    h += kv("Kritische Trefferchance", pct(stat(9)));
    h += '<div class="sec-head">Distanz</div>';
    h += kv("Angriffskraft", fmt(stat(8)));
    h += kv("Kritische Trefferchance", pct(stat(11)));
    h += '<div class="sec-head">Zauber</div>';
    h += kv("Zaubermacht", fmt(stat(15)));
    h += kv("Heilung", fmt(stat(16)));
    h += kv("Kritische Trefferchance", pct(stat(10)));
    h += '<div class="sec-head">Verteidigung</div>';
    h += kv("Rüstung", fmt(stat(6)));
    h += kv("Ausweichen", pct(stat(12)));
    h += kv("Parieren", pct(stat(13)));
    h += kv("Blocken", pct(stat(14)));
    h += '<div class="sec-head">Widerstände</div>';
    [["Arkan", "#ffffff"], ["Feuer", "#ff5a3c"], ["Natur", "#5cd65c"], ["Frost", "#7fd4ff"], ["Schatten", "#b07cff"]].forEach(function (r, i) {
      h += kv(r[0], '<span style="color:' + r[1] + '">' + fmt(stat(19 + i)) + "</span>");
    });
    dom.info.innerHTML = h;
  }

  function repData() {
    var s = S.snapshot, l = S.live;
    var list = (s && s.reputation) || [];
    return list.map(function (r) {
      var o = { name: r.name, desc: r.desc, header: r.header, child: r.child, standing: r.standing, min: r.min, max: r.max, value: r.value, id: r.id, hasRep: r.hasRep };
      var lv = l && l.rep && r.id != null ? l.rep[r.id] : null;
      if (lv) {
        o.value = lv[0]; o.standing = lv[1] || o.standing;
        var st = o.standing || 4;
        o.min = THRESH[st - 1]; o.max = THRESH[st];
      }
      return o;
    });
  }

  function renderRep() {
    var list = repData();
    if (!list.length) { dom.info.innerHTML = empty("Noch keine Rufdaten"); return; }
    dom.info.innerHTML = "";
    list.forEach(function (r) {
      if (r.header && !r.hasRep) { dom.info.appendChild(el("div", "rep-head", esc(r.name) + '<span class="dash">–</span>')); return; }
      var row = el("div", "rep-row" + (r.child ? " child" : ""));
      var span = Math.max(1, (r.max || 1) - (r.min || 0)), cur = Math.max(0, (r.value || 0) - (r.min || 0));
      var color = STANDING_COLOR[r.standing || 4];
      row.innerHTML = '<span class="rep-name">' + esc(r.name) + '</span><div class="bar rep-bar"><div class="fill" style="width:' + Math.min(100, cur / span * 100) +
        "%;background:linear-gradient(180deg," + color + "," + color + '88)"></div><div class="txt">' + (STANDING[r.standing] || "") + "</div></div>";
      row.setAttribute("data-tip", "1");
      row.addEventListener("click", function () {
        X.tooltip('<div class="tt-title">' + esc(r.name) + '</div><div class="tt-line" style="color:' + color + '">' + (STANDING[r.standing] || "") +
          " – " + fmt(cur) + " / " + fmt(span) + "</div>" + (r.desc ? '<div class="tt-line">' + esc(r.desc) + "</div>" : ""), row);
      });
      dom.info.appendChild(row);
    });
  }

  function renderSkills() {
    var s = S.snapshot, l = S.live;
    var list = (s && s.skills) || [];
    if (!list.length) { dom.info.innerHTML = empty("Noch keine Fertigkeiten"); return; }
    dom.info.innerHTML = "";
    list.forEach(function (r) {
      if (r.header) { dom.info.appendChild(el("div", "rep-head", esc(r.name) + '<span class="dash">–</span>')); return; }
      var lv = l && l.skills ? l.skills[r.i] : null;
      var rank = lv ? lv[0] : r.rank, max = lv ? lv[1] : r.max, bonus = lv ? lv[2] : r.bonus;
      var row = el("div", "rep-row");
      row.innerHTML = '<span class="rep-name">' + esc(r.name) + '</span><div class="bar rep-bar"><div class="fill" style="width:' +
        Math.min(100, (rank || 0) / Math.max(1, max || 1) * 100) + '%;background:linear-gradient(180deg,#3a7ad8,#1d4a90)"></div><div class="txt">' +
        fmt(rank) + (bonus ? ' <span class="green-txt">(+' + bonus + ")</span>" : "") + " / " + fmt(max) + "</div></div>";
      dom.info.appendChild(row);
    });
  }

  function renderMoney() {
    var c = X.character(), s = S.snapshot;
    var h = '<div class="sec-head">Gold</div><div class="money-big">' + X.money(c.money) + "</div>";
    var cur = (s && s.currencies) || [];
    if (cur.length) {
      cur.forEach(function (r) {
        if (r.header) h += '<div class="sec-head">' + esc(r.name) + "</div>";
        else h += kv(r.name, fmt(r.count) + (r.max ? " / " + fmt(r.max) : ""));
      });
    } else h += '<div class="dim" style="padding:0.5rem">Keine weiteren Währungen.</div>';
    dom.info.innerHTML = h;
  }

  function empty(msg) {
    return '<div class="empty-state"><div class="gold-txt">' + esc(msg) + '</div><div class="dim">Kommt nach dem nächsten Login oder <b>/xew sync</b>.</div></div>';
  }

  function renderInfo() {
    var keep = dom.info.scrollTop;
    if (tab === "stats") renderStats();
    else if (tab === "rep") renderRep();
    else if (tab === "skills") renderSkills();
    else if (tab === "money") renderMoney();
    dom.info.scrollTop = keep;
  }

  function renderAll() {
    var c = X.character();
    var t = '<span class="ttl">' + esc(c.name || "Charakter") + (mode === "stats" && c.level ? ' <span class="dim">· Stufe ' + c.level + " " + esc(c.className || "") + "</span>" : "") + "</span>";
    if (dom.title.innerHTML !== t) dom.title.innerHTML = t;
    if (mode !== "stats" && (wide || tab === "char")) renderDoll();
    if (tab !== "char") renderInfo();
  }

  /* ------------------------------------------------------------ Aussehen (Gesicht, Frisur …) */
  var apCache = {};
  function charKey() { var c = X.character(); return c.name ? c.name + "-" + c.realm : null; }
  function appearance() { return apCache[charKey()] || {}; }
  function toggleAppearance() {
    var old = app.querySelector(".appear");
    if (old) { old.remove(); return; }
    var key = charKey(), ap = JSON.parse(JSON.stringify(appearance()));
    var box = el("div", "appear");
    box.innerHTML = '<div class="sec-head">Aussehen</div><div class="dim small">Das Spiel gibt Gesicht und Frisur nicht an Addons weiter. Stell sie hier passend ein.</div>';
    [["skin", "Haut"], ["face", "Gesicht"], ["hairStyle", "Frisur"], ["hairColor", "Haarfarbe"], ["facialStyle", "Bart/Details"]].forEach(function (a) {
      var row = el("div", "appear-row", '<span class="k">' + a[1] + "</span>");
      var max = XewModel.choiceCount(a[0]) || 20, val = ap[a[0]] || 0;
      var minus = el("button", "wow-btn", "◀"), num = el("span", "appear-val", String(val + 1)), plus = el("button", "wow-btn", "▶");
      function set(v) {
        val = (v + max) % max; num.textContent = String(val + 1); ap[a[0]] = val;
        apCache[key] = JSON.parse(JSON.stringify(ap));
        fetch(X.BASE + "/appearance", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key: key, value: ap }) }).catch(function () { });
        renderDoll();
      }
      minus.addEventListener("click", function () { set(val - 1); });
      plus.addEventListener("click", function () { set(val + 1); });
      row.appendChild(minus); row.appendChild(num); row.appendChild(plus);
      box.appendChild(row);
    });
    var done = el("button", "wow-btn", "Fertig");
    done.addEventListener("click", function () { box.remove(); });
    box.appendChild(done);
    app.appendChild(box);
  }
  X.getJSON("/appearance").then(function (a) { apCache = a || {}; renderAll(); }).catch(function () { });

  /* ------------------------------------------------------------ Start */
  var lastRender = 0, queued = false;
  function scheduleRender() {
    if (queued) return;
    queued = true;
    var wait = Math.max(0, 300 - (Date.now() - lastRender));
    setTimeout(function () { queued = false; lastRender = Date.now(); renderAll(); }, wait);
  }
  X.on(function (kind) {
    if (kind === "resize") { layout(); return; }
    if (kind === "live" || kind === "snapshot" || kind === "items") scheduleRender();
  });
  window.XewApp = {
    applySettings: function () {
      if (modeKey() !== mode) { location.reload(); return; }
      X.setScale(X.setting("uiScale", 100));
      if (mode === "model") XewModel.setRotate(X.setting("autoRotate", true) !== false && X.setting("autoRotate", true) !== "false");
    }
  };
  build();
  X.start({ live: 500 });
})();
