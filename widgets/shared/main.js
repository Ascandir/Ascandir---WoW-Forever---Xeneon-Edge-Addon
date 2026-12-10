/* Ascandir – WoW Forever: ein Widget für alle Ansichten.
 * Die Einstellung "anzeige" (iCUE) wählt (nicht "view" – den Namen nutzt iCUE selbst), welche Ansicht startet. Ändert sie sich, lädt das Widget neu.
 * Für die Browser-Vorschau geht auch ?view=char|bags|map|damage|quests */
(function () {
  "use strict";
  var params = new URLSearchParams(location.search);
  var current = null, viewApply = null;

  // Anzeige-Namen aus der iCUE-Einstellung -> interne Ansicht
  var NAMES = { "Charakter": "char", "Taschen": "bags", "Karte": "map", "Damage-Meter": "damage", "Quests": "quests" };
  function pick() {
    var v = params.get("view") || String(XEW.setting("anzeige", "Charakter"));
    return NAMES[v] || v;
  }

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
