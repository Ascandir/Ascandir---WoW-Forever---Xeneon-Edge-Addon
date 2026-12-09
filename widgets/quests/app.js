/* Ascandir – WoW Forever – Quest-Widget: Questlog live (Fortschritt, abgeschlossen, verfolgt).
 * Titel und Zieltexte kommen aus der Addon-Datei, neue Quests bekommen ihren Namen von Wowhead. */
(function () {
  "use strict";
  var X = XEW, S = X.store, el = X.el, esc = X.esc;
  var trackedOnly = false;
  var app = document.getElementById("app");
  var frame = el("div", "frame"), title = el("div", "titlebar"), body = el("div", "body");
  var list = el("div", "quest-list scroll");
  body.appendChild(list);
  frame.appendChild(title); frame.appendChild(body); app.appendChild(frame);
  var names = {}, waiting = {};

  function questName(id) {
    if (names[id]) return names[id];
    if (!waiting[id]) {
      waiting[id] = true;
      X.getJSON("/quest/" + id).then(function (d) { names[id] = d.name; lastKey = ""; render(); }).catch(function () { });
    }
    return null;
  }

  function diffColor(ql, pl) {
    if (!ql || !pl) return "#ffd100";
    var d = ql - pl;
    if (d >= 5) return "#ff1a1a";
    if (d >= 3) return "#ff8040";
    if (d >= -2) return "#ffff00";
    var gray = pl <= 5 ? 0 : (pl <= 39 ? pl - Math.floor(pl / 10) - 5 : pl - Math.floor(pl / 5) - 1);
    return ql > gray ? "#40c040" : "#808080";
  }

  // Live-Questlog mit Texten aus der Addon-Datei zusammenführen
  function quests() {
    var l = S.live, s = S.snapshot, snap = {};
    (s && s.quests || []).forEach(function (q) { if (q.id) snap[q.id] = q; });
    if (l && l.quests && l.quests.length) {
      return l.quests.map(function (lq) {
        var sq = snap[lq.id] || {};
        var objs = lq.obj.map(function (o, i) {
          var so = (sq.objectives || [])[i] || {};
          var text = so.text ? so.text.replace(/\d+\s*\/\s*\d+/, o[0] + "/" + o[1]) : (o[1] > 1 ? "Ziel " + (i + 1) + ": " + o[0] + "/" + o[1] : "Ziel " + (i + 1));
          return { text: text, have: o[0], need: o[1], done: o[2] === 1 };
        });
        return {
          id: lq.id, title: sq.title || questName(lq.id) || ("Quest " + lq.id), level: sq.level, header: sq.header || "Neue Quests",
          complete: (lq.flags & 1) !== 0, tracked: (lq.flags & 2) !== 0, failed: (lq.flags & 4) !== 0, group: sq.group, objectives: objs
        };
      });
    }
    return s && s.quests || null;
  }

  var lastKey = "";
  function render() {
    var qs = quests();
    var key = JSON.stringify(qs) + trackedOnly;
    if (key === lastKey) return;
    lastKey = key;
    title.innerHTML = '<span class="ttl">Questlog</span><span class="left dim">' + (qs ? qs.length : 0) + "/25</span>";
    var right = el("span", "right");
    var b = el("button", "wow-btn" + (trackedOnly ? " active" : ""), "Nur verfolgte");
    b.addEventListener("click", function () { trackedOnly = !trackedOnly; lastKey = ""; render(); });
    right.appendChild(b); title.appendChild(right);
    var keep = list.scrollTop;
    list.innerHTML = "";
    if (!qs || !qs.length) {
      list.innerHTML = '<div class="empty-state"><div class="gold-txt big">Keine Quests</div><div class="dim">' + (S.connected ? "Questlog ist leer oder WoW läuft nicht." : "Begleit-App starten.") + "</div></div>";
      return;
    }
    var pl = X.character().level, header = null;
    qs.forEach(function (q, idx) {
      if (trackedOnly && !q.tracked) return;
      if (q.header !== header) { header = q.header; list.appendChild(el("div", "quest-zone", esc(header || "Sonstiges"))); }
      var objs = (q.objectives || []).map(function (o) {
        var bar = o.need > 1 && o.have != null ? '<div class="obj-bar"><div style="width:' + Math.min(100, o.have / o.need * 100) + '%"></div></div>' : "";
        return '<div class="obj' + (o.done ? " done" : "") + '">– ' + esc(o.text || "") + bar + "</div>";
      }).join("");
      list.appendChild(el("div", "quest" + (q.complete ? " complete" : ""),
        '<div class="quest-title" style="color:' + diffColor(q.level, pl) + '"><span class="qnum">' + (idx + 1) + "</span>" +
        (q.level ? "[" + q.level + (q.group ? "+" : "") + "] " : "") + esc(q.title) +
        (q.complete ? ' <span class="green-txt">(Abgeschlossen)</span>' : "") + (q.failed ? ' <span class="red-txt">(Fehlgeschlagen)</span>' : "") +
        (q.tracked ? ' <span class="tracked">◆</span>' : "") + "</div>" + objs));
    });
    list.scrollTop = keep;
  }

  X.on(function (k) { if (k === "resize") lastKey = ""; render(); });
  window.XewApp = { applySettings: function () { X.setScale(X.setting("uiScale", 100)); } };
  render();
  X.start({ live: 600 });
})();
