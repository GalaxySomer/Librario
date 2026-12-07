"use strict";

/* ================= Projektordner (wie in Codia: ohne eigenen Ordner der von Skriva) ================= */
const Folder = {
  root: null,
  async init() {
    if (!HubFs) return this.show();
    try { this.root = await HubFs.root(); } catch (e) { this.root = null; }
    this.show();
  },
  show() {
    $("folderName").textContent = this.root ? this.root.name : "Kein Projektordner";
    $("btnFolder").title = this.root ? "Projektordner für Downloads: " + this.root.path + (this.root.shared ? "\n(Ordner von " + this.root.shared + ")" : "") + "\nKlicken, um einen anderen zu wählen" : "Projektordner für Downloads wählen";
    $("btnFolder").hidden = !HubFs;
    $("dlWhere").textContent = this.root ? (Opt.o.downloads === "direkt" ? "Downloads gehen direkt nach „" + this.root.name + "“" : "Bei jedem Download fragt Librario, wohin in „" + this.root.name + "“") : "";
    $("dlMode").hidden = !this.root; $("dlMode").textContent = Opt.o.downloads === "direkt" ? "Jedes Mal fragen" : "Nicht mehr fragen";
  },
  async pick() {
    if (!HubFs) return toast("Den Projektordner gibt es nur im HUB.");
    try { const r = await HubFs.pick(); if (r) { this.root = await HubFs.root(); prefs.set("dl-dir", []); this.show(); toast("Projektordner: " + this.root.name); } } catch (e) { toast(e.message); }
    return this.root;
  },
  async dirs(parts) {
    const l = await HubFs.list(parts);
    return l.filter(x => x.kind === "dir" && !x.name.startsWith(".") && x.name !== "__pycache__" && x.name !== "node_modules").map(x => x.name).sort((a, b) => a.localeCompare(b, "de"));
  }
};
$("btnFolder").onclick = () => Folder.pick();
$("dlMode").onclick = async () => { await Opt.change("downloads", Opt.o.downloads === "direkt" ? "fragen" : "direkt"); Folder.show(); };

/* ================= Downloads ================= */
const ICONS = { pdf: "PDF", zip: "ZIP", py: "PY", png: "BILD", jpg: "BILD", jpeg: "BILD", gif: "BILD", svg: "SVG", webp: "BILD", mp4: "VIDEO", mp3: "AUDIO", docx: "DOC", xlsx: "XLS", pptx: "PPT", csv: "CSV", txt: "TXT", exe: "EXE", json: "JSON" };
const Downloads = {
  list: [],            // neueste zuerst; laufende kommen vom HUB, fertige auch aus früheren Sitzungen
  asked: new Set(),    // Downloads, für die schon gefragt wurde
  queue: [],
  async init() {
    this.list = prefs.get("downloads", []).map(d => Object.assign(d, { old: true }));
    if (!HubWeb) return this.render();
    HubWeb.onDownload(d => this.update(d));
    try { (await HubWeb.downloads()).forEach(d => this.update(d)); } catch (e) {}
    this.render();
  },
  find(id) { return this.list.find(d => d.id === id); },
  update(info) {
    let d = this.find(info.id);
    const fresh = !d;
    if (fresh) { d = { id: info.id, time: Date.now() }; this.list.unshift(d); }
    Object.assign(d, info, { old: false });
    if (fresh && !d.target && d.state !== "cancelled" && d.state !== "failed") this.arrived(d);
    if (d.saved && !d.noted) { d.noted = true; this.persist(); this.savedToast(d); }
    if (!$("saveDlg").hidden && SaveDlg.d && SaveDlg.d.id === d.id) SaveDlg.progress();
    this.render();
  },
  // neuer Download: direkt in den Projektordner oder fragen
  async arrived(d) {
    $("btnDl").classList.remove("flash"); void $("btnDl").offsetWidth; $("btnDl").classList.add("flash");
    if (Opt.o.downloads === "direkt" && Folder.root) {
      const parts = await SaveDlg.validDir(prefs.get("dl-dir", []));
      return this.save(d, { parts, name: d.name });
    }
    this.queue.push(d);
    if ($("saveDlg").hidden) this.next();
  },
  next() {
    while (this.queue.length) {
      const d = this.queue.shift();
      if (!d.target && !d.saved && d.state !== "cancelled" && d.state !== "failed") return SaveDlg.open(d);
    }
  },
  async save(d, where) {
    try { const r = await HubWeb.save(d.id, where); if (r) this.update(r); return r; }
    catch (e) { toast(e.message, 4000); return null; }
  },
  savedToast(d) {
    const where = d.parts ? (Folder.root ? Folder.root.name : "Projektordner") + (d.parts.length > 1 ? " › " + d.parts.slice(0, -1).join(" › ") : "") : d.saved.replace(/[\\/][^\\/]*$/, "");
    toast("✓ " + d.name.replace(/^.*[\\/]/, "") + " gespeichert in " + where, 3500);
  },
  persist() {
    const keep = this.list.filter(d => d.saved).slice(0, 60).map(d => ({ id: d.id, name: d.saved.replace(/^.*[\\/]/, ""), url: d.url, total: d.total || d.received, saved: d.saved, parts: d.parts, time: d.time, state: "done" }));
    prefs.set("downloads", keep);
  },
  async act(id, a) {
    const d = this.find(id); if (!d) return;
    try {
      if (a === "save") return SaveDlg.open(d);
      if (a === "app") { const r = await HubFile.file(d.parts); if (r && r.ok === false) toast(r.error || "Geht nicht.", 4000); return; }
      if (d.old) {
        if (a === "reveal" && d.parts) return HubFs.reveal(d.parts);
        if (a === "forget") { this.list.splice(this.list.indexOf(d), 1); this.persist(); return this.render(); }
        if (a === "retry") return Tabs.go(d.url, { newTab: true, active: false });
        return toast("Diese Datei stammt aus einer früheren Sitzung. „📂“ zeigt sie im Ordner.");
      }
      if (a === "retry") { const t = Tabs.cur; if (t && t.el && t.ready) t.el.downloadURL(d.url); return; }
      await HubWeb[a](id);
      if (a === "forget") { this.list.splice(this.list.indexOf(d), 1); this.persist(); this.render(); }
    } catch (e) { toast(e.message, 4000); }
  },
  appFor(d) { try { return d.parts && HubFile ? HubFile.target(d.parts[d.parts.length - 1]) : null; } catch (e) { return null; } },
  itemHtml(d) {
    const name = d.saved ? d.saved.replace(/^.*[\\/]/, "") : d.name, ext = extOf(name);
    const run = d.state === "progressing", pct = d.total > 0 ? Math.min(100, d.received / d.total * 100) : 0;
    let st = "", acts = "";
    const where = d.parts ? "📁 " + esc((Folder.root ? Folder.root.name : "Projektordner") + (d.parts.length > 1 ? " › " + d.parts.slice(0, -1).join(" › ") : "")) : d.saved ? esc(d.saved.replace(/[\\/][^\\/]*$/, "")) : d.target ? esc(d.target.path.replace(/[\\/][^\\/]*$/, "")) : "";
    if (run) {
      st = (d.paused ? "Angehalten · " : "") + fmtSize(d.received) + (d.total > 0 ? " von " + fmtSize(d.total) : "") + (d.target ? ' · <span class="where">→ ' + where + "</span>" : " · noch kein Speicherort");
      acts = (d.target ? "" : '<button class="btn primary" data-a="save">Speichern …</button>') + '<button class="ib sm" data-a="' + (d.paused ? "resume" : "pause") + '" title="' + (d.paused ? "Fortsetzen" : "Anhalten") + '">' + (d.paused ? "▶" : "❚❚") + '</button><button class="ib sm" data-a="cancel" title="Abbrechen">✕</button>';
    } else if (d.state === "done" && d.saved) {
      const ap = !d.old || d.parts ? this.appFor(d) : null;
      st = '<span class="where">' + where + "</span>" + (d.total ? " · " + fmtSize(d.total) : "");
      acts = (ap ? '<button class="btn" data-a="app" title="In ' + esc(ap.name) + ' öffnen">' + esc(ap.name) + "</button>" : "") + (d.old ? "" : '<button class="ib sm" data-a="open" title="Öffnen">↗</button>') +
        '<button class="ib sm" data-a="reveal" title="Im Ordner zeigen">📂</button><button class="ib sm" data-a="forget" title="Aus der Liste entfernen">✕</button>';
    } else if (d.state === "done") {
      st = d.error ? '<span class="err">' + esc(d.error) + "</span>" : "Fertig · " + fmtSize(d.received) + " · wartet auf den Speicherort";
      acts = '<button class="btn primary" data-a="save">Speichern …</button><button class="ib sm" data-a="cancel" title="Verwerfen">✕</button>';
    } else {
      st = '<span class="err">' + (d.state === "cancelled" ? "Abgebrochen" : "Fehlgeschlagen") + "</span>";
      acts = (d.url && isWeb(d.url) ? '<button class="ib sm" data-a="retry" title="Erneut herunterladen">↻</button>' : "") + '<button class="ib sm" data-a="forget" title="Aus der Liste entfernen">✕</button>';
    }
    return '<div class="di' + (d.state === "cancelled" || d.state === "failed" ? " gone" : "") + '" data-id="' + esc(d.id) + '" title="' + esc(name + (d.url ? "\n" + d.url : "")) + '"><span class="dic">' + esc(ICONS[ext] || ext.slice(0, 4) || "DATEI") + '</span><div class="dm"><div class="dn' + (d.state === "cancelled" ? " strike" : "") + '">' + esc(name) + '</div><div class="ds">' + st + "</div>" +
      (run ? '<div class="pg' + (d.total > 0 ? "" : " ind") + '"><i style="width:' + pct.toFixed(1) + '%"></i></div>' : "") + '</div><div class="da">' + acts + "</div></div>";
  },
  render() {
    const running = this.list.filter(d => d.state === "progressing" && !d.paused);
    const waiting = this.list.filter(d => !d.old && !d.target && (d.state === "progressing" || d.state === "done") && !d.saved).length;
    const btn = $("btnDl");
    btn.classList.toggle("busy", running.length > 0);
    const tot = running.reduce((a, d) => a + (d.total > 0 ? d.total : 0), 0), rec = running.reduce((a, d) => a + (d.total > 0 ? d.received : 0), 0);
    btn.querySelector(".ring circle").style.strokeDasharray = (tot ? rec / tot * 100 : 15) + " 100";
    const b = btn.querySelector(".badge"); b.hidden = !waiting && !running.length; b.textContent = waiting || running.length;
    btn.title = "Downloads (Strg+J)" + (running.length ? " – " + running.length + " läuft" : "") + (waiting ? " – " + waiting + " ohne Speicherort" : "");
    if (!$("dlPanel").hidden) $("dlList").innerHTML = this.list.length ? this.list.map(d => this.itemHtml(d)).join("") : '<div class="empty">Noch keine Downloads.<br>Dateien landen im Projektordner – du suchst dir den Unterordner aus.</div>';
    if (Tabs.cur && !Tabs.cur.url) { const dl = this.list.filter(d => d.saved).slice(0, 4); $("stDlSec").hidden = !dl.length; $("stDl").innerHTML = dl.map(d => this.itemHtml(d)).join(""); }
  },
  showPanel() { Folder.show(); $("dlPanel").hidden = false; this.render(); },
  hidePanel() { $("dlPanel").hidden = true; },
  togglePanel() { $("dlPanel").hidden ? this.showPanel() : this.hidePanel(); },
  clearDone() { this.list = this.list.filter(d => d.state === "progressing" || (!d.saved && d.state === "done")); this.persist(); this.render(); }
};
$("btnDl").onclick = e => { e.stopPropagation(); Downloads.togglePanel(); };
$("dlClear").onclick = () => Downloads.clearDone();
for (const box of [$("dlList"), $("stDl")]) box.addEventListener("click", e => { const b = e.target.closest("[data-a]"); if (!b) return; e.stopPropagation(); Downloads.act(b.closest(".di").dataset.id, b.dataset.a); });

/* ================= „Download speichern“: Unterordner im Projektordner wählen ================= */
const SaveDlg = {
  d: null, sel: [], open_: new Set(),
  // gemerkter Ordner, falls es ihn nicht mehr gibt: Projektordner selbst
  async validDir(parts) {
    if (!Array.isArray(parts) || !parts.length || !HubFs) return [];
    try { const s = await HubFs.stat(parts); return s && s.kind === "dir" ? parts : []; } catch (e) { return []; }
  },
  async open(d) {
    this.d = d;
    Downloads.hidePanel();
    const name = d.name || "download", ext = extOf(name);
    $("svIcon").textContent = ICONS[ext] || ext.slice(0, 4) || "⇩";
    $("svFrom").textContent = (hostOf(d.url) ? "von " + hostOf(d.url) : "") + (d.total > 0 ? " · " + fmtSize(d.total) : "");
    $("svName").value = name;
    $("svDirect").checked = false;
    this.sel = await this.validDir(prefs.get("dl-dir", []));
    // die Ordner bis zum gemerkten Ordner aufklappen
    this.open_ = new Set(this.sel.map((x, i) => this.sel.slice(0, i).join("/")));
    $("saveDlg").hidden = false;
    this.progress();
    await this.tree();
    setTimeout(() => { const n = $("svName"); n.focus(); const dot = n.value.lastIndexOf("."); n.setSelectionRange(0, dot > 0 ? dot : n.value.length); }, 30);
  },
  progress() {
    const d = this.d; if (!d) return;
    $("svBar").style.width = (d.state === "done" ? 100 : d.total > 0 ? d.received / d.total * 100 : 0) + "%";
    $("svFrom").textContent = (hostOf(d.url) ? "von " + hostOf(d.url) + " · " : "") + (d.state === "done" ? "fertig geladen" : fmtSize(d.received) + (d.total > 0 ? " von " + fmtSize(d.total) : "") + " – lädt im Hintergrund weiter");
    if (d.state === "cancelled" || d.state === "failed") { this.close(); toast("Download " + (d.state === "cancelled" ? "abgebrochen." : "fehlgeschlagen.")); }
  },
  async tree() {
    const box = $("svTree");
    $("svRootName").textContent = Folder.root ? Folder.root.name : "Projektordner";
    $("svNoRoot").hidden = !!Folder.root; box.hidden = !Folder.root; $("svNewDir").hidden = !Folder.root; $("svPath").hidden = !Folder.root; $("svOk").disabled = !Folder.root;
    if (!Folder.root) return;
    const rows = [];
    const walk = async (parts, depth) => {
      let subs = [];
      try { subs = await Folder.dirs(parts); } catch (e) {}
      for (const n of subs) {
        const p = [...parts, n], key = p.join("/"), op = this.open_.has(key);
        rows.push({ p, depth, op });
        if (op) await walk(p, depth + 1);
      }
    };
    rows.push({ p: [], depth: 0, op: true, root: true });
    await walk([], 1);
    box.innerHTML = rows.map(r => '<div class="tn' + (r.p.join("/") === this.sel.join("/") ? " sel" : "") + '" data-p="' + esc(JSON.stringify(r.p)) + '" style="padding-left:' + (8 + r.depth * 18) + 'px">' +
      '<span class="tw' + (r.root ? " none" : "") + '" data-tw="1">' + (r.op ? "▾" : "▸") + "</span>" + (r.root ? "🏠 " + esc(Folder.root.name) : "📁 " + esc(r.p[r.p.length - 1])) + "</div>").join("");
    const s = box.querySelector(".tn.sel"); if (s) s.scrollIntoView({ block: "nearest" });
    this.showPath();
  },
  // Ziel als Pfad unter dem Projektordner zeigen
  showPath() {
    if (!Folder.root) return;
    const sep = Folder.root.path.includes("\\") ? "\\" : "/";
    $("svPath").textContent = "→ " + [Folder.root.path.replace(/[\\/]+$/, ""), ...this.sel, $("svName").value || "…"].join(sep);
    $("svPath").title = $("svPath").textContent.slice(2);
  },
  async newDir() {
    const r = await ask("Neuer Ordner", [{ label: "Name", value: "" }], "Anlegen", { text: "in „" + esc(this.sel.length ? this.sel[this.sel.length - 1] : Folder.root.name) + "“" });
    const n = r && r[0].trim();
    if (!n) return;
    if (/[\\/:*?"<>|]/.test(n) || n === "." || n === "..") return toast("Dieser Name geht nicht.");
    try { await HubFs.mkdir([...this.sel, n]); } catch (e) { return toast(e.message); }
    this.open_.add(this.sel.join("/"));
    this.sel = [...this.sel, n];
    await this.tree();
  },
  close() { $("saveDlg").hidden = true; this.d = null; setTimeout(() => Downloads.next(), 60); },
  async finish(where) {
    const d = this.d; if (!d) return;
    const name = $("svName").value.trim() || d.name;
    const r = await Downloads.save(d, Object.assign({ name }, where));
    if (!r) return;   // abgebrochen (Dialog) oder Fehler: Fenster bleibt offen
    if (where.parts) {
      prefs.set("dl-dir", where.parts);
      if ($("svDirect").checked) { await Opt.change("downloads", "direkt"); toast("Downloads gehen ab jetzt direkt in diesen Ordner. Ändern unter ⋯ → Einstellungen.", 4500); }
    }
    this.close();
  }
};
$("svTree").addEventListener("click", e => {
  const row = e.target.closest(".tn"); if (!row) return;
  const p = JSON.parse(row.dataset.p), key = p.join("/");
  if (e.target.closest("[data-tw]") && p.length) { SaveDlg.open_.has(key) ? SaveDlg.open_.delete(key) : SaveDlg.open_.add(key); }
  else { SaveDlg.sel = p; if (p.length) SaveDlg.open_.add(key); }
  SaveDlg.tree();
});
$("svTree").addEventListener("dblclick", e => { const row = e.target.closest(".tn"); if (row) { SaveDlg.sel = JSON.parse(row.dataset.p); SaveDlg.finish({ parts: SaveDlg.sel }); } });
$("svName").addEventListener("input", () => SaveDlg.showPath());
$("svForm").addEventListener("submit", e => { e.preventDefault(); if (Folder.root) SaveDlg.finish({ parts: SaveDlg.sel }); });
$("svNewDir").onclick = () => SaveDlg.newDir();
$("svOther").onclick = () => SaveDlg.finish({ pick: true });
$("svDownloads").onclick = () => SaveDlg.finish({ downloads: true });
$("svPickRoot").onclick = async () => { if (await Folder.pick()) { SaveDlg.sel = []; SaveDlg.tree(); } };
// Abbrechen: Download läuft weiter und wartet im Download-Fenster auf einen Ort
$("svCancel").onclick = () => { const d = SaveDlg.d; SaveDlg.close(); if (d && !d.target) toast("Der Download wartet unter ⇩ auf einen Speicherort.", 3500); };
$("saveDlg").addEventListener("keydown", e => { if (e.key === "Escape" && $("dlg").hidden) { e.preventDefault(); $("svCancel").click(); } });
