/* Ascandir - WoW Forever - Xeneon Edge: Damage-Meter aus dem WoW-Kampflog.
 * Liest die Zeilen von WoWCombatLog-*.txt, zählt Schaden und Heilung der eigenen Gruppe
 * (Begleiter werden dem Besitzer zugerechnet) und teilt in Kämpfe auf. */
(function () {
  "use strict";

  var FIGHT_GAP = 6;          // Sekunden Pause = neuer Kampf
  var AFFIL_GROUP = 0x7;      // mine | party | raid
  var TYPE_PET = 0x3000;      // pet | guardian

  var DAMAGE = { SWING_DAMAGE: 0, RANGE_DAMAGE: 3, SPELL_DAMAGE: 3, SPELL_PERIODIC_DAMAGE: 3, SPELL_BUILDING_DAMAGE: 3, DAMAGE_SPLIT: 3, DAMAGE_SHIELD: 3 };
  var HEAL = { SPELL_HEAL: 3, SPELL_PERIODIC_HEAL: 3 };

  var owners = {};            // Begleiter-GUID -> Besitzer-GUID
  var names = {};             // GUID -> Name
  var advLen = {};            // Länge des Zusatzblocks (erweitertes Kampflog) je Ereignisart
  var overall = newSegment("Gesamt");
  var current = null;         // laufender Kampf
  var last = null;            // letzter abgeschlossener Kampf
  var lastTime = null;
  var dayOffset = 0;
  var listeners = [];

  function newSegment(label) {
    return { label: label, start: null, end: null, actors: {}, total: { dmg: 0, heal: 0 } };
  }

  // Kommagetrennte Felder, Anführungszeichen beachten
  function splitCsv(s) {
    var out = [], cur = "", q = false;
    for (var i = 0; i < s.length; i++) {
      var c = s.charAt(i);
      if (c === '"') { q = !q; continue; }
      if (c === "," && !q) { out.push(cur); cur = ""; continue; }
      cur += c;
    }
    out.push(cur);
    return out;
  }

  // "12/9 20:15:01.123" oder "12/9/2026 20:15:01.1234" -> Sekunden
  function parseTime(stamp) {
    var m = /(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(stamp);
    if (!m) return null;
    var t = (+m[1]) * 3600 + (+m[2]) * 60 + parseFloat(m[3]) + dayOffset;
    if (lastTime != null && t < lastTime - 3600) { dayOffset += 86400; t += 86400; } // Mitternacht
    return t;
  }

  function isFloat(v) { return /^-?\d+\.\d+$/.test(v); }

  // Zusatzblock finden: endet mit posX, posY, uiMapID, Blickrichtung, Stufe
  function findAdv(f, base, ev) {
    if (advLen[ev] !== undefined) return advLen[ev];
    var cands = [17, 16, 18, 19, 15];
    for (var i = 0; i < cands.length; i++) {
      var n = cands[i], end = base + n;
      if (end + 1 > f.length) continue;
      if (isFloat(f[end - 5]) && isFloat(f[end - 4]) && isFloat(f[end - 2]) && /^\d+$/.test(f[end - 1])) {
        advLen[ev] = n;
        return n;
      }
    }
    return 0; // kein erweitertes Kampflog
  }

  function actor(seg, guid) {
    var a = seg.actors[guid];
    if (!a) a = seg.actors[guid] = { guid: guid, name: names[guid] || "?", dmg: 0, heal: 0, overheal: 0, spells: {} };
    return a;
  }

  function add(t, guid, kind, amount, spell, over) {
    if (!current || t - current.end > FIGHT_GAP) {
      if (current) last = current;
      current = newSegment("Kampf");
      current.start = t;
    }
    current.end = t;
    if (overall.start == null) overall.start = t;
    overall.end = t;
    [current, overall].forEach(function (seg) {
      var a = actor(seg, guid);
      a.name = names[guid] || a.name;
      if (kind === "dmg") { a.dmg += amount; seg.total.dmg += amount; }
      else { a.heal += amount; a.overheal += over || 0; seg.total.heal += amount; }
      if (spell) {
        var key = kind + ":" + spell;
        a.spells[key] = (a.spells[key] || 0) + amount;
      }
    });
  }

  function shortName(n) { return String(n || "?").replace(/-.*$/, ""); }

  function handleLine(line) {
    if (!line) return;
    var sep = line.indexOf("  ");
    if (sep < 0) return;
    var f = splitCsv(line.slice(sep + 2));
    var ev = f[0];
    if (ev === "COMBAT_LOG_VERSION") { advLen = {}; return; }
    if (ev === "SPELL_SUMMON" && f.length > 6) {
      owners[f[5]] = f[1];
      names[f[1]] = shortName(f[2]);
      return;
    }
    var off = DAMAGE[ev];
    var kind = "dmg";
    if (off === undefined) { off = HEAL[ev]; kind = "heal"; }
    if (off === undefined) return;
    if (f.length < 12) return;
    var srcGUID = f[1], srcFlags = parseInt(f[3], 16) || 0;
    if (!(srcFlags & AFFIL_GROUP)) return;
    var t = parseTime(line.slice(0, sep));
    if (t == null) return;
    lastTime = t;

    var base = 9 + off;
    var adv = findAdv(f, base, ev);
    var guid = srcGUID;
    if (srcFlags & TYPE_PET) {
      // Zusatzblock gehört nur dann zum Begleiter, wenn er dessen GUID trägt
      var ownerGUID = (adv && f[base] === srcGUID) ? f[base + 1] : null;
      if (ownerGUID && ownerGUID !== "0000000000000000" && ownerGUID !== "0") owners[srcGUID] = ownerGUID;
      guid = owners[srcGUID] || srcGUID;
      if (guid === srcGUID) names[guid] = shortName(f[2]);
    } else {
      names[guid] = shortName(f[2]);
    }
    var amount = parseInt(f[base + adv], 10);
    if (!(amount > 0)) return;
    var spell = off ? f[10] : "Nahkampf";
    if (kind === "heal") {
      // Retail: amount, baseAmount, overheal, absorbed, crit | Classic: amount, overheal, absorbed, crit
      var suffix = f.length - (base + adv);
      var over = parseInt(f[base + adv + (suffix >= 5 ? 2 : 1)], 10) || 0;
      var eff = Math.max(0, amount - over);
      add(t, guid, "heal", eff, spell, over);
    } else {
      add(t, guid, "dmg", amount, spell);
    }
  }

  var dirty = false;
  function feed(lines) {
    for (var i = 0; i < lines.length; i++) {
      try { handleLine(lines[i]); } catch (e) { }
    }
    if (!dirty) {
      dirty = true;
      requestAnimationFrame(function () { dirty = false; listeners.forEach(function (fn) { fn(); }); });
    }
  }

  function duration(seg) {
    if (!seg || seg.start == null) return 0;
    return Math.max(1, seg.end - seg.start);
  }

  function rows(seg, kind) {
    if (!seg) return [];
    var dur = duration(seg);
    var list = Object.keys(seg.actors).map(function (g) {
      var a = seg.actors[g];
      var v = kind === "heal" ? a.heal : a.dmg;
      return { guid: g, name: a.name, value: v, perSec: v / dur, spells: a.spells };
    }).filter(function (r) { return r.value > 0; });
    list.sort(function (a, b) { return b.value - a.value; });
    return list;
  }

  window.XewMeter = {
    feed: feed,
    rows: rows,
    duration: duration,
    segment: function (which) {
      if (which === "overall") return overall;
      return current || last;
    },
    inCombat: function () { return !!(current && lastTime != null && (Date.now() - XewMeter._lastFeed) < FIGHT_GAP * 1000); },
    _lastFeed: 0,
    resetAll: function () {
      overall = newSegment("Gesamt");
      current = null; last = null;
      listeners.forEach(function (fn) { fn(); });
    },
    onUpdate: function (fn) { listeners.push(fn); },
    _handleLine: handleLine
  };
  var origFeed = feed;
  window.XewMeter.feed = function (lines) { window.XewMeter._lastFeed = Date.now(); origFeed(lines); };
})();
