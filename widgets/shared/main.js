/* Ascandir – WoW Forever: ein Widget für alle Ansichten.
 * Die Einstellung "Anzeige" (iCUE) wählt, welche Ansicht startet. Ändert sie sich, lädt das Widget neu.
 * Für die Browser-Vorschau geht auch ?view=char|bags|map|damage|quests */
(function () {
  "use strict";
  var params = new URLSearchParams(location.search);
  var current = null, viewApply = null;

  function pick() { return params.get("view") || String(XEW.setting("view", "char")); }

  function load(v) {
    if (!window.XEWViews[v]) v = "char";
    current = v;
    document.body.className = "v-" + v;
    window.XewApp = null;
    window.XEWViews[v]();
    viewApply = window.XewApp && window.XewApp.applySettings;
    window.XewApp = api;
    if (viewApply) viewApply();
  }

  var api = {
    applySettings: function () {
      if (!current) { load(pick()); return; }
      if (pick() !== current) { location.reload(); return; }
      if (viewApply) viewApply();
    }
  };
  window.XewApp = api;

  // In iCUE auf die Einstellungen warten, damit gleich die richtige Ansicht startet
  var inICUE = typeof iCUE_initialized !== "undefined";
  if (params.get("view") || (inICUE && iCUE_initialized)) load(pick());
  else setTimeout(function () { if (!current) load(pick()); }, inICUE ? 2500 : 50);
})();
