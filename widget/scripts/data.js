/* Ascandir - WoW Forever - Xeneon Edge: Daten direkt aus den WoW-Dateien (kein Zusatzprogramm).
 * - SavedVariables des Addons  -> Werte, Talente, Taschen (aktualisiert bei /reload oder Logout)
 * - WoW-Kampflog (Logs-Ordner) -> Live-Damage-Meter
 * Gelesen wird über das iCUE-Plugin "File System Provider". */
(function () {
  "use strict";

  var QUALITY = ["#9d9d9d", "#ffffff", "#1eff00", "#0070dd", "#a335ee", "#ff8000", "#e6cc80", "#00ccff"];
  var CLASS_COLORS = {
    WARRIOR: "#c69b6d", PALADIN: "#f48cba", HUNTER: "#aad372", ROGUE: "#fff468", PRIEST: "#ffffff",
    DEATHKNIGHT: "#c41e3a", SHAMAN: "#0070dd", MAGE: "#3fc7eb", WARLOCK: "#8788ee", MONK: "#00ff98",
    DRUID: "#ff7c0a", DEMONHUNTER: "#a330c9", EVOKER: "#33937f"
  };
  var SV_FILE = "Ascandir_XeneonEdge.lua";

  var store = {
    snapshot: null,
    snapshotTime: 0,
    pluginReady: false,
    svSeen: false,
    logPath: null,
    logLive: false,
    lastLogLine: 0,
    listeners: []
  };
  function emit(kind) {
    store.listeners.forEach(function (fn) { try { fn(kind); } catch (e) { console.error(e); } });
  }

  /* ---------------------------------------------------------------- Lua-String lesen */
  // Holt AscandirXEW_JSON = "..." aus dem Dateitext und löst die Lua-Escapes auf.
  function extractLuaString(text, name) {
    var re = new RegExp("(^|\\n)" + name + "\\s*=\\s*\"");
    var m = re.exec(text);
    if (!m) return null;
    var i = m.index + m[0].length;
    var out = [];
    var bytes = [];
    function flushBytes() {
      if (!bytes.length) return;
      try { out.push(decodeURIComponent(bytes.map(function (b) { return "%" + (b < 16 ? "0" : "") + b.toString(16); }).join(""))); }
      catch (e) { out.push(String.fromCharCode.apply(null, bytes)); }
      bytes = [];
    }
    while (i < text.length) {
      var c = text.charAt(i);
      if (c === '"') break;
      if (c !== "\\") { flushBytes(); out.push(c); i++; continue; }
      i++;
      var e = text.charAt(i);
      if (/[0-9]/.test(e)) {
        var num = "";
        while (num.length < 3 && /[0-9]/.test(text.charAt(i))) { num += text.charAt(i); i++; }
        bytes.push(parseInt(num, 10) & 255);
        continue;
      }
      flushBytes();
      var map = { n: "\n", t: "\t", r: "\r", a: "\x07", b: "\b", f: "\f", v: "\v", "\\": "\\", '"': '"', "'": "'", "\n": "\n" };
      out.push(map.hasOwnProperty(e) ? map[e] : e);
      i++;
    }
    flushBytes();
    return out.join("");
  }

  function applySavedVariables(content) {
    var json = extractLuaString(content || "", "AscandirXEW_JSON");
    if (!json) return;
    try {
      var data = JSON.parse(json);
      store.snapshot = data;
      store.snapshotTime = data.time || 0;
      store.svSeen = true;
      try { localStorage.setItem("xew.snapshot", json); } catch (e) { }
      emit("snapshot");
    } catch (e) {
      console.error("SavedVariables nicht lesbar", e);
    }
  }

  // letzte Daten nach einem iCUE-Neustart sofort zeigen
  try {
    var cached = localStorage.getItem("xew.snapshot");
    if (cached) { store.snapshot = JSON.parse(cached); store.snapshotTime = store.snapshot.time || 0; }
  } catch (e) { }

  /* ---------------------------------------------------------------- Dateien beobachten */
  var paths = { base: "", account: "", sv: "", svDir: "", logs: "" };
  var watched = [];
  var logLength = 0;

  function norm(p) { return String(p || "").replace(/\\/g, "/").replace(/\/+$/, ""); }
  function basename(p) { return norm(p).split("/").pop(); }

  function plugin() { return window.plugins && (window.plugins.Filesystemprovider || window.plugins.FileSystem); }

  function watch(p) {
    var pl = plugin();
    if (!pl || !p || watched.indexOf(p) >= 0) return;
    try { pl.watchPath(p); watched.push(p); } catch (e) { console.error("watchPath", p, e); }
  }

  function configure(base, account) {
    base = norm(base);
    account = String(account || "").trim();
    var pl = plugin();
    if (!pl) return;
    if (base === paths.base && account === paths.account && watched.length) return;
    try { pl.clearPaths(); } catch (e) { }
    watched = [];
    paths.base = base;
    paths.account = account;
    paths.svDir = base + "/WTF/Account/" + account + "/SavedVariables";
    paths.sv = paths.svDir + "/" + SV_FILE;
    paths.logs = base + "/Logs";
    watch(paths.svDir);
    watch(paths.sv);
    watch(paths.logs);
    try {
      var last = localStorage.getItem("xew.logPath");
      if (last && last.indexOf(paths.logs) === 0) useLog(last);
    } catch (e) { }
  }

  function isCombatLog(p) { return /\/WoWCombatLog[^\/]*\.txt$/i.test(norm(p)); }

  function useLog(p) {
    p = norm(p);
    if (store.logPath === p) return;
    store.logPath = p;
    logLength = -1;
    watch(p);
    try { localStorage.setItem("xew.logPath", p); } catch (e) { }
    emit("log");
  }

  function onFileChanged(path, content) {
    path = norm(path);
    if (basename(path) === SV_FILE) { applySavedVariables(content); return; }
    if (isCombatLog(path)) {
      if (path !== store.logPath) useLog(path);
      // Nur neue Zeilen verarbeiten, falls kein Diff-Signal kommt
      if (!diffSeen && typeof content === "string") {
        if (logLength < 0 || content.length < logLength) {
          // erste Meldung: nur das Ende der Datei nehmen
          logLength = Math.max(0, content.length - 20000);
          var nl = content.indexOf("\n", logLength);
          logLength = nl >= 0 ? nl + 1 : content.length;
        }
        var chunk = content.slice(logLength);
        var cut = chunk.lastIndexOf("\n");
        if (cut >= 0) {
          logLength += cut + 1;
          feedLog(chunk.slice(0, cut).split(/\r?\n/));
        }
      }
    }
  }

  var diffSeen = false;
  function onDiff(path, added) {
    if (!isCombatLog(path)) return;
    diffSeen = true;
    if (norm(path) !== store.logPath) useLog(path);
    feedLog(added || []);
  }

  function onFileAdded(path, content) {
    path = norm(path);
    if (basename(path) === SV_FILE) { watch(path); applySavedVariables(content); return; }
    if (isCombatLog(path)) {
      // neue Kampflog-Datei (Login oder /reload) -> darauf umschalten
      store.logPath = null;
      useLog(path);
      window.XewMeter && XewMeter.resetAll();
    }
  }

  function feedLog(lines) {
    if (!lines.length) return;
    store.logLive = true;
    store.lastLogLine = Date.now();
    if (window.XewMeter) XewMeter.feed(lines);
  }

  function onPluginReady() {
    var pl = plugin();
    if (!pl) return;
    try {
      pl.fileChanged.connect(onFileChanged);
      if (pl.fileContentDiff) pl.fileContentDiff.connect(onDiff);
      if (pl.fileAdded) pl.fileAdded.connect(onFileAdded);
    } catch (e) { console.error(e); }
    store.pluginReady = true;
    emit("plugin");
    if (window.XewApp) XewApp.applySettings();
  }

  window.pluginFilesystemproviderEvents = { onInitialized: onPluginReady };
  if (typeof window.pluginFilesystemprovider_initialized !== "undefined" && window.pluginFilesystemprovider_initialized) {
    setTimeout(onPluginReady, 0);
  }

  /* ---------------------------------------------------------------- Icons über Wowhead */
  var iconCache = {};
  try { iconCache = JSON.parse(localStorage.getItem("xew.icons") || "{}"); } catch (e) { }
  var pendingIcons = {};
  var saveTimer = null;
  function saveIcons() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(function () { try { localStorage.setItem("xew.icons", JSON.stringify(iconCache)); } catch (e) { } }, 1500);
  }

  function lookupIcon(kind, id) {
    var key = kind + id;
    if (!id) return null;
    if (iconCache[key] !== undefined) return iconCache[key] ? "https://wow.zamimg.com/images/wow/icons/large/" + iconCache[key] + ".jpg" : null;
    if (!pendingIcons[key]) {
      pendingIcons[key] = true;
      var urls = [
        "https://nether.wowhead.com/classic/tooltip/" + kind + "/" + id + "?locale=3",
        "https://nether.wowhead.com/tooltip/" + kind + "/" + id + "?locale=3"
      ];
      (function tryNext(i) {
        if (i >= urls.length) { iconCache[key] = ""; saveIcons(); return; }
        fetch(urls[i]).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
          if (j && j.icon) {
            iconCache[key] = j.icon;
            if (j.tooltip) tooltipCache[key] = j.tooltip;
            saveIcons();
            emit("icons");
          } else tryNext(i + 1);
        }).catch(function () { tryNext(i + 1); });
      })(0);
    }
    return null;
  }

  var tooltipCache = {};

  window.XewData = {
    QUALITY: QUALITY, CLASS_COLORS: CLASS_COLORS,
    store: store, configure: configure, paths: paths,
    itemIcon: function (id) { return lookupIcon("item", id); },
    spellIcon: function (id) { return lookupIcon("spell", id); },
    tooltip: function (kind, id) { return tooltipCache[kind + id] || null; },
    extractLuaString: extractLuaString,
    on: function (fn) { store.listeners.push(fn); },
    _test: { onFileChanged: onFileChanged, onFileAdded: onFileAdded, onDiff: onDiff }
  };
})();
