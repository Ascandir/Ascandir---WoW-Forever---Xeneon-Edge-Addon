/* Ascandir – WoW Forever – Xeneon Edge: animiertes 3D-Charaktermodell (Wowhead-Modellbetrachter).
 * Die Begleit-App lädt die Modelldateien und speichert sie zwischen. Drehen per Wischen (Touch/Maus).
 * Einbindung angelehnt an "wow-model-viewer" von Miorey (ISC-Lizenz). */
(function () {
  "use strict";
  var MV = XEW.BASE + "/modelviewer/";
  var CONTENT = MV + "classic/";

  var PARTS = {
    "Face": "face", "Skin Color": "skin", "Hair Style": "hairStyle", "Hair Color": "hairColor",
    "Facial Hair": "facialStyle", "Mustache": "facialStyle", "Beard": "facialStyle",
    "Sideburns": "facialStyle", "Face Shape": "facialStyle", "Eyebrow": "facialStyle"
  };

  function displaySlot(slot, invType) {
    switch (slot) {
      case 1: case 3: case 4: case 6: case 7: case 8: case 9: case 10: case 15: case 19: return slot;
      case 5: return invType === 20 ? 20 : 5;
      case 16: return 21;
      case 17: return 22;
      default: return null;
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
      s.onerror = function () { viewerLoad = null; reject(new Error("keine Verbindung zu Wowhead")); };
      document.body.appendChild(s);
    });
    return viewerLoad;
  }

  var optionsCache = {};
  function raceOptions(rg) {
    if (optionsCache[rg]) return Promise.resolve(optionsCache[rg]);
    return fetch(CONTENT + "meta/charactercustomization/" + rg + ".json")
      .then(function (r) { if (!r.ok) throw new Error(); return r.json(); })
      .then(function (o) { o = o.data || o; optionsCache[rg] = o; return o; })
      .catch(function () { return null; });
  }

  function customization(full, ap) {
    if (!full || !full.Options) return null;
    var list = [];
    Object.keys(PARTS).forEach(function (name) {
      var part = full.Options.find(function (o) { return o.Name === name; });
      if (!part || !part.Choices || !part.Choices.length) return;
      var idx = ap[PARTS[name]] || 0;
      var ch = part.Choices[Math.min(idx, part.Choices.length - 1)];
      list.push({ optionId: part.Id, choiceId: ch.Id });
    });
    return list;
  }

  function choiceCount(full, key) {
    if (!full || !full.Options) return 0;
    var m = 0;
    Object.keys(PARTS).forEach(function (name) {
      if (PARTS[name] !== key) return;
      var part = full.Options.find(function (o) { return o.Name === name; });
      if (part && part.Choices) m = Math.max(m, part.Choices.length);
    });
    return m;
  }

  var itemCache = {};
  function itemDisplay(id) {
    if (itemCache[id] !== undefined) return Promise.resolve(itemCache[id]);
    return XEW.getJSON("/item/" + id + "?model=1").then(function (i) {
      itemCache[id] = i && i.displayId ? i : null;
      return itemCache[id];
    }).catch(function () { return null; });
  }

  var st = { viewer: null, key: null, host: null, busy: false, full: null, rotate: true, lastTouch: 0, anim: "Stand", pending: null };

  function destroy() {
    if (st.viewer) { try { st.viewer.destroy && st.viewer.destroy(); } catch (e) { } }
    st.viewer = null;
    if (st.host) st.host.innerHTML = "";
  }

  // gear: [{slot, id, invType}], ident: {race, sex}, ap: Aussehen
  function show(host, ident, gear, ap, onStatus) {
    var key = [ident.race, ident.sex, gear.map(function (g) { return g.slot + ":" + g.id; }).join(","), JSON.stringify(ap || {})].join("|");
    if (st.viewer && st.key === key && st.host === host && host.firstChild) return;
    if (st.busy) { st.pending = [host, ident, gear, ap, onStatus]; return; }
    st.busy = true; st.key = key; st.host = host;
    onStatus && onStatus("Lade 3D-Modell …");
    var race = ident.race || 1, gender = ident.sex === 3 ? 0 : 1, rg = race * 2 - 1 + gender;
    var equip = gear.filter(function (g) { return g.id && displaySlot(g.slot, g.invType); });
    loadViewer().then(function () {
      return Promise.all([raceOptions(rg), Promise.all(equip.map(function (g) { return itemDisplay(g.id); }))]);
    }).then(function (res) {
      st.full = res[0];
      var items = [];
      equip.forEach(function (g, i) {
        var info = res[1][i];
        if (info) items.push([displaySlot(g.slot, g.invType || info.inventorySlot), info.displayId]);
      });
      destroy();
      st.host = host;
      var w = host.clientWidth || 300, h = host.clientHeight || 400;
      var opts = {
        type: 2, contentPath: CONTENT, container: window.jQuery(host), aspect: w / h, hd: false,
        dataEnv: "classic", env: "classic", gameDataEnv: "classic", items: items, models: { id: rg, type: 16 }
      };
      var cust = customization(st.full, ap || {});
      if (cust) opts.charCustomization = { options: cust };
      st.viewer = new window.ZamModelViewer(opts);
      onStatus && onStatus(null);
    }).catch(function (e) {
      st.key = null;
      onStatus && onStatus("3D-Modell nicht verfügbar (" + (e && e.message || "Fehler") + ").");
    }).then(function () {
      st.busy = false;
      if (st.pending) { var p = st.pending; st.pending = null; show.apply(null, p); }
    });
  }

  function renderer() { return st.viewer && st.viewer.renderer; }

  // Drehen per Wischen: eigene Behandlung, damit Touch zuverlässig funktioniert
  function enableDrag(el) {
    var down = false, lastX = 0;
    el.style.touchAction = "none";
    el.addEventListener("pointerdown", function (e) {
      down = true; lastX = e.clientX; st.lastTouch = Date.now();
      try { el.setPointerCapture(e.pointerId); } catch (x) { }
      e.stopPropagation(); e.preventDefault();
    }, true);
    el.addEventListener("pointermove", function (e) {
      if (!down) return;
      var r = renderer();
      if (r) { try { r.azimuth = (r.azimuth || 0) - (e.clientX - lastX) * 0.012; } catch (x) { } }
      lastX = e.clientX; st.lastTouch = Date.now();
      e.stopPropagation(); e.preventDefault();
    }, true);
    function up(e) { down = false; st.lastTouch = Date.now(); e.stopPropagation(); }
    el.addEventListener("pointerup", up, true);
    el.addEventListener("pointercancel", up, true);
    ["mousedown", "mousemove", "touchstart", "touchmove", "wheel"].forEach(function (t) {
      el.addEventListener(t, function (e) { e.stopPropagation(); if (t !== "wheel") e.preventDefault(); }, { capture: true, passive: false });
    });
  }

  function tick() {
    var r = renderer();
    if (st.rotate && r && Date.now() - st.lastTouch > 8000) { try { r.azimuth = (r.azimuth || 0) + 0.003; } catch (e) { } }
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);

  window.XewModel = {
    show: show, enableDrag: enableDrag,
    destroy: function () { destroy(); st.key = null; },
    setAnimation: function (name) {
      st.anim = name;
      try { var a = renderer() && renderer().actors && renderer().actors[0]; if (a) a.setAnimation(name); } catch (e) { }
    },
    setRotate: function (on) { st.rotate = !!on; },
    choiceCount: function (k) { return choiceCount(st.full, k); },
    state: st
  };
})();
