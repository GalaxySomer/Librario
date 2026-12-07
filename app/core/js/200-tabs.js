"use strict";

/* ================= Tabs: jede Seite in einem eigenen <webview> ================= */
const Tabs = {
  list: [], cur: null, seq: 0, closed: [],
  get(id) { return this.list.find(t => t.id === id) || null; },
  byGuest(gid) { return this.list.find(t => t.guest === gid) || null; },

  create(url, o = {}) {
    const t = { id: ++this.seq, url: url || "", title: url ? hostOf(url) || url : "Neuer Tab", fav: null, loading: false, el: null, ready: false, guest: null,
      canBack: false, canFwd: false, zoom: 0, audible: false, error: null };
    const at = o.after ? this.list.indexOf(o.after) + 1 : this.list.length;
    // neue Tabs aus einer Seite kommen direkt hinter diese (und hinter ihre bisherigen Kinder)
    let i = at; if (o.after) while (i < this.list.length && this.list[i].opener === o.after.id) i++;
    if (o.after) t.opener = o.after.id;
    this.list.splice(o.after ? i : at, 0, t);
    if (url) this.load(t, url);
    if (o.active !== false) this.select(t.id); else this.render();
    this.save();
    return t;
  },
  // Webview erst anlegen, wenn der Tab eine Seite zeigt
  mount(t) {
    if (t.el) return t.el;
    if (!DESKTOP) return null;
    const wv = document.createElement("webview");
    wv.setAttribute("allowpopups", "");
    wv.className = t === this.cur ? "" : "off";
    t.el = wv;
    const on = (ev, fn) => wv.addEventListener(ev, e => { try { fn(e); } catch (er) { console.error(er); } });
    on("dom-ready", () => { if (!t.ready) { t.ready = true; t.guest = wv.getWebContentsId(); if (t.zoom) wv.setZoomLevel(t.zoom); } this.nav(t); });
    on("did-start-loading", () => { t.loading = true; t.error = null; this.changed(t); });
    on("did-stop-loading", () => { t.loading = false; try { const ti = wv.getTitle(); if (ti && !/^https?:\/\//.test(ti)) t.title = ti; } catch (e) {} this.nav(t); this.changed(t); Pass.scan(t); });
    on("did-navigate", e => { if (hostOf(e.url) !== hostOf(t.url)) { t.logins = null; t.pw = 0; } t.url = e.url; t.error = null; t.fav = null; this.nav(t); History.add(t); this.changed(t); this.save(); });
    on("did-navigate-in-page", e => { if (!e.isMainFrame) return; t.url = e.url; this.nav(t); History.add(t); this.changed(t); this.save(); setTimeout(() => Pass.scan(t), 400); });
    // Anmeldung abgeschickt (Meldung aus PW_SCAN, siehe 500-passwoerter.js)
    on("console-message", e => { const m = e.message || ""; if (m.startsWith(PW_TOKEN)) { try { Pass.captured(t, JSON.parse(m.slice(PW_TOKEN.length))); } catch (er) {} } });
    on("page-title-updated", e => { t.title = e.title || hostOf(t.url); History.title(t); this.changed(t); this.save(); });
    on("page-favicon-updated", e => { t.fav = (e.favicons || []).find(f => /^https?:|^data:image\//.test(f)) || null; History.title(t); Bookmarks.touch(t); this.changed(t); });
    on("did-fail-load", e => {
      if (!e.isMainFrame || e.errorCode === -3) return;   // -3: abgebrochen (z. B. neuer Klick), kein Fehler
      t.error = { code: e.errorCode, text: e.errorDescription, url: e.validatedURL }; t.loading = false;
      this.changed(t);
    });
    on("update-target-url", e => { if (t === this.cur) App.status(e.url); });
    on("found-in-page", e => Find.result(t, e.result));
    on("context-menu", e => Ctx.page(t, e.params));
    on("media-started-playing", () => { t.audible = true; this.renderOne(t); });
    on("media-paused", () => { t.audible = false; this.renderOne(t); });
    on("close", () => this.close(t.id));   // Seite ruft window.close() auf
    on("enter-html-full-screen", () => document.body.classList.add("fullscreen"));
    on("leave-html-full-screen", () => document.body.classList.remove("fullscreen"));
    on("focus", () => { Suggest.hide(); StSuggest.hide(); App.closeMenus(); });
    $("views").appendChild(wv);
    return wv;
  },
  load(t, url) {
    t.url = url; t.error = null;
    if (!DESKTOP) { window.open(url, "_blank", "noopener"); toast("Ohne HUB öffnet sich die Seite im Browser."); return; }
    const wv = this.mount(t);
    if (t.ready) wv.loadURL(url).catch(() => {});   // Fehler meldet did-fail-load
    else wv.src = url;
    t.title = hostOf(url) || url; t.loading = true;
    this.changed(t);
  },
  // Zurück/Vor-Status übernehmen
  nav(t) {
    if (!t.el || !t.ready) return;
    try { t.canBack = t.el.canGoBack(); t.canFwd = t.el.canGoForward(); t.loading = t.el.isLoading(); } catch (e) {}
    if (t === this.cur) App.syncBar();
  },
  select(id) {
    const t = this.get(id); if (!t) return;
    const prev = this.cur;
    this.cur = t;
    if (prev && prev !== t) { Find.close(prev); if (prev.el) prev.el.classList.add("off"); }
    if (t.el) t.el.classList.remove("off");
    this.render(); App.syncBar(); App.syncView(); Pass.sync();
    if (!t.url) setTimeout(() => $("stInput").focus(), 0);
    else if (t.el && document.activeElement !== $("addr")) setTimeout(() => t.el.focus(), 0);
  },
  close(id, byMouse) {
    const t = this.get(id); if (!t) return;
    const i = this.list.indexOf(t);
    if (t.url) { this.closed.push({ url: t.url, title: t.title, index: i }); if (this.closed.length > 25) this.closed.shift(); }
    this.lastClose = Date.now();
    // letzter Tab: kein leeres Fenster, sondern wieder die Startseite
    if (this.list.length === 1) { this.cur = t; this.home(); Find.close(t); this.render(); setTimeout(() => $("stInput").focus(), 0); return; }
    // mit der Maus geschlossen: Breite der Tabs festhalten, damit das nächste ✕ unter dem Mauszeiger liegt (wie in Chrome)
    if (byMouse) { const el = $("tabs").querySelector('[data-id="' + t.id + '"]'); if (el) this.fixW = el.getBoundingClientRect().width; }
    this.list.splice(i, 1);
    if (t.el) t.el.remove();
    t.el = null;
    if (this.cur === t) {
      // wie Chrome: zum Tab, aus dem er geöffnet wurde, sonst rechts daneben
      const op = t.opener && this.get(t.opener);
      this.select((op && i === this.list.indexOf(op) + 1 ? op : this.list[Math.min(i, this.list.length - 1)]).id);
    } else this.render();
    this.save();
  },
  reopen() {
    const c = this.closed.pop(); if (!c) return toast("Kein geschlossener Tab.");
    const t = this.create(c.url, { active: true });
    this.list.splice(this.list.indexOf(t), 1); this.list.splice(Math.min(c.index, this.list.length), 0, t);
    this.render(); this.save();
  },
  move(id, to) {
    const t = this.get(id), i = this.list.indexOf(t); if (!t || i === to) return;
    this.list.splice(i, 1); this.list.splice(to > i ? to - 1 : to, 0, t);
    this.render(); this.save();
  },
  step(d) { const i = this.list.indexOf(this.cur); this.select(this.list[(i + d + this.list.length) % this.list.length].id); },
  nth(n) { const t = n === 9 ? this.list[this.list.length - 1] : this.list[n - 1]; if (t) this.select(t.id); },
  // Navigation im aktuellen Tab
  go(text, o = {}) {
    const url = toUrl(text); if (!url) return;
    let t = this.cur;
    if (o.newTab || !t) t = this.create(url, { active: o.active !== false, after: this.cur });
    else this.load(t, url);
    App.syncBar(); App.syncView();
    if (t.el && o.active !== false) setTimeout(() => t.el.focus(), 0);
  },
  home() { const t = this.cur; if (!t) return; if (t.el) { t.el.remove(); t.el = null; t.ready = false; t.guest = null; } Object.assign(t, { url: "", title: "Neuer Tab", fav: null, loading: false, error: null, canBack: false, canFwd: false }); this.changed(t); App.syncView(); this.save(); },
  changed(t) {
    this.renderOne(t);
    if (t === this.cur) { App.syncBar(); App.syncView(); }
  },
  iconHtml(t) { return t.loading ? '<span class="spin"></span>' : !t.url ? '<span class="fav"><img src="core/assets/librario.svg" alt=""></span>' : '<span class="fav">' + favHtml(t.fav, t.url) + "</span>"; },
  html(t) {
    return '<span class="ic">' + this.iconHtml(t) + '</span><span class="tt">' + esc(t.title || t.url || "Neuer Tab") + '</span><span class="snd"' + (t.audible ? "" : " hidden") + '>🔊</span><button class="x" title="Tab schließen (Strg+W)">✕</button>';
  },
  // nur Symbol und Titel ändern: der ✕-Knopf bleibt dasselbe Element, sonst geht ein Klick darauf verloren, während die Seite lädt
  renderOne(t) {
    const el = $("tabs").querySelector('[data-id="' + t.id + '"]');
    if (!el) return;
    const ic = this.iconHtml(t), title = t.title || t.url || "Neuer Tab";
    if (el._ic !== ic) { el._ic = ic; el.querySelector(".ic").innerHTML = ic; }
    if (el.querySelector(".tt").textContent !== title) el.querySelector(".tt").textContent = title;
    el.querySelector(".snd").hidden = !t.audible;
    el.title = (t.title || "") + (t.url ? "\n" + t.url : "");
    if (t === this.cur) document.title = (t.title || "Neuer Tab") + " – Librario";
  },
  render() {
    const box = $("tabs");
    box.innerHTML = this.list.map(t => '<div class="tab' + (t === this.cur ? " on" : "") + '" role="tab" draggable="true" data-id="' + t.id + '"' + (this.fixW ? ' style="flex:0 0 ' + this.fixW + 'px"' : "") + ">" + this.html(t) + "</div>").join("");
    box.querySelectorAll(".tab").forEach(el => { const t = this.get(+el.dataset.id); el._ic = this.iconHtml(t); el.title = (t.title || "") + (t.url ? "\n" + t.url : ""); });
    const w = box.clientWidth / Math.max(1, this.list.length);
    box.querySelectorAll(".tab").forEach(el => el.classList.toggle("narrow", w < 78));
    if (this.cur) document.title = (this.cur.title || "Neuer Tab") + " – Librario";
  },
  // offene Tabs merken (beim nächsten Start wieder da)
  save: (() => { let t = 0; return function () { clearTimeout(t); t = setTimeout(() => prefs.set("session", { tabs: Tabs.list.filter(x => x.url).map(x => ({ url: x.url, title: x.title, zoom: x.zoom || 0 })), cur: Tabs.list.filter(x => x.url).indexOf(Tabs.cur) }), 300); }; })(),
  restore() {
    const s = prefs.get("session", null);
    if (!DESKTOP || !s || !Array.isArray(s.tabs) || !s.tabs.length) return false;
    s.tabs.slice(0, 40).forEach(x => { const t = this.create(x.url, { active: false }); t.title = x.title || t.title; t.zoom = x.zoom || 0; });
    this.select(this.list[Math.max(0, Math.min(s.cur, this.list.length - 1))].id);
    return true;
  }
};

/* Tab-Leiste: klicken, mittlere Maustaste schließt, ziehen sortiert */
(() => {
  const box = $("tabs");
  let downX = null;   // Tab, auf dessen ✕ die Maus gedrückt wurde
  box.addEventListener("mousedown", e => {
    const el = e.target.closest(".tab"); if (!el) return;
    if (e.button === 1) { e.preventDefault(); Tabs.close(+el.dataset.id, true); return; }
    // ✕: kein Ziehen starten, schließen beim Loslassen
    if (e.target.closest(".x")) { e.preventDefault(); downX = e.button === 0 ? +el.dataset.id : null; return; }
    if (e.button === 0) Tabs.select(+el.dataset.id);
  });
  box.addEventListener("mouseup", e => {
    const id = downX; downX = null;
    const x = e.target.closest(".x");
    if (id != null && e.button === 0 && x && +x.closest(".tab").dataset.id === id) Tabs.close(id, true);
  });
  // Maus verlässt die Tab-Leiste: Tabs wieder auf volle Breite
  $("strip").addEventListener("mouseleave", () => { if (Tabs.fixW) { Tabs.fixW = 0; Tabs.render(); } });
  box.addEventListener("contextmenu", e => { const el = e.target.closest(".tab"); if (el) { e.preventDefault(); Ctx.tab(Tabs.get(+el.dataset.id), e.clientX, e.clientY); } });
  let drag = null;
  box.addEventListener("dragstart", e => { const el = e.target.closest(".tab"); if (!el) return; drag = +el.dataset.id; e.dataTransfer.effectAllowed = "move";
    const t = Tabs.get(drag); if (t && t.url) e.dataTransfer.setData("text/uri-list", t.url); });
  box.addEventListener("dragover", e => { if (drag == null) return; e.preventDefault(); box.querySelectorAll(".drag-over").forEach(x => x.classList.remove("drag-over")); const el = e.target.closest(".tab"); if (el) el.classList.add("drag-over"); });
  box.addEventListener("drop", e => {
    if (drag == null) return; e.preventDefault();
    const el = e.target.closest(".tab"); const to = el ? Tabs.list.indexOf(Tabs.get(+el.dataset.id)) : Tabs.list.length;
    Tabs.move(drag, to); drag = null;
  });
  box.addEventListener("dragend", () => { drag = null; box.querySelectorAll(".drag-over").forEach(x => x.classList.remove("drag-over")); });
  // Doppelklick auf die freie Fläche: neuer Tab (nicht direkt nach dem Schließen, sonst wird aus schnellem ✕-Klicken ein neuer Tab)
  $("strip").addEventListener("dblclick", e => { if (e.target.classList.contains("drag") && Date.now() - (Tabs.lastClose || 0) > 800) Tabs.create(""); });
  window.addEventListener("resize", () => Tabs.render());
})();

/* ================= Verlauf ================= */
const History = {
  max: 3000,
  all() { return prefs.get("history", []); },
  add(t) {
    if (!isWeb(t.url)) return;
    const h = this.all();
    if (h[0] && h[0].url === t.url) { h[0].time = Date.now(); h[0].title = t.title || h[0].title; }
    else h.unshift({ url: t.url, title: t.title || hostOf(t.url), fav: t.fav || null, time: Date.now() });
    prefs.set("history", h.slice(0, this.max));
  },
  title(t) {
    const h = this.all(), x = h.find(y => y.url === t.url);
    if (x) { x.title = t.title || x.title; if (t.fav) x.fav = t.fav; prefs.set("history", h); }
  },
  remove(time) { prefs.set("history", this.all().filter(x => x.time !== time)); },
  clear() { prefs.set("history", []); },
  // häufig besuchte Seiten (für Vorschläge)
  ranked(q) {
    const s = q.toLowerCase(), seen = new Map();
    for (const x of this.all()) {
      if (s && !(x.url.toLowerCase().includes(s) || (x.title || "").toLowerCase().includes(s))) continue;
      const k = x.url.replace(/#.*$/, ""), o = seen.get(k);
      if (o) o.n++; else seen.set(k, { url: x.url, title: x.title, fav: x.fav, n: 1, time: x.time });
    }
    return [...seen.values()].sort((a, b) => (b.n - a.n) || (b.time - a.time));
  }
};

/* ================= Lesezeichen (Leiste unter der Adresszeile) ================= */
const Bookmarks = {
  all() { return prefs.get("bookmarks", []); },
  has(url) { return this.all().some(b => b.url === url); },
  toggle(t) {
    if (!t || !isWeb(t.url)) return;
    const b = this.all(), i = b.findIndex(x => x.url === t.url);
    if (i >= 0) { b.splice(i, 1); toast("Lesezeichen entfernt."); }
    else { b.push({ url: t.url, title: t.title || hostOf(t.url), fav: t.fav || null }); toast("Lesezeichen gespeichert."); if (!this.shown()) this.show(true); }
    prefs.set("bookmarks", b); this.render(); App.syncBar();
  },
  // Favicon nachtragen, wenn die Seite es später liefert
  touch(t) { const b = this.all(), x = b.find(y => y.url === t.url); if (x && t.fav && x.fav !== t.fav) { x.fav = t.fav; prefs.set("bookmarks", b); this.render(); } },
  remove(url) { prefs.set("bookmarks", this.all().filter(x => x.url !== url)); this.render(); App.syncBar(); },
  async rename(url) {
    const b = this.all(), x = b.find(y => y.url === url); if (!x) return;
    const r = await ask("Lesezeichen bearbeiten", [{ label: "Name", value: x.title }, { label: "Adresse", value: x.url }], "Speichern");
    if (!r) return; x.title = r[0].trim() || x.title; x.url = toUrl(r[1]) || x.url; prefs.set("bookmarks", b); this.render();
  },
  shown() { return prefs.get("bmbar", true); },
  show(v) { prefs.set("bmbar", v); this.render(); },
  render() {
    const bar = $("bmbar"), b = this.all();
    bar.hidden = !this.shown();
    bar.innerHTML = b.length ? b.map((x, i) => '<button class="bm" data-i="' + i + '" title="' + esc(x.title + "\n" + x.url) + '">' + favHtml(x.fav, x.url) + "<span>" + esc(x.title) + "</span></button>").join("")
      : '<span class="bm-empty">Mit ☆ in der Adresszeile oder Strg+D legst du hier Lesezeichen ab.</span>';
  }
};
$("bmbar").addEventListener("click", e => { const el = e.target.closest(".bm"); if (!el) return; const x = Bookmarks.all()[+el.dataset.i]; if (x) Tabs.go(x.url, { newTab: e.ctrlKey || e.metaKey }); });
$("bmbar").addEventListener("auxclick", e => { const el = e.target.closest(".bm"); if (!el || e.button !== 1) return; const x = Bookmarks.all()[+el.dataset.i]; if (x) Tabs.go(x.url, { newTab: true, active: false }); });
$("bmbar").addEventListener("contextmenu", e => {
  const el = e.target.closest(".bm"); if (!el) return; e.preventDefault();
  const x = Bookmarks.all()[+el.dataset.i];
  Ctx.show(e.clientX, e.clientY, [["Öffnen", () => Tabs.go(x.url)], ["In neuem Tab öffnen", () => Tabs.go(x.url, { newTab: true })], "-",
    ["Bearbeiten …", () => Bookmarks.rename(x.url)], ["Adresse kopieren", () => navigator.clipboard.writeText(x.url)], ["Entfernen", () => Bookmarks.remove(x.url)]]);
});
