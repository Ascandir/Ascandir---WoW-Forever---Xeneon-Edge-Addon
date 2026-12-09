/* Ascandir - WoW Forever - Xeneon Edge: Daten, Konstanten und Verbindung zur Begleit-App */
(function () {
  "use strict";

  var PORT = 47800;
  var BASE = (location.protocol === "http:" && location.port === String(PORT))
    ? location.origin
    : "http://localhost:" + PORT;

  var QUALITY = ["#9d9d9d", "#ffffff", "#1eff00", "#0070dd", "#a335ee", "#ff8000", "#e6cc80", "#00ccff"];

  var CLASS_COLORS = {
    WARRIOR: "#c69b6d", PALADIN: "#f48cba", HUNTER: "#aad372", ROGUE: "#fff468", PRIEST: "#ffffff",
    DEATHKNIGHT: "#c41e3a", SHAMAN: "#0070dd", MAGE: "#3fc7eb", WARLOCK: "#8788ee", MONK: "#00ff98",
    DRUID: "#ff7c0a", DEMONHUNTER: "#a330c9", EVOKER: "#33937f"
  };

  var POWER_COLORS = {
    MANA: "#0066ff", RAGE: "#e01c1c", ENERGY: "#ffe100", FOCUS: "#ff8040", RUNIC_POWER: "#00d1ff"
  };

  // Ausrüstungsplätze wie im Charakterfenster (links, rechts, unten)
  var SLOT_LAYOUT = {
    left: [1, 2, 3, 15, 5, 4, 19, 9],
    right: [10, 6, 7, 8, 11, 12, 13, 14],
    bottom: [16, 17, 18]
  };

  var SLOT_NAMES = {
    1: "Kopf", 2: "Hals", 3: "Schultern", 4: "Hemd", 5: "Brust", 6: "Taille", 7: "Beine", 8: "Füße",
    9: "Handgelenke", 10: "Hände", 11: "Finger", 12: "Finger", 13: "Schmuck", 14: "Schmuck",
    15: "Rücken", 16: "Waffenhand", 17: "Schildhand", 18: "Distanz", 19: "Wappenrock"
  };

  var STAT_ORDER = [["str", "Stärke"], ["agi", "Beweglichkeit"], ["sta", "Ausdauer"], ["int", "Intelligenz"], ["spi", "Willenskraft"]];

  var store = {
    snapshot: null,      // Daten aus der Addon-Datei (bei /reload aktualisiert)
    snapshotTime: 0,
    live: null,          // Live-Daten aus dem Pixel-Streifen
    liveInfo: null,
    images: {},          // vorhandene Bilder -> Zeitstempel
    connected: false,
    lastError: null,
    trail: {},           // Kartenspur pro mapID
    listeners: []
  };

  function emit(kind) {
    for (var i = 0; i < store.listeners.length; i++) {
      try { store.listeners[i](kind); } catch (e) { console.error(e); }
    }
  }

  function getJSON(path) {
    return fetch(BASE + path, { cache: "no-store" }).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    });
  }

  function pollLive() {
    getJSON("/live").then(function (d) {
      var wasConnected = store.connected;
      store.connected = true;
      store.liveInfo = d;
      store.live = d.live || null;
      if (store.live && store.live.map != null && store.live.x != null) {
        var t = store.trail[store.live.map] || (store.trail[store.live.map] = []);
        var last = t[t.length - 1];
        if (!last || Math.abs(last[0] - store.live.x) + Math.abs(last[1] - store.live.y) > 0.0015) {
          t.push([store.live.x, store.live.y]);
          if (t.length > 400) t.shift();
        }
      }
      if (d.snapshotTime && d.snapshotTime !== store.snapshotTime) pollSnapshot();
      emit(wasConnected ? "live" : "connect");
    }).catch(function (e) {
      if (store.connected) { store.connected = false; emit("disconnect"); }
      store.lastError = String(e);
    }).then(function () {
      setTimeout(pollLive, 250);
    });
  }

  var snapshotBusy = false;
  function pollSnapshot() {
    if (snapshotBusy) return;
    snapshotBusy = true;
    getJSON("/snapshot?since=" + store.snapshotTime).then(function (d) {
      if (d.same) return;
      store.snapshot = d.data;
      store.snapshotTime = d.time || 0;
      emit("snapshot");
    }).catch(function () { }).then(function () { snapshotBusy = false; });
  }

  function pollImages() {
    getJSON("/images").then(function (d) {
      var changed = JSON.stringify(d) !== JSON.stringify(store.images);
      store.images = d || {};
      if (changed) emit("images");
    }).catch(function () { }).then(function () { setTimeout(pollImages, 4000); });
  }

  function imageUrl(name) {
    var t = store.images[name];
    if (!t) return null;
    return BASE + "/img/" + name + ".png?v=" + t;
  }

  function iconUrl(fileID) {
    return fileID ? imageUrl("file-" + fileID) : null;
  }

  function charKey() {
    var s = store.snapshot;
    if (!s || !s.char) return null;
    return s.char.name + "-" + s.char.realm;
  }

  function start() {
    pollLive();
    pollSnapshot();
    pollImages();
    setInterval(pollSnapshot, 3000);
  }

  window.XewData = {
    BASE: BASE, QUALITY: QUALITY, CLASS_COLORS: CLASS_COLORS, POWER_COLORS: POWER_COLORS,
    SLOT_LAYOUT: SLOT_LAYOUT, SLOT_NAMES: SLOT_NAMES, STAT_ORDER: STAT_ORDER,
    store: store, start: start, getJSON: getJSON, imageUrl: imageUrl, iconUrl: iconUrl,
    charKey: charKey,
    on: function (fn) { store.listeners.push(fn); }
  };
})();
