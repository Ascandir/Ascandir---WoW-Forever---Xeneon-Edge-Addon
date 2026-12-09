/* Ascandir - WoW Forever - Xeneon Edge: Layout, Reiter, Einstellungen, Statuszeile */
(function () {
  "use strict";
  var D = window.XewData, V = window.XewViews, S = D.store;

  var settings = { uiScale: 100, showModel: true, autoRotate: true, splitMap: true };
  var TABS = [
    { id: "map", label: "Karte" },
    { id: "char", label: "Charakter" },
    { id: "talents", label: "Talente" },
    { id: "bags", label: "Taschen" },
    { id: "quests", label: "Quests" }
  ];
  var current = "char";
  var split = false;
  var appearanceCache = {};

  var mapPane = document.getElementById("mapPane");
  var mainPane = document.getElementById("mainPane");
  var tabsEl = document.getElementById("tabs");
  var body = document.getElementById("tabBody");
  var statusBar = document.getElementById("statusBar");

  function readSetting(name, fallback) {
    try {
      // iCUE legt Einstellungen als globale Variablen an
      if (typeof window[name] !== "undefined") return window[name];
    } catch (e) { }
    return fallback;
  }

  function applySettings() {
    settings.uiScale = Number(readSetting("uiScale", settings.uiScale)) || 100;
    settings.showModel = !!readSetting("showModel", settings.showModel);
    settings.autoRotate = !!readSetting("autoRotate", settings.autoRotate);
    settings.splitMap = !!readSetting("splitMap", settings.splitMap);
    XewModel.setRotate(settings.autoRotate);
    layout(true);
  }

  // Grundschriftgröße an die Höhe des Widgets koppeln (Xeneon Edge: 696 px)
  function sizeFonts() {
    var base = Math.max(9, Math.min(innerHeight / 696 * 15, innerWidth / 900 * 15));
    document.documentElement.style.fontSize = (base * settings.uiScale / 100).toFixed(2) + "px";
  }

  function layout(force) {
    sizeFonts();
    var wantSplit = settings.splitMap && innerWidth >= 1700 && innerWidth / innerHeight > 2.4;
    if (wantSplit !== split || force) {
      split = wantSplit;
      document.body.classList.toggle("split", split);
      mapPane.hidden = !split;
      mapPane.innerHTML = "";
      if (split) {
        V.map.build(mapPane);
        if (current === "map") current = "char";
      }
      renderTabs();
      renderCurrent();
    }
  }

  function renderTabs() {
    tabsEl.innerHTML = "";
    TABS.forEach(function (t) {
      if (split && t.id === "map") return;
      var b = document.createElement("button");
      b.className = "wow-tab" + (t.id === current ? " active" : "");
      b.textContent = t.label;
      b.addEventListener("click", function () {
        if (current === t.id) return;
        current = t.id;
        V.hideTooltip();
        renderTabs();
        renderCurrent();
      });
      tabsEl.appendChild(b);
    });
  }

  function renderCurrent() {
    body.className = "tab-" + current;
    if (current !== "char") {
      // Modell bleibt erhalten, wird aber nicht angezeigt
    }
    switch (current) {
      case "map": body.innerHTML = ""; V.map.build(body); break;
      case "char": V.renderCharacter(body, settings); break;
      case "talents": V.renderTalents(body); break;
      case "bags": V.renderBags(body); break;
      case "quests": V.renderQuests(body); break;
    }
  }

  function renderStatus() {
    var parts = [];
    var info = S.liveInfo;
    if (!S.connected) {
      parts.push('<span class="st bad">● Begleit-App nicht erreichbar – Start.bat ausführen</span>');
    } else if (!info || !info.wow) {
      parts.push('<span class="st warn">● WoW läuft nicht</span>');
    } else if (S.live) {
      parts.push('<span class="st ok">● LIVE</span>');
      if (S.live.combat) parts.push('<span class="st bad">⚔ Im Kampf</span>');
      if (S.live.dead) parts.push('<span class="st bad">☠ Tot</span>');
    } else {
      parts.push('<span class="st warn">● Kein Live-Signal (Streifen oben links verdeckt?)</span>');
    }
    if (S.connected && info && !info.addonData) {
      parts.push('<span class="st warn">Keine Addon-Daten – im Spiel /xew sync</span>');
    } else if (S.live && S.live.dirty) {
      parts.push('<span class="st warn">Taschen/Talente/Quests geändert – /xew sync aktualisiert</span>');
    }
    if (S.snapshotTime) {
      var d = new Date(S.snapshotTime * 1000);
      parts.push('<span class="st dim">Stand ' + d.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" }) + "</span>");
    }
    var html = parts.join("");
    if (statusBar.innerHTML !== html) statusBar.innerHTML = html;
  }

  var lastLiveKey = "";
  D.on(function (kind) {
    if (kind === "snapshot" || kind === "images") {
      renderCurrent();
    } else if (kind === "live") {
      if (current === "char") V.updateCharacterLive();
      var l = S.live;
      var key = l ? [l.level, l.money].join("|") : "";
      if (current === "bags" && key !== lastLiveKey) renderCurrent();
      lastLiveKey = key;
    }
    renderStatus();
  });

  window.addEventListener("resize", function () { layout(false); sizeFonts(); });

  function appearance(key) {
    if (!key) return {};
    return appearanceCache[key] || {};
  }
  function saveAppearance(key, ap) {
    if (!key) return;
    appearanceCache[key] = JSON.parse(JSON.stringify(ap));
    fetch(D.BASE + "/appearance", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key: key, value: ap })
    }).catch(function () { });
    if (current === "char") {
      XewModel.destroy();
      V.renderCharacter(body, settings);
    }
  }
  D.getJSON("/appearance").then(function (a) {
    appearanceCache = a || {};
    if (current === "char" && Object.keys(appearanceCache).length) { XewModel.destroy(); renderCurrent(); }
  }).catch(function () { });

  window.XewApp = {
    applySettings: applySettings,
    appearance: appearance,
    saveAppearance: saveAppearance,
    settings: settings
  };

  layout(true);
  renderStatus();
  D.start();
})();
