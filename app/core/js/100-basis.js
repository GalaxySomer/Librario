"use strict";

/* ================= Grundlagen: Hilfsfunktionen, Meldungen, Einstellungen ================= */
const $ = id => document.getElementById(id);
function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])); }
// Brücken zum HUB (nur in der Desktop-Version)
const Hub = window.hubLink || null;
const HubFs = window.hubFs || null;
const HubWeb = window.hubWeb || null;
const HubApp = window.hubApp || null;
const HubBus = window.hubBus || null;
const HubFile = window.hubFile || null;
const HubNav = window.hubNav || null;
const Native = window.mitschriftenNative || null;
const DESKTOP = !!HubWeb;
// Librario daneben (HUB ab 2.10.0): läuft als Spalte rechts in einer anderen App
const HubSide = window.hubSide || null;
const SIDE = !!(HubSide && HubSide.host);
const SIDE_NAME = SIDE ? new URLSearchParams(location.search).get("side") || "" : "";

let toastT = 0;
function toast(t, ms) {
  const el = $("toast");
  el.textContent = t; el.classList.add("show");
  clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove("show"), ms || 2600);
}
const prefs = {
  get(k, d) { try { const v = JSON.parse(localStorage.getItem("librario-" + k)); return v == null ? d : v; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem("librario-" + k, JSON.stringify(v)); } catch (e) {} }
};
const fmtSize = n => n == null || n < 0 ? "" : n < 1024 ? n + " B" : n < 1048576 ? (n / 1024).toFixed(n < 10240 ? 1 : 0).replace(".", ",") + " KB" : n < 1073741824 ? (n / 1048576).toFixed(1).replace(".", ",") + " MB" : (n / 1073741824).toFixed(2).replace(".", ",") + " GB";
const extOf = name => { const m = /\.([^.\\/]{1,8})$/.exec(String(name || "")); return m ? m[1].toLowerCase() : ""; };
const hostOf = u => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch (e) { return ""; } };
const isWeb = u => /^https?:\/\//i.test(String(u || ""));
// Symbol einer Seite: eigenes Favicon, sonst der Anfangsbuchstabe
const favHtml = (fav, url, cls) => fav ? '<img class="' + (cls || "") + '" src="' + esc(fav) + '" alt="" onerror="this.replaceWith(Object.assign(document.createElement(\'span\'),{className:\'fi ' + (cls || "") + '\',textContent:\'' + esc((hostOf(url)[0] || "•").toUpperCase()) + '\'}))">'
  : '<span class="fi ' + (cls || "") + '">' + esc((hostOf(url)[0] || "•").toUpperCase()) + "</span>";

/* Eigener Dialog: Felder abfragen (fields leer = nur bestätigen) */
function ask(title, fields, okLabel, opts = {}) {
  return new Promise(res => {
    const d = $("dlg"), body = $("dlgBody");
    $("dlgTitle").textContent = title;
    $("dlgOk").textContent = okLabel || "OK";
    $("dlgOk").className = "btn " + (opts.danger ? "danger" : "primary");
    $("dlgCancel").textContent = opts.cancel || "Abbrechen";
    body.innerHTML = (opts.text ? '<p class="dlg-text">' + opts.text + "</p>" : "") + (opts.html || "") + fields.map((f, i) => '<label class="ip-f">' + esc(f.label || "") +
      '<input class="in" data-f="' + i + '" spellcheck="false"></label>').join("");
    fields.forEach((f, i) => { const e = body.querySelector('[data-f="' + i + '"]'); e.value = f.value == null ? "" : f.value; if (f.placeholder) e.placeholder = f.placeholder; });
    d.hidden = false;
    const first = body.querySelector("[data-f]");
    setTimeout(() => { if (first) { first.focus(); first.select(); } else $("dlgOk").focus(); }, 20);
    const done = v => { d.hidden = true; $("dlgBox").onsubmit = null; $("dlgCancel").onclick = null; d.onkeydown = null; res(v); };
    $("dlgBox").onsubmit = e => { e.preventDefault(); done(fields.length ? fields.map((f, i) => body.querySelector('[data-f="' + i + '"]').value) : (opts.collect ? opts.collect(body) : true)); };
    $("dlgCancel").onclick = () => done(null);
    d.onkeydown = e => { if (e.key === "Escape") { e.stopPropagation(); done(null); } };
  });
}

/* Einstellungen aus dem HUB (App-Einstellungen), ohne HUB im Browser gespeichert */
const Opt = {
  o: { downloads: "fragen", suche: "duckduckgo", vorschlaege: "an", links: "librario", markieren: "an", design: "system" }, listeners: [],
  get dark() { return this.o.design === "dunkel" || this.o.design === "system" && matchMedia("(prefers-color-scheme: dark)").matches; },
  init() {
    let o = null;
    if (HubApp) { try { o = HubApp.options(); } catch (e) {} }
    this.set(o || prefs.get("options", {}));
    if (HubApp && HubApp.onOptions) HubApp.onOptions(v => { this.set(v); this.listeners.forEach(f => f(this.o)); });
    matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => this.apply());
  },
  set(o) {
    o = o || {};
    const pick = (k, list) => list.includes(o[k]) ? o[k] : this.o[k];
    this.o = { downloads: pick("downloads", ["fragen", "direkt"]), suche: pick("suche", Object.keys(ENGINES)), vorschlaege: pick("vorschlaege", ["an", "aus"]), markieren: pick("markieren", ["an", "aus"]), links: pick("links", ["librario", "extern"]), design: pick("design", ["hell", "dunkel", "system"]) };
    if (!HubApp) prefs.set("options", this.o);
    this.apply();
  },
  // Einstellung ändern: im HUB speichern (der HUB meldet sie zurück), sonst lokal
  async change(k, v) {
    if (HubApp && HubApp.setOption) { try { await HubApp.setOption(k, v); } catch (e) {} }
    this.o[k] = v; if (!HubApp) prefs.set("options", this.o);
    this.apply(); this.listeners.forEach(f => f(this.o));
  },
  apply() { document.body.classList.toggle("dark", this.dark); },
  onChange(fn) { this.listeners.push(fn); }
};
const ENGINES = {
  duckduckgo: { name: "DuckDuckGo", url: "https://duckduckgo.com/?q=" },
  google: { name: "Google", url: "https://www.google.com/search?q=" },
  ecosia: { name: "Ecosia", url: "https://www.ecosia.org/search?q=" },
  startpage: { name: "Startpage", url: "https://www.startpage.com/do/search?query=" },
  bing: { name: "Bing", url: "https://www.bing.com/search?q=" }
};
// Eingabe in der Adresszeile → Adresse (Link oder Suche)
function toUrl(text) {
  const t = String(text || "").trim();
  if (!t) return null;
  if (/^(https?|file|about|data):/i.test(t)) return t;
  if (/^localhost(:\d+)?(\/|$)/i.test(t) || /^\d{1,3}(\.\d{1,3}){3}(:\d+)?(\/|$)/.test(t)) return "http://" + t;
  if (!/\s/.test(t) && /^[\w-]+(\.[\w-]+)*\.[a-z]{2,}(:\d+)?([/?#].*)?$/i.test(t)) return "https://" + t;
  return ENGINES[Opt.o.suche].url + encodeURIComponent(t);
}
