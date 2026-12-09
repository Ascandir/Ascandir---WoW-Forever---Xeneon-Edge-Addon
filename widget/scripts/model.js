/* Ascandir - WoW Forever - Xeneon Edge: animiertes 3D-Charaktermodell.
 * Nutzt den Wowhead-Modellbetrachter (ZamModelViewer). Die Begleit-App lädt die Dateien
 * von wow.zamimg.com und speichert sie zwischen. Angelehnt an "wow-model-viewer"
 * von Miorey (ISC-Lizenz), hier als einfaches Skript ohne Module. */
(function () {
  "use strict";
  var D = window.XewData;
  var MV = D.BASE + "/modelviewer/";
  var CONTENT = MV + "classic/";

  // Teile der Charakteranpassung, die wir einstellen (klassische Modelle)
  var PARTS = {
    "Face": "face", "Skin Color": "skin", "Hair Style": "hairStyle", "Hair Color": "hairColor",
    "Facial Hair": "facialStyle", "Mustache": "facialStyle", "Beard": "facialStyle",
    "Sideburns": "facialStyle", "Face Shape": "facialStyle", "Eyebrow": "facialStyle"
  };

  // Ausrüstungsplatz -> Anzeigeplatz im Modellbetrachter
  function displaySlot(slot, invType) {
    switch (slot) {
      case 1: case 3: case 4: case 6: case 7: case 8: case 9: case 10: case 15: case 19: return slot;
      case 5: return invType === 20 ? 20 : 5;
      case 16: return 21;
      case 17: return 22;
      default: return null; // Hals, Ringe, Schmuck, Distanz werden nicht gezeigt
    }
  }

  function setupWH() {
    if (window.WH && window.WH.Wow) return;
    window.CONTENT_PATH = CONTENT;
    window.WH = window.WH || {};
    window.WH.debug = function () { };
    window.WH.defaultAnimation = "Stand";
    window.WH.WebP = { getImageExtension: function () { return ".webp"; } };
    window.WH.Wow = { Item: { INVENTORY_TYPE_SHOULDERS: 3, INVENTORY_TYPE_ROBE: 20, INVENTORY_TYPE_CHEST: 5 } };
  }

  var viewerLoad = null;
  function loadViewer() {
    if (window.ZamModelViewer) return Promise.resolve();
    if (viewerLoad) return viewerLoad;
    setupWH();
    viewerLoad = new Promise(function (resolve, reject) {
      var s = document.createElement("script");
      s.src = MV + "live/viewer/viewer.min.js";
      s.onload = function () { window.ZamModelViewer ? resolve() : reject(new Error("Viewer fehlt")); };
      s.onerror = function () { viewerLoad = null; reject(new Error("Viewer nicht ladbar")); };
      document.body.appendChild(s);
    });
    return viewerLoad;
  }

  var optionsCache = {};
  function raceOptions(raceGender) {
    if (optionsCache[raceGender]) return Promise.resolve(optionsCache[raceGender]);
    return fetch(CONTENT + "meta/charactercustomization/" + raceGender + ".json")
      .then(function (r) { if (!r.ok) throw new Error(); return r.json(); })
      .then(function (o) { o = o.data || o; optionsCache[raceGender] = o; return o; })
      .catch(function () { return null; });
  }

  function buildCustomization(full, appearance) {
    if (!full || !full.Options) return null;
    var list = [];
    Object.keys(PARTS).forEach(function (name) {
      var part = full.Options.find(function (o) { return o.Name === name; });
      if (!part || !part.Choices || !part.Choices.length) return;
      var idx = appearance[PARTS[name]] || 0;
      var choice = part.Choices[Math.min(idx, part.Choices.length - 1)];
      list.push({ optionId: part.Id, choiceId: choice.Id });
    });
    return list;
  }

  function choiceCount(full, key) {
    if (!full || !full.Options) return 0;
    var max = 0;
    Object.keys(PARTS).forEach(function (name) {
      if (PARTS[name] !== key) return;
      var part = full.Options.find(function (o) { return o.Name === name; });
      if (part && part.Choices) max = Math.max(max, part.Choices.length);
    });
    return max;
  }

  var itemCache = {};
  function itemDisplay(id) {
    if (itemCache[id] !== undefined) return Promise.resolve(itemCache[id]);
    return D.getJSON("/item/" + id).then(function (i) {
      itemCache[id] = i && i.displayId ? i : null;
      return itemCache[id];
    }).catch(function () { itemCache[id] = null; return null; });
  }

  var state = {
    viewer: null, key: null, container: null, busy: false, full: null,
    raceGender: null, appearance: {}, rotate: true, lastTouch: 0, anim: "Stand", error: null
  };

  function destroy() {
    if (state.viewer) {
      try { state.viewer.destroy && state.viewer.destroy(); } catch (e) { }
    }
    state.viewer = null;
    if (state.container) state.container.innerHTML = "";
  }

  function equipmentKey(snapshot, appearance) {
    var c = snapshot.char || {};
    var eq = (snapshot.equipment || []).map(function (e) { return e.slot + ":" + (e.id || 0); }).join(",");
    return [c.raceID, c.sex, eq, JSON.stringify(appearance || {})].join("|");
  }

  function show(container, snapshot, appearance, onStatus) {
    if (!snapshot || !snapshot.char) return;
    var key = equipmentKey(snapshot, appearance);
    if (state.viewer && state.key === key && state.container === container && container.firstChild) return;
    if (state.busy) return;
    state.busy = true;
    state.key = key;
    state.container = container;
    state.appearance = appearance || {};
    onStatus && onStatus("Lade 3D-Modell ...");

    var c = snapshot.char;
    var race = c.raceID || 1;
    var gender = c.sex === 3 ? 0 : 1;
    var raceGender = race * 2 - 1 + gender;
    state.raceGender = raceGender;

    var equip = (snapshot.equipment || []).filter(function (e) { return e.id && displaySlot(e.slot, e.invType); });

    loadViewer().then(function () {
      return Promise.all([raceOptions(raceGender), Promise.all(equip.map(function (e) { return itemDisplay(e.id); }))]);
    }).then(function (res) {
      var full = res[0];
      var infos = res[1];
      state.full = full;
      var items = [];
      equip.forEach(function (e, i) {
        var info = infos[i];
        if (!info) return;
        var invType = e.invType || info.inventorySlot;
        items.push([displaySlot(e.slot, invType), info.displayId]);
      });
      destroy();
      state.container = container;
      var w = container.clientWidth || 300, h = container.clientHeight || 400;
      var opts = {
        type: 2, contentPath: CONTENT, container: window.jQuery(container), aspect: w / h,
        hd: false, dataEnv: "classic", env: "classic", gameDataEnv: "classic",
        items: items, models: { id: raceGender, type: 16 }
      };
      var cust = buildCustomization(full, state.appearance);
      if (cust) opts.charCustomization = { options: cust };
      state.viewer = new window.ZamModelViewer(opts);
      state.error = null;
      onStatus && onStatus(null);
    }).catch(function (e) {
      state.error = e && e.message || "Fehler";
      state.key = null;
      onStatus && onStatus("3D-Modell nicht verfügbar (" + state.error + "). Läuft die Begleit-App mit Internet?");
    }).then(function () { state.busy = false; });
  }

  function actor() {
    var v = state.viewer;
    return v && v.renderer && v.renderer.actors && v.renderer.actors[0];
  }

  function setAnimation(name) {
    state.anim = name;
    var a = actor();
    try { if (a) a.setAnimation(name); } catch (e) { }
  }

  // langsames Drehen, solange niemand das Modell anfasst
  function tick() {
    var v = state.viewer;
    if (state.rotate && v && v.renderer && Date.now() - state.lastTouch > 6000) {
      try { v.renderer.azimuth = (v.renderer.azimuth || 0) + 0.004; } catch (e) { }
    }
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
  document.addEventListener("pointerdown", function () { state.lastTouch = Date.now(); }, true);

  window.XewModel = {
    show: show,
    destroy: function () { destroy(); state.key = null; },
    setAnimation: setAnimation,
    setRotate: function (on) { state.rotate = !!on; },
    choiceCount: function (key) { return choiceCount(state.full, key); },
    hasViewer: function () { return !!state.viewer; },
    state: state
  };
})();
