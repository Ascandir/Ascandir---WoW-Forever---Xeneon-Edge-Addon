/* Ascandir – WoW Forever: ein Widget für alle Ansichten.
 * Die Einstellung "anzeige" (iCUE) wählt (nicht "view" – den Namen nutzt iCUE selbst), welche Ansicht startet. Ändert sie sich, lädt das Widget neu.
 * Für die Browser-Vorschau geht auch ?view=char|bags|map|damage|quests */
(function () {
  "use strict";
  var params = new URLSearchParams(location.search);
  var current = null, viewApply = null;

  // Anzeige-Namen aus der iCUE-Einstellung -> interne Ansicht
  var NAMES = { "Charakter": "char", "Taschen": "bags", "Karte": "map", "Damage-Meter": "damage", "Quests": "quests" };
  var NAV = [["char", "Charakter"], ["bags", "Taschen"], ["map", "Karte"], ["damage", "Damage"], ["quests", "Quests"]];

  // Per Touch gewählte Ansicht merken. Ändert sich die iCUE-Einstellung danach, gilt wieder die Einstellung.
  function settingView() { var v = String(XEW.setting("anzeige", "Charakter")); return NAMES[v] || v; }
  function touched() {
    try {
      var t = JSON.parse(sessionStorage.getItem("xewView") || "null");
      if (t && t.base === settingView()) return t.v;
    } catch (e) { }
    return null;
  }
  function pick() { return params.get("view") || touched() || settingView(); }

  function go(v) {
    if (v === current) return;
    var stored = false;
    try { sessionStorage.setItem("xewView", JSON.stringify({ v: v, base: settingView() })); stored = sessionStorage.getItem("xewView") != null; } catch (e) { }
    if (stored && !params.get("view")) location.reload();
    else { params.set("view", v); location.replace(location.pathname + "?" + params.toString()); }
  }

  function buildNav() {
    var on = XEW.setting("navLeiste", true);
    var nav = document.getElementById("viewNav");
    if (on === false || on === "false") { if (nav) nav.remove(); document.body.classList.remove("has-nav"); return; }
    if (!nav) {
      nav = document.createElement("div");
      nav.id = "viewNav";
      NAV.forEach(function (n) {
        var b = document.createElement("button");
        b.className = "nav-btn";
        b.dataset.view = n[0];
        b.textContent = n[1];
        b.addEventListener("click", function (e) { e.stopPropagation(); go(n[0]); });
        nav.appendChild(b);
      });
      document.body.appendChild(nav);
    }
    document.body.classList.add("has-nav");
    Array.prototype.forEach.call(nav.children, function (b) { b.classList.toggle("active", b.dataset.view === current); });
  }

  function load(v) {
    if (!window.XEWViews[v]) v = "char";
    current = v;
    document.body.className = "v-" + v;
    window.XewApp = null;
    window.XEWViews[v]();
    viewApply = window.XewApp && window.XewApp.applySettings;
    window.XewApp = api;
    buildNav();
    if (viewApply) viewApply();
  }

  var api = {
    applySettings: function () {
      if (!current) { load(pick()); return; }
      if (pick() !== current) { location.reload(); return; }
      buildNav();
      if (viewApply) viewApply();
    }
  };
  window.XewApp = api;

  // In iCUE auf die Einstellungen warten, damit gleich die richtige Ansicht startet
  var inICUE = typeof iCUE_initialized !== "undefined";
  if (params.get("view") || (inICUE && iCUE_initialized)) load(pick());
  else setTimeout(function () { if (!current) load(pick()); }, inICUE ? 2500 : 50);
})();
