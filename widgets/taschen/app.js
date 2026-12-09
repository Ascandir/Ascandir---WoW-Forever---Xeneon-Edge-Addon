/* Ascandir – WoW Forever – Taschen-Widget: alle Taschen live in einem Raster (Baganator-Stil), Bank aus dem letzten Besuch */
(function () {
  "use strict";
  var X = XEW, S = X.store, el = X.el, esc = X.esc;
  var mode = "bags";
  var app = document.getElementById("app");
  var frame = el("div", "frame");
  var title = el("div", "titlebar");
  var body = el("div", "body");
  frame.appendChild(title); frame.appendChild(body); app.appendChild(frame);

  // Live-Taschen (0-5) bevorzugen, sonst Addon-Datei
  function bags() {
    var l = S.live, s = S.snapshot;
    if (mode === "bank") {
      if (!s || !s.bank) return null;
      return s.bank.bags.map(function (b) {
        var slots = [];
        (b.items || []).forEach(function (it) { slots[it.slot - 1] = [it.id, it.q, it.count]; });
        return { size: b.size, item: 0, slots: slots };
      });
    }
    if (l && l.bags && l.bags.length) return l.bags.filter(function (b) { return b.bag <= 5 && b.size > 0; });
    if (!s || !s.bags) return null;
    return s.bags.filter(function (b) { return !b.keyring; }).map(function (b) {
      var slots = [];
      (b.items || []).forEach(function (it) { slots[it.slot - 1] = [it.id, it.q, it.count]; });
      return { size: b.size, item: 0, slots: slots };
    });
  }

  var lastKey = "";
  function render() {
    var list = bags();
    var key = mode + JSON.stringify(list) + (S.snapshotTime || 0) + Object.keys(S.live || {}).length;
    if (key === lastKey) return;
    lastKey = key;
    var c = X.character();
    var used = 0, total = 0;
    (list || []).forEach(function (b) { total += b.size; for (var i = 0; i < b.size; i++) if (b.slots[i]) used++; });
    title.innerHTML = '<span class="ttl">' + (mode === "bank" ? "Bank" : "Taschen") + "</span>" +
      '<span class="left dim small-t">' + used + "/" + total + "</span>" +
      '<span class="right">' + (S.snapshot && S.snapshot.bank ? '<button class="wow-btn" data-m="1">' + (mode === "bank" ? "Taschen" : "Bank") + "</button>" : "") + "</span>";
    var b = title.querySelector("[data-m]");
    if (b) b.addEventListener("click", function () { mode = mode === "bank" ? "bags" : "bank"; lastKey = ""; render(); });
    body.innerHTML = "";
    if (!list) {
      body.innerHTML = '<div class="empty-state"><div class="gold-txt big">Noch keine Taschen</div><div class="dim">WoW starten, die Begleit-App liest die Taschen dann live.</div></div>';
      return;
    }
    var grid = el("div", "bag-grid scroll");
    list.forEach(function (bag) {
      for (var i = 0; i < bag.size; i++) {
        var s = bag.slots[i];
        var cell = el("div", "slot bag-slot");
        if (s) {
          var id = s[0], q = s[1], count = s[2], it = X.item(id);
          cell.classList.add("filled", "q" + q);
          cell.style.setProperty("--q", X.qColor(q));
          cell.innerHTML = X.iconImg(id, it.name) + (count > 1 ? '<span class="count">' + count + "</span>" : "");
          (function (id, q, count, node) {
            node.setAttribute("data-tip", "1");
            node.addEventListener("click", function () {
              X.tooltip(X.itemTooltip(id, q, count > 1 ? '<div class="tt-line">Anzahl: ' + count + "</div>" : ""), node);
            });
          })(id, q, count, cell);
        }
        grid.appendChild(cell);
      }
    });
    body.appendChild(grid);
    var foot = el("div", "bag-foot", X.money(c.money) + (mode === "bank" && S.snapshot.bank.time ?
      '<span class="dim">Stand ' + new Date(S.snapshot.bank.time * 1000).toLocaleDateString("de-DE") + "</span>" : ""));
    body.appendChild(foot);
  }

  X.on(function (k) { if (k === "items" || k === "resize") lastKey = ""; render(); });
  window.XewApp = { applySettings: function () { X.setScale(X.setting("uiScale", 100)); } };
  render();
  X.start({ live: 400 });
})();
