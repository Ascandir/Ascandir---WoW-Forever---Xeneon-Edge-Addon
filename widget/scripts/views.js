/* Ascandir - WoW Forever - Xeneon Edge: Ansichten (Werte, Talente, Taschen, Damage-Meter) */
(function () {
  "use strict";
  var D = window.XewData, S = D.store;

  function el(tag, cls, html) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html != null) e.innerHTML = html;
    return e;
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }
  function fmtNum(n) {
    if (n == null) return "–";
    return Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  }
  function short(n) {
    if (n >= 1e6) return (n / 1e6).toFixed(2).replace(".", ",") + " Mio.";
    if (n >= 1e4) return (n / 1e3).toFixed(1).replace(".", ",") + "K";
    return fmtNum(n);
  }
  function pct(v) { return v == null ? "–" : v.toFixed(2).replace(".", ",") + "%"; }
  function money(copper) {
    copper = Math.max(0, Math.floor(copper || 0));
    var g = Math.floor(copper / 10000), s = Math.floor(copper / 100) % 100, c = copper % 100;
    var out = "";
    if (g) out += '<span class="coin gold">' + fmtNum(g) + "</span>";
    if (g || s) out += '<span class="coin silver">' + s + "</span>";
    out += '<span class="coin copper">' + c + "</span>";
    return '<span class="money">' + out + "</span>";
  }
  function qColor(q) { return D.QUALITY[q == null ? 1 : q] || "#fff"; }
  function initials(name) {
    return esc((name || "?").split(/\s+/).map(function (w) { return w.charAt(0); }).join("").slice(0, 2));
  }
  function iconHtml(url, name, cls) {
    if (url) return '<img class="icon ' + (cls || "") + '" src="' + url + '" alt="" draggable="false" />';
    return '<div class="icon placeholder ' + (cls || "") + '">' + initials(name) + "</div>";
  }

  /* ---------------------------------------------------------------- Tooltip */
  var tipTimer = null;
  function showTooltip(html, anchor) {
    var tip = document.getElementById("tooltip");
    tip.innerHTML = html;
    tip.hidden = false;
    var r = anchor.getBoundingClientRect();
    var tw = tip.offsetWidth, th = tip.offsetHeight;
    var x = r.right + 8, y = r.top;
    if (x + tw > innerWidth - 4) x = r.left - tw - 8;
    if (x < 4) x = 4;
    if (y + th > innerHeight - 4) y = innerHeight - th - 4;
    tip.style.left = x + "px";
    tip.style.top = Math.max(4, y) + "px";
    clearTimeout(tipTimer);
    tipTimer = setTimeout(hideTooltip, 6000);
  }
  function hideTooltip() { document.getElementById("tooltip").hidden = true; }
  document.addEventListener("pointerdown", function (e) {
    if (!e.target.closest || !e.target.closest("[data-tip]")) hideTooltip();
  });
  // Wowhead-Tooltiptext in schlichten Text umwandeln
  function wowheadText(html) {
    if (!html) return "";
    var div = document.createElement("div");
    div.innerHTML = html.replace(/<br\s*\/?>/gi, "\n").replace(/<\/(tr|div|p)>/gi, "\n");
    var lines = (div.textContent || "").split("\n").map(function (l) { return l.trim(); }).filter(Boolean);
    return lines.slice(1, 8).map(function (l) { return '<div class="tt-line">' + esc(l) + "</div>"; }).join("");
  }

  function header(title, right) {
    return '<div class="panel-head"><span class="panel-title">' + esc(title) + "</span>" + (right || "") + "</div>";
  }

  function emptyState(msg) {
    return '<div class="empty-state"><div class="gold-txt big">' + esc(msg || "Noch keine Daten") + "</div>" +
      '<div class="dim">Im Spiel <b>/xew</b> eingeben. Das speichert die Daten fürs Widget.</div></div>';
  }

  /* ---------------------------------------------------------------- Werte */
  function statRow(label, value, cls) {
    return '<div class="stat-row"><span class="stat-label">' + esc(label) + '</span><span class="stat-val ' + (cls || "") + '">' + value + "</span></div>";
  }

  function renderStats(box) {
    var s = S.snapshot;
    if (!s || !s.char) { box.innerHTML = header("Werte") + emptyState(); return; }
    var c = s.char;
    var color = D.CLASS_COLORS[c.classFile] || "#ffd100";
    var h = header("Werte");
    h += '<div class="char-ident"><div class="char-name" style="color:' + color + '">' + esc(c.name) + "</div>" +
      '<div class="char-sub">Stufe ' + c.level + " " + esc(c.race || "") + ' <span style="color:' + color + '">' + esc(c["class"] || "") + "</span></div>" +
      (c.guild ? '<div class="char-guild">&lt;' + esc(c.guild) + "&gt;</div>" : "") + "</div>";
    if (c.xpMax && c.level < (c.maxLevel || 60)) {
      var xp = c.xp / c.xpMax, rest = Math.min(1, xp + (c.rested || 0) / c.xpMax);
      h += '<div class="wow-bar xp"><div class="fill2" style="width:' + rest * 100 + '%"></div><div class="fill" style="width:' + xp * 100 + '%"></div>' +
        '<div class="txt">EP ' + (xp * 100).toFixed(1).replace(".", ",") + "%</div></div>";
    }
    h += '<div class="stat-scroll">';
    h += '<div class="stat-group"><div class="stat-head">Attribute</div>';
    [["str", "Stärke"], ["agi", "Beweglichkeit"], ["sta", "Ausdauer"], ["int", "Intelligenz"], ["spi", "Willenskraft"]].forEach(function (k) {
      var st = c.stats && c.stats[k[0]];
      if (!st) return;
      var cls = (st.plus || 0) > 0 ? "up" : ((st.minus || 0) < 0 ? "down" : "");
      h += statRow(st.label || k[1], fmtNum(st.value), cls);
    });
    h += statRow("Rüstung", fmtNum(c.armor));
    h += "</div>";
    h += '<div class="stat-group"><div class="stat-head">Nahkampf</div>';
    if (c.damage) h += statRow("Schaden", c.damage[0] + " – " + c.damage[1]);
    if (c.attackSpeed) h += statRow("Tempo", c.attackSpeed.toFixed(2).replace(".", ","));
    h += statRow("Angriffskraft", fmtNum(c.attackPower));
    h += statRow("Kritisch", pct(c.crit));
    h += "</div>";
    h += '<div class="stat-group"><div class="stat-head">Zauber &amp; Distanz</div>';
    h += statRow("Zaubermacht", fmtNum(c.spellPower));
    h += statRow("Heilung", fmtNum(c.healing));
    h += statRow("Zauberkrit", pct(c.spellCrit));
    h += statRow("Distanz-AK", fmtNum(c.rangedAttackPower));
    h += "</div>";
    h += '<div class="stat-group"><div class="stat-head">Verteidigung</div>';
    h += statRow("Leben", fmtNum(c.hpMax));
    h += statRow("Ausweichen", pct(c.dodge));
    h += statRow("Parieren", pct(c.parry));
    h += statRow("Blocken", pct(c.block));
    h += "</div>";
    if (c.resist) {
      var rn = [["Arkan", "#ffffff"], ["Feuer", "#ff5a3c"], ["Natur", "#5cd65c"], ["Frost", "#7fd4ff"], ["Schatten", "#b07cff"]];
      h += '<div class="resists">';
      c.resist.forEach(function (v, i) { h += '<div class="resist" style="--rc:' + rn[i][1] + '" title="' + rn[i][0] + '">' + v + "</div>"; });
      h += "</div>";
    }
    h += "</div>";
    h += '<div class="stat-foot">' + money(c.money) + (c.avgItemLevel ? '<span class="dim">Ø iLvl <b class="gold-txt">' + c.avgItemLevel + "</b></span>" : "") + "</div>";
    box.innerHTML = h;
  }

  /* ---------------------------------------------------------------- Talente */
  function renderTalents(box) {
    var s = S.snapshot;
    if (!s || !s.talents || !s.talents.trees || !s.talents.trees.length) { box.innerHTML = header("Talente") + emptyState("Keine Talentdaten"); return; }
    var spent = s.talents.trees.map(function (t) { return t.spent || 0; }).join(" / ");
    box.innerHTML = header("Talente", '<span class="panel-right"><span class="gold-txt">' + spent + "</span>" +
      (s.talents.unspent ? ' <span class="green-txt">+' + s.talents.unspent + " frei</span>" : "") + "</span>");
    var trees = el("div", "talent-trees");
    var maxTier = 7;
    s.talents.trees.forEach(function (t) { maxTier = Math.max(maxTier, t.tiers || 0); });
    s.talents.trees.forEach(function (tree) {
      var col = el("div", "talent-tree");
      col.appendChild(el("div", "tree-head", '<span class="tree-name">' + esc(tree.name) + '</span><span class="tree-points">' + (tree.spent || 0) + "</span>"));
      var grid = el("div", "tree-grid");
      grid.style.setProperty("--tiers", maxTier);
      var byPos = {};
      tree.talents.forEach(function (t) { byPos[t.tier + ":" + t.col] = t; });
      tree.talents.forEach(function (t) {
        if (!t.req) return;
        var src = byPos[t.req[0] + ":" + t.req[1]] || {};
        var a = el("div", "talent-arrow" + ((t.rank > 0 || (src.max && src.rank === src.max)) ? " lit" : ""));
        if (t.req[1] === t.col) {
          a.classList.add("v");
          a.style.gridColumn = String(t.col);
          a.style.gridRow = t.req[0] + " / " + (t.tier + 1);
        } else {
          a.classList.add("h");
          a.style.gridRow = String(t.tier);
          a.style.gridColumn = Math.min(t.req[1], t.col) + " / " + (Math.max(t.req[1], t.col) + 1);
        }
        grid.appendChild(a);
      });
      tree.talents.forEach(function (t) {
        var node = el("div", "talent " + (t.rank >= t.max ? "maxed" : (t.rank > 0 ? "partial" : "none")));
        node.style.gridRow = String(t.tier);
        node.style.gridColumn = String(t.col);
        node.innerHTML = iconHtml(t.spell ? D.spellIcon(t.spell) : null, t.name) + '<span class="rank">' + t.rank + "/" + t.max + "</span>";
        node.setAttribute("data-tip", "1");
        node.addEventListener("click", function () {
          showTooltip('<div class="tt-title">' + esc(t.name) + '</div><div class="tt-line tt-gold">Rang ' + t.rank + "/" + t.max + "</div>" +
            wowheadText(t.spell && D.tooltip("spell", t.spell)), node);
        });
        grid.appendChild(node);
      });
      col.appendChild(grid);
      trees.appendChild(col);
    });
    box.appendChild(trees);
  }

  /* ---------------------------------------------------------------- Taschen */
  var bagMode = "bags";
  function renderBags(box) {
    var s = S.snapshot;
    if (!s || !s.bags) { box.innerHTML = header("Taschen") + emptyState(); return; }
    var source = bagMode === "bank" && s.bank ? s.bank.bags : s.bags;
    var total = 0, free = 0;
    source.forEach(function (b) { if (!b.keyring) { total += b.size; free += b.free; } });
    box.innerHTML = header(bagMode === "bank" ? "Bank" : "Taschen",
      '<span class="panel-right"><span class="dim">' + (total - free) + "/" + total + "</span>" +
      (s.bank ? ' <button class="wow-btn small" data-act="bank">' + (bagMode === "bank" ? "Taschen" : "Bank") + "</button>" : "") + "</span>");
    var btn = box.querySelector('[data-act="bank"]');
    if (btn) btn.addEventListener("click", function () { bagMode = bagMode === "bank" ? "bags" : "bank"; renderBags(box); });
    var grid = el("div", "bag-grid");
    source.forEach(function (b) {
      if (b.keyring) return;
      var map = {};
      (b.items || []).forEach(function (it) { map[it.slot] = it; });
      for (var i = 1; i <= b.size; i++) {
        var it = map[i];
        var cell = el("div", "bag-slot");
        if (it) {
          cell.classList.add("filled", "q" + (it.q || 0));
          cell.style.setProperty("--q", qColor(it.q));
          cell.innerHTML = iconHtml(D.itemIcon(it.id), it.name) + (it.count > 1 ? '<span class="count">' + it.count + "</span>" : "");
          (function (item, node) {
            node.setAttribute("data-tip", "1");
            node.addEventListener("click", function () {
              var h = '<div class="tt-title" style="color:' + qColor(item.q) + '">' + esc(item.name || "Unbekannt") + "</div>";
              if (item.ilvl) h += '<div class="tt-line tt-gold">Gegenstandsstufe ' + item.ilvl + "</div>";
              if (item.count > 1) h += '<div class="tt-line">Anzahl: ' + item.count + "</div>";
              showTooltip(h, node);
            });
          })(it, cell);
        }
        grid.appendChild(cell);
      }
    });
    box.appendChild(grid);
    box.appendChild(el("div", "bag-foot", money(s.char && s.char.money) +
      (bagMode === "bank" && s.bank && s.bank.time ? '<span class="dim">Bank vom ' + new Date(s.bank.time * 1000).toLocaleDateString("de-DE") + "</span>" : "")));
  }

  /* ---------------------------------------------------------------- Damage-Meter */
  var meterKind = "dmg", meterSeg = "current";
  var BAR_COLORS = ["#c69b6d", "#3fc7eb", "#aad372", "#f48cba", "#fff468", "#8788ee", "#ff7c0a", "#0070dd"];

  function renderMeter(box) {
    var M = window.XewMeter;
    var seg = M.segment(meterSeg);
    var dur = M.duration(seg);
    var right = '<span class="panel-right">' +
      '<button class="wow-btn small' + (meterKind === "dmg" ? " active" : "") + '" data-k="dmg">Schaden</button>' +
      '<button class="wow-btn small' + (meterKind === "heal" ? " active" : "") + '" data-k="heal">Heilung</button>' +
      '<button class="wow-btn small' + (meterSeg === "current" ? " active" : "") + '" data-s="current">Kampf</button>' +
      '<button class="wow-btn small' + (meterSeg === "overall" ? " active" : "") + '" data-s="overall">Gesamt</button>' +
      '<button class="wow-btn small" data-reset="1" title="Zurücksetzen">↺</button></span>';
    box.innerHTML = header("Damage-Meter", right);
    box.querySelectorAll("[data-k]").forEach(function (b) { b.addEventListener("click", function () { meterKind = b.getAttribute("data-k"); renderMeter(box); }); });
    box.querySelectorAll("[data-s]").forEach(function (b) { b.addEventListener("click", function () { meterSeg = b.getAttribute("data-s"); renderMeter(box); }); });
    box.querySelector("[data-reset]").addEventListener("click", function () { M.resetAll(); });

    var rows = M.rows(seg, meterKind);
    var info = el("div", "meter-info");
    var mm = Math.floor(dur / 60), ss = Math.floor(dur % 60);
    var total = rows.reduce(function (a, r) { return a + r.value; }, 0);
    info.innerHTML = '<span>' + (seg && seg.start != null ? (mm + ":" + (ss < 10 ? "0" : "") + ss) : "–") + "</span>" +
      '<span class="gold-txt">' + short(total) + " · " + short(total / Math.max(1, dur)) + (meterKind === "heal" ? " HPS" : " DPS") + "</span>";
    box.appendChild(info);

    var list = el("div", "meter-list");
    if (!rows.length) {
      list.innerHTML = '<div class="empty-state small-empty"><div class="dim">' +
        (S.logPath ? "Noch kein Kampf aufgezeichnet." : "Warte auf das Kampflog … im Spiel einmal <b>/xew</b> eingeben.") + "</div></div>";
    }
    var top = rows.length ? rows[0].value : 1;
    var me = S.snapshot && S.snapshot.char;
    rows.slice(0, 12).forEach(function (r, i) {
      var isMe = me && r.name === me.name;
      var color = isMe ? (D.CLASS_COLORS[me.classFile] || "#ffd100") : BAR_COLORS[i % BAR_COLORS.length];
      var row = el("div", "meter-row");
      row.innerHTML = '<div class="meter-fill" style="width:' + (r.value / top * 100) + "%;background:linear-gradient(90deg," + color + "cc," + color + '66)"></div>' +
        '<span class="meter-name">' + (i + 1) + ". " + esc(r.name) + "</span>" +
        '<span class="meter-val">' + short(r.value) + " <span class=\"dim\">(" + short(r.perSec) + ", " + Math.round(r.value / Math.max(1, total) * 100) + "%)</span></span>";
      row.setAttribute("data-tip", "1");
      row.addEventListener("click", function () {
        var sp = Object.keys(r.spells).filter(function (k) { return k.indexOf(meterKind + ":") === 0; })
          .map(function (k) { return [k.slice(meterKind.length + 1), r.spells[k]]; })
          .sort(function (a, b) { return b[1] - a[1]; }).slice(0, 8);
        showTooltip('<div class="tt-title">' + esc(r.name) + "</div>" + sp.map(function (x) {
          return '<div class="tt-row"><span>' + esc(x[0]) + "</span><span>" + short(x[1]) + " (" + Math.round(x[1] / r.value * 100) + "%)</span></div>";
        }).join(""), row);
      });
      list.appendChild(row);
    });
    box.appendChild(list);
  }

  window.XewViews = {
    renderStats: renderStats, renderTalents: renderTalents, renderBags: renderBags, renderMeter: renderMeter,
    hideTooltip: hideTooltip
  };
})();
