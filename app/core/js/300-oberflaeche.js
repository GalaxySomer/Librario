"use strict";

/* ================= Oberfläche: Adresszeile, Knöpfe, Startseite, Menüs ================= */
const App = {
  syncBar() {
    const t = Tabs.cur; if (!t) return;
    $("btnBack").disabled = !t.canBack; $("btnFwd").disabled = !t.canFwd;
    document.body.classList.toggle("loading", !!t.loading);
    if (document.activeElement !== $("addr")) $("addr").value = t.url || "";
    const sec = $("secure");
    sec.className = /^https:/i.test(t.url) ? "ok" : /^http:/i.test(t.url) && !/^http:\/\/(localhost|127\.0\.0\.1)/i.test(t.url) ? "warn" : "";
    sec.title = /^https:/i.test(t.url) ? "Verbindung ist sicher (" + hostOf(t.url) + ")" : sec.className === "warn" ? "Die Verbindung ist nicht verschlüsselt." : "";
    $("btnStar").classList.toggle("on", Bookmarks.has(t.url)); $("btnStar").textContent = Bookmarks.has(t.url) ? "★" : "☆";
    $("btnStar").hidden = !isWeb(t.url);
    const z = Math.round(Math.pow(1.2, t.zoom || 0) * 100);
    $("zoomChip").hidden = !t.zoom; $("zoomChip").textContent = z + " %"; $("zoomVal").textContent = z + " %";
  },
  syncView() {
    const t = Tabs.cur; if (!t) return;
    $("start").hidden = !!t.url;
    if (!t.url) Start.render();
    $("fail").hidden = !t.error;
    if (t.error) {
      $("failTitle").textContent = t.error.code === -105 ? "Adresse nicht gefunden" : t.error.code === -106 ? "Keine Internetverbindung" : "Seite nicht erreichbar";
      $("failText").textContent = (t.error.code === -105 ? "„" + hostOf(t.error.url) + "“ gibt es nicht oder ist gerade nicht erreichbar." : t.error.code === -106 ? "Prüfe WLAN oder Netzwerkkabel." : t.error.url || "") + " (" + (t.error.text || t.error.code) + ")";
    }
  },
  status: (() => { let tm = 0; return url => { clearTimeout(tm); const el = $("status"); if (!url) { tm = setTimeout(() => { el.hidden = true; }, 120); return; } el.textContent = url; el.hidden = false; }; })(),
  closeMenus() { document.querySelectorAll(".dd.open").forEach(d => d.classList.remove("open")); Ctx.hide(); Downloads.hidePanel(); },
  zoom(d) {
    const t = Tabs.cur; if (!t || !t.el || !t.ready) return;
    t.zoom = d === 0 ? 0 : Math.max(-6, Math.min(9, (t.zoom || 0) + d * 0.5));
    t.el.setZoomLevel(t.zoom); this.syncBar(); Tabs.save();
  },
  fullscreen() { if (Native && Native.fullscreen) Native.fullscreen(); else if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen(); },
  print() { const t = Tabs.cur; if (t && t.el && t.ready) t.el.print(); },
  devtools() { const t = Tabs.cur; if (t && t.el && t.ready) t.el.isDevToolsOpened() ? t.el.closeDevTools() : t.el.openDevTools(); },
  external() { const t = Tabs.cur; if (t && isWeb(t.url)) window.open(t.url, "_blank"); },
  focusAddr() { const a = $("addr"); a.focus(); a.select(); },
  async clearData() {
    const html = '<label class="chk"><input type="checkbox" data-k="history" checked> Verlauf</label><label class="chk"><input type="checkbox" data-k="cache" checked> Zwischengespeicherte Bilder und Dateien</label>' +
      '<label class="chk"><input type="checkbox" data-k="cookies"> Cookies (meldet dich auf Seiten ab)</label><label class="chk"><input type="checkbox" data-k="storage"> Gespeicherte Seitendaten</label>';
    const r = await ask("Browserdaten löschen", [], "Löschen", { html, danger: true, collect: b => [...b.querySelectorAll("input:checked")].map(x => x.dataset.k) });
    if (!r || !r.length) return;
    if (r.includes("history")) History.clear();
    if (HubWeb) { try { await HubWeb.clear(r.filter(k => k !== "history")); } catch (e) { return toast(e.message); } }
    toast("Gelöscht.");
  }
};

$("btnBack").onclick = () => { const t = Tabs.cur; if (t && t.el && t.canBack) t.el.goBack(); };
$("btnFwd").onclick = () => { const t = Tabs.cur; if (t && t.el && t.canFwd) t.el.goForward(); };
$("btnReload").onclick = e => { const t = Tabs.cur; if (!t || !t.el || !t.ready) return; if (t.loading) t.el.stop(); else if (e.shiftKey || e.ctrlKey) t.el.reloadIgnoringCache(); else t.el.reload(); };
$("btnHome").onclick = () => Tabs.home();
$("btnNewTab").onclick = () => Tabs.create("");
$("btnStar").onclick = () => Bookmarks.toggle(Tabs.cur);
$("zoomChip").onclick = () => App.zoom(0);
$("failRetry").onclick = () => { const t = Tabs.cur; if (t) Tabs.load(t, t.error && t.error.url || t.url); };

/* ================= Vorschläge: Suchvorschläge der Suchmaschine, Lesezeichen und Verlauf =================
   für die Adresszeile und das Suchfeld der Startseite. Suchvorschläge holt der HUB (hubWeb.suggest, ab 2.9.0). */
function Suggester(input, box, opts = {}) {
  const S = { items: [], sel: -1, seq: 0, typed: "" };
  const row = (x, i) => '<div class="sg' + (i === S.sel ? " on" : "") + '" data-i="' + i + '"><span class="k">' + x.k + '</span><span class="t">' + (x.html || esc(x.title)) + "</span>" + (x.u ? '<span class="u">' + esc(x.u) + "</span>" : "") + "</div>";
  const draw = () => { if (!S.items.length) return S.hide(); box.innerHTML = S.items.map(row).join(""); box.hidden = false; };
  // Treffer fett: der getippte Anfang normal, der Rest fett (wie in Chrome)
  const mark = (q, t) => t.toLowerCase().startsWith(q.toLowerCase()) ? esc(t.slice(0, q.length)) + "<b>" + esc(t.slice(q.length)) + "</b>" : esc(t);
  S.update = () => {
    const q = input.value.trim(); S.typed = input.value;
    if (!q) return S.hide();
    const eng = ENGINES[Opt.o.suche], url = toUrl(q), isLink = !url.startsWith(eng.url);
    const bm = opts.local === false ? [] : Bookmarks.all().filter(b => (b.url + " " + b.title).toLowerCase().includes(q.toLowerCase())).slice(0, 3).map(b => ({ k: "★", url: b.url, title: b.title, u: hostOf(b.url) }));
    const hi = opts.local === false ? [] : History.ranked(q).filter(h => !bm.some(b => b.url === h.url)).slice(0, 4 - bm.length).map(h => ({ k: "🕘", url: h.url, title: h.title || h.url, u: hostOf(h.url) }));
    const first = isLink ? { k: "↗", url, title: q, u: "öffnen", go: true } : { k: "🔍", url, title: q, u: eng.name + " – Suche", go: true };
    const keep = (S.items.filter(x => x.web && x.title.toLowerCase().startsWith(q.toLowerCase()) && x.title.toLowerCase() !== q.toLowerCase())).slice(0, 5);
    S.items = [first, ...keep, ...bm, ...hi]; S.sel = 0; draw();
    // Suchvorschläge der Suchmaschine (Einstellung „Suchvorschläge“)
    if (!HubWeb || !HubWeb.suggest || Opt.o.vorschlaege === "aus" || isLink && /^https?:|^\S+\.\S+$/.test(q)) return;
    const my = ++S.seq;
    clearTimeout(S.t);
    S.t = setTimeout(async () => {
      let list = [];
      try { list = await HubWeb.suggest(Opt.o.suche, q); } catch (e) { return; }
      if (my !== S.seq || input.value.trim() !== q || document.activeElement !== input) return;
      const web = list.filter(w => w && w.toLowerCase() !== q.toLowerCase()).slice(0, 6).map(w => ({ k: "🔍", url: eng.url + encodeURIComponent(w), title: w, html: mark(q, w), web: true }));
      S.items = [first, ...web, ...bm, ...hi]; if (S.sel >= S.items.length) S.sel = 0; draw();
    }, 110);
  };
  S.move = d => {
    if (!S.items.length) return;
    S.sel = (S.sel + d + S.items.length) % S.items.length;
    box.querySelectorAll(".sg").forEach((el, i) => el.classList.toggle("on", i === S.sel));
    const x = S.items[S.sel]; input.value = !x || x.go ? S.typed : x.web ? x.title : x.url;
  };
  S.hide = () => { box.hidden = true; S.items = []; S.sel = -1; S.seq++; };
  S.pick = () => { const x = S.sel >= 0 ? S.items[S.sel] : null; S.hide(); return x && !x.go ? x.url : input.value; };
  input.addEventListener("input", () => S.update());
  input.addEventListener("blur", () => setTimeout(() => S.hide(), 150));
  input.addEventListener("keydown", e => {
    if (e.key === "ArrowDown") { e.preventDefault(); if (box.hidden) S.update(); else S.move(1); }
    else if (e.key === "ArrowUp") { e.preventDefault(); S.move(-1); }
    else if (e.key === "Escape" && !box.hidden) { e.preventDefault(); e.stopPropagation(); input.value = S.typed; S.hide(); }
  });
  box.addEventListener("mousedown", e => { const el = e.target.closest(".sg"); if (!el) return; e.preventDefault(); const x = S.items[+el.dataset.i]; S.hide(); input.blur(); if (opts.go) opts.go(x.url); });
  return S;
}
const Suggest = Suggester($("addr"), $("suggest"), { go: url => Tabs.go(url) });
const StSuggest = Suggester($("stInput"), $("stSuggest"), { go: url => { $("stInput").value = ""; Tabs.go(url); } });
$("addr").addEventListener("focus", () => setTimeout(() => $("addr").select(), 0));
$("addr").addEventListener("blur", () => setTimeout(() => App.syncBar(), 160));
$("addr").addEventListener("keydown", e => {
  if (e.key === "Escape" && !e.defaultPrevented) { $("addr").value = Tabs.cur ? Tabs.cur.url : ""; $("addr").blur(); if (Tabs.cur && Tabs.cur.el) Tabs.cur.el.focus(); }
});
$("omni").addEventListener("submit", e => {
  e.preventDefault();
  const v = Suggest.pick(); $("addr").blur();
  Tabs.go(v);
});

/* ================= Suchen auf der Seite ================= */
const Find = {
  open() {
    const t = Tabs.cur; if (!t || !t.el || !t.ready) return;
    $("findbar").hidden = false; $("findIn").focus(); $("findIn").select();
    if ($("findIn").value) this.run(true);
  },
  run(forward, next) {
    const t = Tabs.cur, q = $("findIn").value; if (!t || !t.el || !t.ready) return;
    if (!q) { t.el.stopFindInPage("clearSelection"); $("findCount").textContent = ""; return; }
    // findNext: false ausdrücklich zu setzen unterdrückt in Electron das Ergebnis (found-in-page), daher nur bei „Weiter“ angeben
    t.el.findInPage(q, next ? { forward: forward !== false, findNext: true } : { forward: forward !== false });
  },
  result(t, r) { if (t !== Tabs.cur || !r || !r.finalUpdate && r.matches == null) return; $("findCount").textContent = r.matches ? r.activeMatchOrdinal + " von " + r.matches : "Keine Treffer"; },
  close(t) {
    t = t || Tabs.cur; $("findbar").hidden = true; $("findCount").textContent = "";
    if (t && t.el && t.ready) t.el.stopFindInPage("keepSelection");
  }
};
$("findIn").addEventListener("input", () => Find.run(true, false));
$("findIn").addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); Find.run(!e.shiftKey, true); } else if (e.key === "Escape") { Find.close(); if (Tabs.cur && Tabs.cur.el) Tabs.cur.el.focus(); } });
$("findNext").onclick = () => Find.run(true, true);
$("findPrev").onclick = () => Find.run(false, true);
$("findClose").onclick = () => Find.close();

/* ================= Kontextmenüs ================= */
const Ctx = {
  show(x, y, items) {
    const m = $("ctx");
    m.innerHTML = items.filter(Boolean).map((it, i) => it === "-" ? "<hr>" : '<button data-i="' + i + '"' + (it[2] === false ? " disabled" : "") + "><span>" + (it[3] || "") + "</span>" + esc(it[0]) + (it[4] ? "<small>" + esc(it[4]) + "</small>" : "") + "</button>").join("");
    const list = items.filter(Boolean);
    m.onclick = e => { const b = e.target.closest("button"); if (!b || b.disabled) return; this.hide(); list[+b.dataset.i][1](); };
    m.hidden = false;
    const r = m.getBoundingClientRect();
    m.style.left = Math.max(4, Math.min(x, innerWidth - r.width - 6)) + "px";
    m.style.top = Math.max(4, Math.min(y, innerHeight - r.height - 6)) + "px";
  },
  hide() { $("ctx").hidden = true; },
  // Rechtsklick in einer Webseite (Koordinaten kommen relativ zur Seite)
  page(t, p) {
    const wv = t.el, box = wv.getBoundingClientRect(), x = box.left + p.x, y = box.top + p.y;
    const items = [];
    if (p.linkURL && isWeb(p.linkURL)) items.push(["Link in neuem Tab öffnen", () => Tabs.create(p.linkURL, { active: false, after: t })], ["Link herunterladen …", () => wv.downloadURL(p.linkURL)], ["Link-Adresse kopieren", () => navigator.clipboard.writeText(p.linkURL)], "-");
    if (p.mediaType === "image" && p.srcURL) items.push(["Bild in neuem Tab öffnen", () => Tabs.create(p.srcURL, { active: false, after: t })], ["Bild speichern …", () => wv.downloadURL(p.srcURL), true, "⇩"], ["Bild kopieren", () => wv.copyImageAt(p.x, p.y)], ["Bildadresse kopieren", () => navigator.clipboard.writeText(p.srcURL)], "-");
    if ((p.mediaType === "video" || p.mediaType === "audio") && isWeb(p.srcURL)) items.push([p.mediaType === "video" ? "Video speichern …" : "Audio speichern …", () => wv.downloadURL(p.srcURL), true, "⇩"], "-");
    if (p.isEditable) items.push(["Rückgängig", () => wv.undo(), p.editFlags.canUndo, "", "Strg+Z"], ["Ausschneiden", () => wv.cut(), p.editFlags.canCut, "", "Strg+X"], ["Kopieren", () => wv.copy(), p.editFlags.canCopy, "", "Strg+C"], ["Einfügen", () => wv.paste(), p.editFlags.canPaste, "", "Strg+V"], ["Alles auswählen", () => wv.selectAll(), true, "", "Strg+A"], "-");
    else if (p.selectionText) {
      const s = p.selectionText.trim(), short = s.length > 28 ? s.slice(0, 26) + "…" : s;
      items.push(["Kopieren", () => wv.copy(), true, "", "Strg+C"], ["„" + short + "“ mit " + ENGINES[Opt.o.suche].name + " suchen", () => Tabs.create(toUrl(s.startsWith("http") ? s : s.replace(/\s+/g, " ")), { after: t })], "-");
    }
    if (p.misspelledWord && p.dictionarySuggestions && p.dictionarySuggestions.length) items.unshift(...p.dictionarySuggestions.slice(0, 4).map(w => [w, () => wv.replaceMisspelling(w), true, "✎"]), "-");
    if (!p.linkURL && !p.selectionText && !p.isEditable && p.mediaType === "none") items.push(["Zurück", () => wv.goBack(), t.canBack, "←", "Alt+←"], ["Vor", () => wv.goForward(), t.canFwd, "→", "Alt+→"], ["Neu laden", () => wv.reload(), true, "↻", "F5"], "-",
      ["Seite als Lesezeichen", () => Bookmarks.toggle(t), true, "☆", "Strg+D"], ["Drucken …", () => wv.print(), true, "🖨", "Strg+P"], ["Auf der Seite suchen", () => Find.open(), true, "🔍", "Strg+F"], "-");
    items.push(["Untersuchen", () => { wv.inspectElement(p.x, p.y); }, true, "⚒"]);
    while (items[0] === "-") items.shift();
    this.show(x, y, items);
  },
  tab(t, x, y) {
    this.show(x, y, [["Neuer Tab rechts daneben", () => Tabs.create("", { after: t }), true, "＋"], "-",
      ["Neu laden", () => t.el && t.ready && t.el.reload(), !!t.url, "↻"], ["Duplizieren", () => Tabs.create(t.url, { after: t }), !!t.url, "⧉"],
      ["Adresse kopieren", () => navigator.clipboard.writeText(t.url), !!t.url, "🔗"], ["Als Lesezeichen", () => Bookmarks.toggle(t), isWeb(t.url), "☆"], "-",
      ["Tab schließen", () => Tabs.close(t.id), true, "✕", "Strg+W"], ["Andere Tabs schließen", () => Tabs.list.filter(x => x !== t).forEach(x => Tabs.close(x.id)), Tabs.list.length > 1],
      ["Tabs rechts schließen", () => Tabs.list.slice(Tabs.list.indexOf(t) + 1).forEach(x => Tabs.close(x.id)), Tabs.list.indexOf(t) < Tabs.list.length - 1],
      ["Geschlossenen Tab öffnen", () => Tabs.reopen(), Tabs.closed.length > 0, "↶", "Strg+Umschalt+T"]]);
  }
};
document.addEventListener("mousedown", e => {
  if (!e.target.closest("#ctx")) Ctx.hide();
  if (!e.target.closest(".dd")) document.querySelectorAll(".dd.open").forEach(d => d.classList.remove("open"));
  if (!e.target.closest("#dlPanel") && !e.target.closest("#btnDl") && !e.target.closest(".modal") && !e.target.closest("#dlg")) Downloads.hidePanel();
});
window.addEventListener("blur", () => { Ctx.hide(); document.querySelectorAll(".dd.open").forEach(d => d.classList.remove("open")); });

/* ⋯-Menü */
$("btnMore").onclick = e => { e.stopPropagation(); Ctx.hide(); $("btnMore").parentElement.classList.toggle("open"); App.syncBar(); };
$("moreMenu").onclick = e => {
  const b = e.target.closest("button[data-m]"); if (!b) return;
  const m = b.dataset.m, keep = /^zoom/.test(m);
  if (!keep) $("btnMore").parentElement.classList.remove("open");
  ({ newtab: () => Tabs.create(""), reopen: () => Tabs.reopen(), history: () => HistoryDlg.open(), downloads: () => Downloads.showPanel(),
    bookmarks: () => Bookmarks.show(!Bookmarks.shown()), zoomin: () => App.zoom(1), zoomout: () => App.zoom(-1), fullscreen: () => App.fullscreen(),
    find: () => Find.open(), print: () => App.print(), external: () => App.external(), devtools: () => App.devtools(), folder: () => Folder.pick(), clear: () => App.clearData(),
    settings: () => { if (HubApp) HubApp.openSettings(); else toast("Einstellungen gibt es im HUB."); } })[m]();
};

/* ================= Tastenkürzel (auch wenn die Webseite den Fokus hat, über den HUB) ================= */
function onKey(k) {
  const key = k.key.length === 1 ? k.key.toLowerCase() : k.key, t = Tabs.cur;
  if (k.ctrl && !k.alt) {
    if (key === "l" && k.shift && SIDE) return HubSide.close(), true;   // daneben schließen
    if (key === "t" && k.shift) return Tabs.reopen(), true;
    if (key === "t" || key === "n") return Tabs.create(""), true;
    if (key === "w") return t && Tabs.close(t.id), true;
    if (key === "l" || key === "k" || key === "e") return App.focusAddr(), true;
    if (key === "r") return $("btnReload").dispatchEvent(new MouseEvent("click", { shiftKey: k.shift })), true;
    if (key === "f") return Find.open(), true;
    if (key === "d") return Bookmarks.toggle(t), true;
    if (key === "b" && k.shift) return Bookmarks.show(!Bookmarks.shown()), true;
    if (key === "j") return Downloads.togglePanel(), true;
    if (key === "h") return HistoryDlg.open(), true;
    if (key === "p") return App.print(), true;
    if (key === "Tab") return Tabs.step(k.shift ? -1 : 1), true;
    if (key === "PageDown") return Tabs.step(1), true;
    if (key === "PageUp") return Tabs.step(-1), true;
    if (key === "+" || key === "=") return App.zoom(1), true;
    if (key === "-") return App.zoom(-1), true;
    if (key === "0") return App.zoom(0), true;
    if (/^[1-9]$/.test(key)) return Tabs.nth(+key), true;
    return false;
  }
  if (k.alt && !k.ctrl) {
    if (key === "ArrowLeft") return $("btnBack").click(), true;
    if (key === "ArrowRight") return $("btnFwd").click(), true;
    if (key === "Home") return Tabs.home(), true;
    if (key === "d") return App.focusAddr(), true;
    return false;
  }
  if (key === "F5") return $("btnReload").dispatchEvent(new MouseEvent("click", { shiftKey: k.shift })), true;
  if (key === "F6") return App.focusAddr(), true;
  if (key === "F11") return App.fullscreen(), true;
  if (key === "F12") return App.devtools(), true;
  if (key === "BrowserBack") return $("btnBack").click(), true;
  if (key === "BrowserForward") return $("btnFwd").click(), true;
  if (key === "Escape") {
    if (!$("findbar").hidden) return Find.close(), true;
    if (t && t.loading && t.el && t.ready) return t.el.stop(), true;
  }
  return false;
}
document.addEventListener("keydown", e => {
  if (!$("dlg").hidden || !$("saveDlg").hidden) return;
  if (e.key === "Escape" && !$("histDlg").hidden) return HistoryDlg.close();
  if (onKey({ key: e.key, ctrl: e.ctrlKey || e.metaKey, shift: e.shiftKey, alt: e.altKey })) e.preventDefault();
});
if (HubWeb) HubWeb.onKey(k => { if ($("dlg").hidden && $("saveDlg").hidden) onKey(k); });
// Maustasten „Zurück“ und „Vor“
window.addEventListener("mouseup", e => { if (e.button === 3) $("btnBack").click(); if (e.button === 4) $("btnFwd").click(); });

/* ================= Startseite: Suche, deine Apps, Schnellzugriff, letzte Downloads ================= */
const QUICK_DEFAULT = [
  { url: "https://de.wikipedia.org/", title: "Wikipedia" }, { url: "https://www.deepl.com/translator", title: "DeepL" },
  { url: "https://www.geogebra.org/calculator", title: "GeoGebra" }, { url: "https://www.youtube.com/", title: "YouTube" },
  { url: "https://github.com/", title: "GitHub" }, { url: "https://docs.python.org/3/", title: "Python-Doku" }
];
const Start = {
  quick() { return prefs.get("quick", QUICK_DEFAULT); },
  render() {
    $("stEngine").textContent = ENGINES[Opt.o.suche].name;
    // Apps des HUB: ein Klick öffnet sie oder holt sie nach vorne
    let apps = [];
    try { apps = HubNav ? HubNav.list().apps.filter(a => a.id !== (Hub && Hub.app)) : []; } catch (e) {}
    $("stAppsSec").hidden = !apps.length;
    $("stApps").innerHTML = apps.map(a => '<button class="st-app" data-app="' + esc(a.id) + '"><img src="' + esc(a.icon) + '" alt=""><span><b>' + esc(a.name) + '</b><small class="' + (a.running ? "run" : "") + '">' + (a.running ? "Läuft" : "Öffnen") + "</small></span></button>").join("");
    $("stQuick").innerHTML = this.quick().map((q, i) => '<button class="qk" data-i="' + i + '" title="' + esc(q.url) + '"><span class="qi">' + (q.fav ? '<img src="' + esc(q.fav) + '" alt="">' : esc((q.title || hostOf(q.url))[0] || "•")) + "</span><span>" + esc(q.title || hostOf(q.url)) + '</span><span class="qx" title="Entfernen" data-x="' + i + '">✕</span></button>').join("");
    const dl = Downloads.list.filter(d => d.saved).slice(0, 4);
    $("stDlSec").hidden = !dl.length;
    $("stDl").innerHTML = dl.map(d => Downloads.itemHtml(d)).join("");
  },
  async add() {
    const t = Tabs.list.find(x => isWeb(x.url) && x !== Tabs.cur);
    const r = await ask("Zum Schnellzugriff hinzufügen", [{ label: "Name", value: t ? t.title : "" }, { label: "Adresse", value: t ? t.url : "", placeholder: "z. B. moodle.schule.de" }], "Hinzufügen");
    if (!r || !toUrl(r[1])) return;
    const q = this.quick(); q.push({ url: toUrl(r[1]), title: r[0].trim() || hostOf(toUrl(r[1])) }); prefs.set("quick", q); this.render();
  }
};
$("stSearch").addEventListener("submit", e => { e.preventDefault(); const v = StSuggest.pick(); $("stInput").value = ""; Tabs.go(v); });
$("stApps").addEventListener("click", e => { const b = e.target.closest("[data-app]"); if (b && HubNav) HubNav.open(b.dataset.app); });
$("stQuick").addEventListener("click", e => {
  const x = e.target.closest("[data-x]");
  if (x) { e.stopPropagation(); const q = Start.quick(); q.splice(+x.dataset.x, 1); prefs.set("quick", q); Start.render(); return; }
  const b = e.target.closest(".qk"); if (b) Tabs.go(Start.quick()[+b.dataset.i].url, { newTab: e.ctrlKey });
});
$("stAddQuick").onclick = () => Start.add();
$("stDlAll").onclick = () => Downloads.showPanel();

/* ================= Verlauf (Strg+H) ================= */
const HistoryDlg = {
  open() { $("histDlg").hidden = false; $("hiSearch").value = ""; this.render(); setTimeout(() => $("hiSearch").focus(), 20); },
  close() { $("histDlg").hidden = true; },
  render() {
    const q = $("hiSearch").value.trim().toLowerCase();
    const h = History.all().filter(x => !q || x.url.toLowerCase().includes(q) || (x.title || "").toLowerCase().includes(q)).slice(0, 600);
    const day = ts => { const d = new Date(ts), n = new Date(); const k = d.toDateString(); if (k === n.toDateString()) return "Heute"; n.setDate(n.getDate() - 1); if (k === n.toDateString()) return "Gestern"; return d.toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "long" }); };
    let last = "", out = "";
    for (const x of h) {
      const d = day(x.time); if (d !== last) { out += '<div class="hd">' + esc(d) + "</div>"; last = d; }
      out += '<div class="hr" data-url="' + esc(x.url) + '"><time>' + new Date(x.time).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" }) + "</time>" + favHtml(x.fav, x.url) +
        '<span class="t">' + esc(x.title || x.url) + '</span><span class="u">' + esc(hostOf(x.url)) + '</span><button class="ib sm" data-del="' + x.time + '" title="Aus dem Verlauf entfernen">✕</button></div>';
    }
    $("hiList").innerHTML = out || '<p class="small" style="text-align:center;padding:30px">' + (q ? "Nichts gefunden." : "Noch kein Verlauf.") + "</p>";
  }
};
$("hiSearch").addEventListener("input", () => HistoryDlg.render());
$("hiClose").onclick = () => HistoryDlg.close();
$("histDlg").addEventListener("mousedown", e => { if (e.target === $("histDlg")) HistoryDlg.close(); });
$("hiList").addEventListener("click", e => {
  const del = e.target.closest("[data-del]"); if (del) { History.remove(+del.dataset.del); HistoryDlg.render(); return; }
  const r = e.target.closest(".hr"); if (r) { HistoryDlg.close(); Tabs.go(r.dataset.url, { newTab: e.ctrlKey || !!(Tabs.cur && Tabs.cur.url) }); }
});
$("hiClear").onclick = async () => { if (await ask("Verlauf löschen", [], "Alles löschen", { text: "Der ganze Verlauf wird gelöscht.", danger: true })) { History.clear(); HistoryDlg.render(); } };
