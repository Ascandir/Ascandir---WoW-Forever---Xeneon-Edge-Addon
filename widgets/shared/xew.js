/* Ascandir – WoW Forever – Xeneon Edge: gemeinsamer Teil aller Widgets.
 * Verbindung zur Begleit-App (localhost:47800), Datenspeicher, Hilfsfunktionen, Tooltip, Statuszeile. */
(function () {
  "use strict";

  var PORT = 47800;
  var BASE = (location.protocol === "http:" && location.port === String(PORT)) ? location.origin : "http://localhost:" + PORT;

  var QUALITY = ["#9d9d9d", "#ffffff", "#1eff00", "#0070dd", "#a335ee", "#ff8000", "#e6cc80", "#00ccff"];
  var CLASS_FILES = ["", "WARRIOR", "PALADIN", "HUNTER", "ROGUE", "PRIEST", "DEATHKNIGHT", "SHAMAN", "MAGE", "WARLOCK", "MONK", "DRUID", "DEMONHUNTER", "EVOKER"];
  var CLASS_COLORS = {
    WARRIOR: "#c69b6d", PALADIN: "#f48cba", HUNTER: "#aad372", ROGUE: "#fff468", PRIEST: "#ffffff",
    DEATHKNIGHT: "#c41e3a", SHAMAN: "#0070dd", MAGE: "#3fc7eb", WARLOCK: "#8788ee", MONK: "#00ff98",
    DRUID: "#ff7c0a", DEMONHUNTER: "#a330c9", EVOKER: "#33937f"
  };

  var store = {
    live: null,          // Antwort von /live (Live-Daten aus dem Pixel-Streifen)
    snapshot: null,      // Addon-Datei (Namen, Gilde, Bank, Questtexte …)
    snapshotTime: 0,
    images: {},
    connected: false,
    version: null
  };
  var listeners = [];
  function emit(kind) { listeners.forEach(function (fn) { try { fn(kind); } catch (e) { console.error(e); } }); }

  function getJSON(path) {
    return fetch(BASE + path, { cache: "no-store" }).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    });
  }

  var opts = { live: 500, images: false };
  function pollLive() {
    getJSON("/live" + (store.version != null ? "?v=" + store.version : "")).then(function (d) {
      var was = store.connected;
      store.connected = true;
      if (!d.same) {
        store.live = d;
        store.version = d.v;
        if (d.snapshotTime && d.snapshotTime !== store.snapshotTime) pollSnapshot();
        emit("live");
      } else if (!was) emit("live");
    }).catch(function () {
      if (store.connected) { store.connected = false; store.version = null; emit("disconnect"); }
    }).then(function () { setTimeout(pollLive, document.hidden ? 3000 : opts.live); });
  }

  var snapBusy = false;
  function pollSnapshot() {
    if (snapBusy) return;
    snapBusy = true;
    getJSON("/snapshot?since=" + store.snapshotTime).then(function (d) {
      if (d.same) return;
      store.snapshot = d.data;
      store.snapshotTime = d.time || 0;
      emit("snapshot");
    }).catch(function () { }).then(function () { snapBusy = false; });
  }

  function pollImages() {
    getJSON("/images").then(function (d) {
      var changed = JSON.stringify(d) !== JSON.stringify(store.images);
      store.images = d || {};
      if (changed) emit("images");
    }).catch(function () { }).then(function () { setTimeout(pollImages, 5000); });
  }

  /* ------------------------------------------------------------ Gegenstände */
  var items = {}, itemWait = {};
  // Name/Qualität/Stufe eines Gegenstands: erst aus der Addon-Datei, sonst von Wowhead über die App
  function itemInfo(id) {
    if (!id) return null;
    if (items[id]) return items[id];
    if (!itemWait[id]) {
      itemWait[id] = true;
      getJSON("/item/" + id).then(function (d) { items[id] = d; emit("items"); }).catch(function () { });
    }
    return null;
  }
  function knownName(id) {
    var s = store.snapshot;
    if (!s || !id) return null;
    if (!s._names) {
      s._names = {};
      (s.equipment || []).forEach(function (e) { if (e.id) s._names[e.id] = e; });
      (s.bags || []).forEach(function (b) { (b.items || []).forEach(function (it) { if (it.id) s._names[it.id] = it; }); });
      if (s.bank && s.bank.bags) s.bank.bags.forEach(function (b) { (b.items || []).forEach(function (it) { if (it.id) s._names[it.id] = it; }); });
    }
    return s._names[id] || null;
  }
  function item(id) {
    var k = knownName(id), w = itemInfo(id);
    return {
      id: id,
      name: (k && k.name) || (w && w.name) || null,
      ilvl: (k && k.ilvl) || (w && w.ilvl) || null,
      tooltip: w && w.tooltip
    };
  }
  function iconUrl(id) { return id ? BASE + "/icon/" + id : null; }
  function imageUrl(name) { var t = store.images[name]; return t ? BASE + "/img/" + name + ".png?v=" + t : null; }

  /* ------------------------------------------------------------ Hilfen */
  function el(tag, cls, html) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html != null) e.innerHTML = html;
    return e;
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; });
  }
  function fmt(n) { return n == null ? "–" : Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, "."); }
  function short(n) {
    if (n >= 1e6) return (n / 1e6).toFixed(2).replace(".", ",") + " Mio.";
    if (n >= 1e4) return (n / 1e3).toFixed(1).replace(".", ",") + "K";
    return fmt(n);
  }
  function money(copper) {
    copper = Math.max(0, Math.floor(copper || 0));
    var g = Math.floor(copper / 10000), s = Math.floor(copper / 100) % 100, c = copper % 100, out = "";
    if (g) out += '<span class="coin gold">' + fmt(g) + "</span>";
    if (g || s) out += '<span class="coin silver">' + s + "</span>";
    out += '<span class="coin copper">' + c + "</span>";
    return '<span class="money">' + out + "</span>";
  }
  function qColor(q) { return QUALITY[q == null ? 1 : q] || "#fff"; }
  function initials(name) { return esc((name || "?").split(/\s+/).map(function (w) { return w.charAt(0); }).join("").slice(0, 2)); }
  function iconImg(id, name) {
    if (!id) return '<div class="icon placeholder">' + initials(name) + "</div>";
    return '<img class="icon" src="' + iconUrl(id) + '" alt="" draggable="false" data-n="' + initials(name) + '" onerror="XEW.iconFail(this)" />';
  }
  function iconFail(img) {
    var d = document.createElement("div");
    d.className = "icon placeholder";
    d.textContent = img.getAttribute("data-n") || "?";
    if (img.parentNode) img.parentNode.replaceChild(d, img);
  }

  // Charakter-Grunddaten zusammenführen (live vor Addon-Datei)
  function character() {
    var s = store.snapshot, l = store.live;
    var c = (s && s.char) || {};
    var out = {
      name: c.name, realm: c.realm, race: c.race, className: c["class"], guild: c.guild,
      classFile: c.classFile, level: c.level, money: c.money, xp: c.xp, xpMax: c.xpMax, rested: c.rested,
      maxLevel: c.maxLevel || 60, powerToken: c.powerToken
    };
    if (l) {
      if (l.ident && l.ident["class"]) out.classFile = CLASS_FILES[l.ident["class"]] || out.classFile;
      if (l.live) { out.level = l.live.level || out.level; if (l.live.money != null) out.money = l.live.money; }
    }
    out.color = CLASS_COLORS[out.classFile] || "#ffd100";
    return out;
  }

  /* ------------------------------------------------------------ Tooltip */
  var tipTimer = null;
  function tooltip(html, anchor) {
    var tip = document.getElementById("tooltip");
    if (!tip) { tip = el("div", "wow-tooltip"); tip.id = "tooltip"; document.body.appendChild(tip); }
    tip.innerHTML = html;
    tip.hidden = false;
    var r = anchor.getBoundingClientRect(), tw = tip.offsetWidth, th = tip.offsetHeight;
    var x = r.right + 8, y = r.top;
    if (x + tw > innerWidth - 4) x = r.left - tw - 8;
    if (x < 4) x = Math.max(4, Math.min(innerWidth - tw - 4, r.left));
    if (y + th > innerHeight - 4) y = innerHeight - th - 4;
    tip.style.left = x + "px";
    tip.style.top = Math.max(4, y) + "px";
    clearTimeout(tipTimer);
    tipTimer = setTimeout(hideTooltip, 6000);
  }
  function hideTooltip() { var t = document.getElementById("tooltip"); if (t) t.hidden = true; }
  document.addEventListener("pointerdown", function (e) { if (!e.target.closest || !e.target.closest("[data-tip]")) hideTooltip(); });

  // Wowhead-Tooltiptext als schlichte Zeilen
  function tipLines(html, skip) {
    if (!html) return "";
    var div = document.createElement("div");
    div.innerHTML = html.replace(/<br\s*\/?>/gi, "\n").replace(/<\/(tr|div|p|td)>/gi, "\n");
    var lines = (div.textContent || "").split("\n").map(function (l) { return l.trim(); }).filter(Boolean);
    return lines.slice(skip || 1, 12).map(function (l) { return '<div class="tt-line">' + esc(l) + "</div>"; }).join("");
  }

  function itemTooltip(id, q, extra) {
    var it = item(id);
    var h = '<div class="tt-title" style="color:' + qColor(q) + '">' + esc(it.name || "Gegenstand " + id) + "</div>";
    if (it.tooltip) h += tipLines(it.tooltip, 1);
    else if (it.ilvl) h += '<div class="tt-line tt-gold">Gegenstandsstufe ' + it.ilvl + "</div>";
    return h + (extra || "");
  }

  /* ------------------------------------------------------------ Statuszeile */
  function status() {
    var bar = document.getElementById("statusBar");
    if (!bar) return;
    var l = store.live, html;
    if (!store.connected) html = '<span class="st bad">● Begleit-App nicht gestartet</span>';
    else if (!l || !l.wow) html = '<span class="st warn">● WoW läuft nicht</span>';
    else if (!l.live) html = '<span class="st warn">● Kein Live-Signal – Addon geladen? Im Spiel /xew, sonst Taskleisten-Symbol → Diagnose</span>';
    else html = '<span class="st ok">● Live</span>' + (l.live.combat ? '<span class="st bad">⚔ Kampf</span>' : "");
    if (bar.innerHTML !== html) bar.innerHTML = html;
  }

  // Grundschriftgröße an die Widgetgröße koppeln
  var scale = 100;
  function sizeFonts() {
    // gut lesbar auch in kleinen Widgets (840 x 344) und nicht riesig in großen
    var base = Math.max(11, Math.min(innerHeight / 38, innerWidth / 45, 19));
    document.documentElement.style.fontSize = (base * scale / 100).toFixed(2) + "px";
  }
  window.addEventListener("resize", function () { sizeFonts(); emit("resize"); });

  window.XEW = {
    BASE: BASE, QUALITY: QUALITY, CLASS_COLORS: CLASS_COLORS, store: store,
    getJSON: getJSON, item: item, iconUrl: iconUrl, iconImg: iconImg, iconFail: iconFail, imageUrl: imageUrl, character: character,
    el: el, esc: esc, fmt: fmt, short: short, money: money, qColor: qColor, initials: initials,
    tooltip: tooltip, hideTooltip: hideTooltip, tipLines: tipLines, itemTooltip: itemTooltip,
    on: function (fn) { listeners.push(fn); },
    setScale: function (v) { scale = Number(v) || 100; sizeFonts(); emit("resize"); },
    start: function (o) {
      for (var k in o) opts[k] = o[k];
      sizeFonts();
      listeners.push(status);
      pollLive();
      pollSnapshot();
      setInterval(pollSnapshot, 5000);
      if (opts.images) pollImages();
      status();
    },
    setting: function (name, fallback) {
      try { if (typeof window[name] !== "undefined" && window[name] !== "") return window[name]; } catch (e) { }
      return fallback;
    }
  };
})();
