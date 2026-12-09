/* Ascandir – WoW Forever – Damage-Meter-Widget: Schaden und Heilung der Gruppe live aus dem Kampflog
 * (die Begleit-App liest das Kampflog, das Addon schaltet es ein). */
(function () {
  "use strict";
  var X = XEW, S = X.store, el = X.el, esc = X.esc, short = X.short, M = window.XewMeter;
  var kind = "dmg", seg = "current";
  var COLORS = ["#c69b6d", "#3fc7eb", "#aad372", "#f48cba", "#fff468", "#8788ee", "#ff7c0a", "#0070dd"];
  var app = document.getElementById("app");
  var frame = el("div", "frame"), title = el("div", "titlebar"), body = el("div", "body");
  frame.appendChild(title); frame.appendChild(body); app.appendChild(frame);

  function btn(label, active, fn) {
    var b = el("button", "wow-btn" + (active ? " active" : ""), label);
    b.addEventListener("click", fn);
    return b;
  }

  function render() {
    var sg = M.segment(seg), dur = M.duration(sg), rows = M.rows(sg, kind);
    title.innerHTML = '<span class="ttl">' + (kind === "heal" ? "Heilung" : "Schaden") + "</span>";
    var left = el("span", "left"), right = el("span", "right");
    left.appendChild(btn("Schaden", kind === "dmg", function () { kind = "dmg"; render(); }));
    left.appendChild(btn("Heilung", kind === "heal", function () { kind = "heal"; render(); }));
    right.appendChild(btn("Kampf", seg === "current", function () { seg = "current"; render(); }));
    right.appendChild(btn("Gesamt", seg === "overall", function () { seg = "overall"; render(); }));
    right.appendChild(btn("↺", false, function () { M.resetAll(); }));
    title.appendChild(left); title.appendChild(right);
    body.innerHTML = "";
    var total = rows.reduce(function (a, r) { return a + r.value; }, 0);
    var mm = Math.floor(dur / 60), ss = Math.floor(dur % 60);
    body.appendChild(el("div", "meter-info", "<span>" + (sg && sg.start != null ? mm + ":" + (ss < 10 ? "0" : "") + ss : "–") + "</span>" +
      '<span class="gold-txt">' + short(total) + " · " + short(total / Math.max(1, dur)) + (kind === "heal" ? " HPS" : " DPS") + "</span>"));
    var list = el("div", "meter-list scroll");
    if (!rows.length) {
      list.innerHTML = '<div class="empty-state"><div class="dim">' +
        (S.live && S.live.combatLog ? "Noch kein Kampf." : "Warte auf das Kampflog … (das Addon schaltet es beim Login ein)") + "</div></div>";
    }
    var top = rows.length ? rows[0].value : 1, me = X.character();
    rows.forEach(function (r, i) {
      var color = me.name && r.name === me.name ? me.color : COLORS[i % COLORS.length];
      var row = el("div", "meter-row");
      row.innerHTML = '<div class="meter-fill" style="width:' + (r.value / top * 100) + "%;background:linear-gradient(90deg," + color + "dd," + color + '77)"></div>' +
        '<span class="meter-name">' + (i + 1) + ". " + esc(r.name) + '</span><span class="meter-val">' + short(r.value) +
        ' <span class="dim">(' + short(r.perSec) + ", " + Math.round(r.value / Math.max(1, total) * 100) + "%)</span></span>";
      row.setAttribute("data-tip", "1");
      row.addEventListener("click", function () {
        var sp = Object.keys(r.spells).filter(function (k) { return k.indexOf(kind + ":") === 0; })
          .map(function (k) { return [k.slice(kind.length + 1), r.spells[k]]; }).sort(function (a, b) { return b[1] - a[1]; }).slice(0, 10);
        X.tooltip('<div class="tt-title">' + esc(r.name) + "</div>" + sp.map(function (x) {
          return '<div class="tt-row"><span>' + esc(x[0]) + "</span><span>" + short(x[1]) + " (" + Math.round(x[1] / r.value * 100) + "%)</span></div>";
        }).join(""), row);
      });
      list.appendChild(row);
    });
    body.appendChild(list);
  }

  // Kampflog von der Begleit-App holen (nur neue Zeilen)
  var after = -1;
  function poll() {
    X.getJSON("/combatlog?after=" + after).then(function (d) {
      if (d.reset && after >= 0) M.resetAll();
      after = d.next;
      if (d.lines && d.lines.length) M.feed(d.lines);
    }).catch(function () { }).then(function () { setTimeout(poll, document.hidden ? 4000 : 1000); });
  }

  M.onUpdate(render);
  X.on(function (k) { if (k === "snapshot" || k === "resize") render(); });
  window.XewApp = { applySettings: function () { X.setScale(X.setting("uiScale", 100)); } };
  render();
  X.start({ live: 2000 });
  poll();
})();
