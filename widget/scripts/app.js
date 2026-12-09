/* Ascandir - WoW Forever - Xeneon Edge: Layout, Einstellungen, Statuszeile */
(function () {
  "use strict";
  var D = window.XewData, V = window.XewViews, S = D.store;

  var settings = {
    uiScale: 100,
    wowPath: "D:/Battle.net/Games/World of Warcraft/_forever_",
    account: "134976785#1"
  };
  var PANELS = [
    { id: "stats", label: "Werte", render: V.renderStats },
    { id: "talents", label: "Talente", render: V.renderTalents },
    { id: "bags", label: "Taschen", render: V.renderBags },
    { id: "meter", label: "Damage", render: V.renderMeter }
  ];
  var current = "meter";
  var wide = null;
  var app = document.getElementById("app");
  var statusBar = document.getElementById("statusBar");
  var boxes = {};

  function readSetting(name, fallback) {
    try { if (typeof window[name] !== "undefined" && window[name] !== "") return window[name]; } catch (e) { }
    return fallback;
  }

  function applySettings() {
    settings.uiScale = Number(readSetting("uiScale", settings.uiScale)) || 100;
    settings.wowPath = String(readSetting("wowPath", settings.wowPath));
    settings.account = String(readSetting("account", settings.account));
    sizeFonts();
    if (S.pluginReady) D.configure(settings.wowPath, settings.account);
    renderStatus();
  }

  function sizeFonts() {
    var base = Math.max(9, Math.min(innerHeight / 696 * 15, innerWidth / 640 * 15));
    document.documentElement.style.fontSize = (base * settings.uiScale / 100).toFixed(2) + "px";
  }

  // Breit (Xeneon Edge voll): alle vier Teile nebeneinander. Schmal: Reiter.
  function layout() {
    sizeFonts();
    var w = innerWidth >= 1500 && innerWidth / innerHeight > 2.2;
    if (w === wide) return;
    wide = w;
    app.innerHTML = "";
    boxes = {};
    document.body.classList.toggle("wide", wide);
    if (wide) {
      PANELS.forEach(function (p) {
        var b = document.createElement("section");
        b.className = "frame panel panel-" + p.id;
        app.appendChild(b);
        boxes[p.id] = b;
      });
    } else {
      var nav = document.createElement("nav");
      nav.id = "tabs";
      PANELS.forEach(function (p) {
        var t = document.createElement("button");
        t.className = "wow-tab" + (p.id === current ? " active" : "");
        t.textContent = p.label;
        t.addEventListener("click", function () {
          current = p.id;
          Array.prototype.forEach.call(nav.children, function (c) { c.classList.remove("active"); });
          t.classList.add("active");
          V.hideTooltip();
          renderAll();
        });
        nav.appendChild(t);
      });
      var b = document.createElement("section");
      b.className = "frame panel single";
      var wrap = document.createElement("div");
      wrap.className = "tab-wrap";
      wrap.appendChild(nav);
      wrap.appendChild(b);
      app.appendChild(wrap);
      boxes.single = b;
    }
    renderAll();
  }

  function renderPanel(id) {
    var p = PANELS.filter(function (x) { return x.id === id; })[0];
    if (wide) { p.render(boxes[id]); }
    else if (current === id) { boxes.single.className = "frame panel single panel-" + id; p.render(boxes.single); }
  }
  function renderAll() { PANELS.forEach(function (p) { renderPanel(p.id); }); }

  function renderStatus() {
    var parts = [];
    if (!S.pluginReady) parts.push('<span class="st warn">● Dateizugriff von iCUE noch nicht bereit</span>');
    if (S.snapshotTime) {
      var d = new Date(S.snapshotTime * 1000);
      parts.push('<span class="st ok">● Daten vom ' + d.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" }) + ", " +
        d.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" }) + "</span>");
      parts.push('<span class="st dim">Aktualisieren: im Spiel /xew</span>');
    } else {
      parts.push('<span class="st warn">● Noch keine Addon-Daten – im Spiel /xew eingeben</span>');
    }
    if (S.logPath) {
      var live = Date.now() - S.lastLogLine < 15000;
      parts.push('<span class="st ' + (live ? "ok" : "dim") + '">● Kampflog ' + (live ? "live" : "verbunden") + "</span>");
    } else {
      parts.push('<span class="st dim">● Kampflog: wartet (nach /xew verbunden)</span>');
    }
    var html = parts.join("");
    if (statusBar.innerHTML !== html) statusBar.innerHTML = html;
  }

  D.on(function (kind) {
    if (kind === "snapshot" || kind === "icons") { ["stats", "talents", "bags"].forEach(renderPanel); }
    if (kind === "log") renderPanel("meter");
    renderStatus();
  });
  window.XewMeter.onUpdate(function () { renderPanel("meter"); renderStatus(); });
  setInterval(renderStatus, 3000);
  window.addEventListener("resize", layout);

  window.XewApp = { applySettings: applySettings, settings: settings };
  layout();
  applySettings();
})();
