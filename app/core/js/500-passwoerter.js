"use strict";

/* ================= Passwörter über KeePassXC =================
   Librario speichert keine Passwörter. Sie liegen in KeePassXC (freier Open-Source-Passwortmanager, keepassxc.org),
   der HUB verbindet beide über die offizielle Browser-Schnittstelle von KeePassXC (window.hubPass, ab HUB 2.9.0). */
const HubPass = window.hubPass || null;
const PW_TOKEN = "__librario_pw_" + Math.random().toString(36).slice(2) + "__";
// läuft in der Webseite: Passwortfelder zählen und beim Absenden die Anmeldedaten melden (über console.debug mit Kennung)
const PW_SCAN = token => `(() => {
  const vis = e => e && e.getClientRects().length > 0 && !e.disabled && !e.readOnly;
  const pws = [...document.querySelectorAll("input[type=password]")].filter(vis);
  if (!window.__librarioPw) {
    window.__librarioPw = 1;
    let last = "";
    const userOf = pw => { const all = [...(pw.form || document).querySelectorAll("input")]; const i = all.indexOf(pw);
      for (let k = i - 1; k >= 0; k--) { const t = (all[k].type || "text").toLowerCase(); if (["text", "email", "tel"].includes(t) && all[k].value) return all[k].value; }
      const a = document.querySelector("input[autocomplete=username], input[type=email]"); return a ? a.value : ""; };
    const grab = scope => { const pw = [...(scope || document).querySelectorAll("input[type=password]")].find(e => e.value); if (!pw) return;
      const d = JSON.stringify({ u: userOf(pw), p: pw.value, a: (pw.form && pw.form.action) || location.href }); if (d === last) return; last = d; console.debug(${JSON.stringify(token)} + d); };
    document.addEventListener("submit", e => grab(e.target), true);
    document.addEventListener("click", e => { const b = e.target && e.target.closest && e.target.closest("button, input[type=submit], [role=button]"); if (b) setTimeout(() => grab(b.form || null), 0); }, true);
    document.addEventListener("keydown", e => { if (e.key === "Enter" && e.target && e.target.type === "password") grab(e.target.form || null); }, true);
  }
  return { pw: pws.length, fresh: pws.filter(e => /new-password/.test(e.autocomplete || "")).length };
})()`;
// Anmeldedaten in die Seite eintragen (wie getippt, damit die Seite es merkt)
const PW_FILL = (u, p) => `(() => {
  const vis = e => e && e.getClientRects().length > 0 && !e.disabled && !e.readOnly;
  const pws = [...document.querySelectorAll("input[type=password]")].filter(vis);
  const set = (el, v) => { el.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, v);
    el.dispatchEvent(new Event("input", { bubbles: true })); el.dispatchEvent(new Event("change", { bubbles: true })); };
  const u = ${JSON.stringify(u)}, p = ${JSON.stringify(p)};
  let user = null;
  const pw = pws[0];
  const scope = (pw && pw.form) || document;
  const all = [...scope.querySelectorAll("input")].filter(vis);
  const i = pw ? all.indexOf(pw) : all.length;
  for (let k = i - 1; k >= 0; k--) { const t = (all[k].type || "text").toLowerCase(); if (["text", "email", "tel"].includes(t)) { user = all[k]; break; } }
  if (!user) user = [...document.querySelectorAll("input[autocomplete=username], input[type=email], input[name*=user i], input[name*=login i], input[name*=mail i]")].find(vis) || null;
  if (u != null && user) set(user, u);
  if (p != null) (u === null ? pws : pws.slice(0, 1)).forEach(e => set(e, p));
  return { user: !!user, pw: pws.length };
})()`;

const Pass = {
  st: null, stTime: 0,
  available: () => !!HubPass,
  async status(force) {
    if (!HubPass) return { installed: false, nohub: true };
    if (!force && this.st && Date.now() - this.stTime < 20000) return this.st;
    try { this.st = await HubPass.status(); } catch (e) { this.st = { installed: true, running: false, error: e.message }; }
    this.stTime = Date.now();
    return this.st;
  },
  ready() { return this.st && this.st.associated && !this.st.locked; },
  // nach dem Laden einer Seite: Passwortfelder suchen, passende Anmeldedaten aus KeePassXC holen
  async scan(t) {
    if (!HubPass || !t.el || !t.ready || !isWeb(t.url)) { t.pw = 0; t.logins = null; return this.sync(); }
    let r = null;
    try { r = await t.el.executeJavaScript(PW_SCAN(PW_TOKEN)); } catch (e) {}
    t.pw = r ? r.pw : 0; t.pwFresh = r ? r.fresh : 0;
    if (t.pw && (!t.logins || t.loginsUrl !== hostOf(t.url))) await this.query(t, false);
    this.sync();
  },
  async query(t, unlock) {
    const st = await this.status();
    if (!st.associated) { t.logins = null; return; }
    const host = hostOf(t.url);
    try { t.logins = await HubPass.logins(t.url, null, unlock); t.loginsUrl = host; if (this.st) this.st.locked = false; }
    catch (e) { t.logins = null; if (e.name === "LOCKED" && this.st) this.st.locked = true; else if (unlock) toast(e.message, 4000); }
  },
  // 🔑 in der Adresszeile
  sync() {
    const t = Tabs.cur, b = $("btnKey");
    const n = t && t.logins ? t.logins.length : 0;
    b.hidden = !HubPass || !t || !isWeb(t.url) || !(t.pw || n);
    b.classList.toggle("has", n > 0);
    b.querySelector("i").textContent = n > 1 ? n : "";
    b.title = n ? n + (n === 1 ? " Anmeldung" : " Anmeldungen") + " aus KeePassXC – klicken zum Einfügen" : "Passwörter aus KeePassXC";
    if (!$("passPop").hidden && t !== this.popTab) this.hide();
  },
  hide() { $("passPop").hidden = true; this.popTab = null; },
  async toggle() { if (!$("passPop").hidden) return this.hide(); await this.open(); },
  async open(force) {
    const t = Tabs.cur; if (!t) return;
    Downloads.hidePanel(); App.closeMenus();
    const pop = $("passPop"), body = $("passBody");
    this.popTab = t;
    pop.hidden = false;
    const kr = $("btnKey").getBoundingClientRect();
    pop.style.left = Math.max(8, Math.min(innerWidth - 390, kr.right - 360)) + "px"; pop.style.top = (kr.bottom + 10) + "px";
    body.innerHTML = '<div class="pp-msg small">Verbinde mit KeePassXC …</div>';
    const st = await this.status(true);
    if (t !== Tabs.cur) return;
    const host = hostOf(t.url);
    const info = '<p class="pp-why">Librario speichert selbst keine Passwörter. Sie liegen verschlüsselt in <b>KeePassXC</b>, einem freien Open-Source-Passwortmanager.</p>';
    if (st.nohub) body.innerHTML = info + '<p class="small">Passwörter gibt es nur in Librario im HUB (ab HUB 2.9.0).</p>';
    else if (!st.installed) body.innerHTML = info + '<ol class="pp-steps"><li>KeePassXC installieren und eine Datenbank anlegen</li><li>In KeePassXC: <b>Werkzeuge → Einstellungen → Browser-Integration</b> einschalten</li><li>Hier auf <b>Erneut prüfen</b> klicken</li></ol>' +
      '<div class="pp-acts"><button class="btn primary" data-p="get">KeePassXC herunterladen</button><button class="btn" data-p="retry">Erneut prüfen</button></div><button class="lnk" data-p="locate">KeePassXC ist woanders installiert …</button>';
    else if (!st.running) body.innerHTML = info + '<div class="pp-msg">KeePassXC läuft nicht oder die Browser-Integration ist aus.</div><ol class="pp-steps"><li>KeePassXC starten und die Datenbank entsperren</li><li>Unter <b>Werkzeuge → Einstellungen → Browser-Integration</b> „Browser-Integration aktivieren“ einschalten</li></ol><div class="pp-acts"><button class="btn primary" data-p="retry">Erneut prüfen</button></div>';
    else if (st.locked) body.innerHTML = '<div class="pp-msg">🔒 Die Datenbank in KeePassXC ist gesperrt.</div><div class="pp-acts"><button class="btn primary" data-p="unlock">Entsperren …</button><button class="btn" data-p="retry">Erneut prüfen</button></div>';
    else if (!st.associated) body.innerHTML = info + '<div class="pp-msg">Librario ist noch nicht mit deiner Datenbank verbunden. KeePassXC fragt gleich nach einem Namen für die Verbindung, z. B. „Librario“.</div><div class="pp-acts"><button class="btn primary" data-p="assoc">Mit KeePassXC verbinden</button></div>';
    else {
      if (force || !t.logins || t.loginsUrl !== host) await this.query(t, false);
      if (t !== Tabs.cur) return;
      const list = t.logins || [];
      body.innerHTML = '<div class="pp-h">' + esc(host) + '<span class="spacer"></span><span class="pp-db" title="Verbunden mit KeePassXC ' + esc(st.version || "") + '">● ' + esc(st.name || "KeePassXC") + "</span></div>" +
        (list.length ? list.map((x, i) => '<div class="pp-row"><span class="pp-av">' + esc((x.login || x.name || "?")[0].toUpperCase()) + '</span><div class="pp-who"><b>' + esc(x.login || "(ohne Benutzername)") + "</b><small>" + esc(x.name) + (x.expired ? " · abgelaufen" : "") + "</small></div>" +
          (x.totp ? '<button class="ib sm" data-p="totp" data-i="' + i + '" title="Einmal-Code (TOTP) kopieren">⏱</button>' : "") +
          '<button class="ib sm" data-p="copy" data-i="' + i + '" title="Passwort kopieren">⧉</button><button class="btn sm primary" data-p="fill" data-i="' + i + '"' + (t.pw ? "" : " disabled") + ">Einfügen</button></div>").join("")
          : '<div class="pp-msg small">Keine gespeicherten Anmeldungen für diese Seite. Meldest du dich hier an, bietet Librario an, sie in KeePassXC zu speichern.</div>') +
        '<div class="pp-acts">' + (t.pw ? '<button class="btn" data-p="gen" title="Sicheres Passwort mit KeePassXC erzeugen und in die Passwortfelder eintragen">🎲 Passwort erzeugen</button>' : "") + '<button class="ib sm" data-p="reload" title="Neu laden">↻</button></div>';
    }
  },
  async act(a, i) {
    const t = this.popTab || Tabs.cur; if (!t) return;
    try {
      if (a === "get") { this.hide(); return Tabs.create("https://keepassxc.org/download/", { after: t }); }
      if (a === "retry" || a === "reload") return this.open(true);
      if (a === "locate") { const r = await HubPass.locate(); if (r) this.open(true); return; }
      if (a === "assoc") { $("passBody").innerHTML = '<div class="pp-msg">Bestätige die Verbindung im Fenster von KeePassXC und gib ihr einen Namen.</div>'; await HubPass.associate(); toast("Mit KeePassXC verbunden."); t.logins = null; return this.open(true); }
      if (a === "unlock") { $("passBody").innerHTML = '<div class="pp-msg">Entsperre die Datenbank im Fenster von KeePassXC.</div>'; await this.query(t, true); this.st = null; return this.open(true); }
      const x = t.logins && t.logins[+i];
      if (a === "fill" && x) return this.fill(t, x.login, x.password);
      if (a === "copy" && x) { await navigator.clipboard.writeText(x.password); toast("Passwort kopiert."); setTimeout(() => navigator.clipboard.readText().then(c => { if (c === x.password) navigator.clipboard.writeText(""); }).catch(() => {}), 30000); return; }
      if (a === "totp" && x) { const c = await HubPass.totp(x.uuid); await navigator.clipboard.writeText(c); return toast("Einmal-Code " + c + " kopiert."); }
      if (a === "gen") { const p = await HubPass.generate(); await this.fill(t, null, p); toast("Sicheres Passwort eingetragen. Nach dem Absenden kannst du es in KeePassXC speichern.", 4000); }
    } catch (e) { toast(e.message, 4500); if (a !== "fill") this.open(true); }
  },
  async fill(t, user, pw) {
    // nur in die Seite, für die die Anmeldedaten geholt wurden
    if (!t.el || !t.ready || hostOf(t.url) !== t.loginsUrl && user !== null) return toast("Die Seite hat sich geändert. Bitte erneut versuchen.");
    const r = await t.el.executeJavaScript(PW_FILL(user, pw));
    this.hide();
    if (!r || !r.pw) toast("Kein Passwortfeld auf der Seite gefunden.");
    t.el.focus();
  },
  // Anmeldung abgeschickt: anbieten, sie in KeePassXC zu speichern
  async captured(t, d) {
    if (!d || !d.p || !isWeb(t.url)) return;
    const host = hostOf(t.url);
    if (prefs.get("pw-never", []).includes(host)) return;
    const st = await this.status();
    if (!st.installed || st.nohub) return;
    const known = (t.logins || []).find(x => x.login === d.u);
    if (known && known.password === d.p) return;
    this.offer = { t, url: t.url, submitUrl: isWeb(d.a) ? d.a : t.url, login: d.u, password: d.p, uuid: known ? known.uuid : null, host };
    $("pwSaveText").innerHTML = (known ? "Passwort für <b>" + esc(d.u || host) + "</b> in KeePassXC aktualisieren?" : "Anmeldung für <b>" + esc(host) + "</b>" + (d.u ? " (" + esc(d.u) + ")" : "") + " in KeePassXC speichern?");
    $("pwSaveOk").textContent = known ? "Aktualisieren" : "Speichern";
    $("pwSave").hidden = false;
    clearTimeout(this.offerT); this.offerT = setTimeout(() => this.dismiss(), 60000);
  },
  dismiss() { $("pwSave").hidden = true; this.offer = null; },
  async saveOffer() {
    const o = this.offer; if (!o) return;
    $("pwSave").hidden = true;
    try {
      let st = await this.status(true);
      if (!st.running) return toast("Starte KeePassXC und entsperre die Datenbank, dann noch einmal anmelden.", 4500);
      if (!st.associated) { toast("Bestätige die Verbindung im Fenster von KeePassXC."); await HubPass.associate(); }
      await HubPass.save({ url: o.url, submitUrl: o.submitUrl, login: o.login, password: o.password, uuid: o.uuid });
      toast("In KeePassXC gespeichert (Gruppe „Librario“).");
      o.t.logins = null; this.offer = null;
      if (o.t.el && o.t.ready) this.query(o.t, false).then(() => this.sync());
    } catch (e) { toast(e.message, 4500); }
  }
};
$("btnKey").onclick = e => { e.stopPropagation(); Pass.toggle(); };
$("passBody").addEventListener("click", e => { const b = e.target.closest("[data-p]"); if (b && !b.disabled) Pass.act(b.dataset.p, b.dataset.i); });
$("pwSaveOk").onclick = () => Pass.saveOffer();
$("pwSaveNo").onclick = () => Pass.dismiss();
$("pwSaveNever").onclick = () => { const o = Pass.offer; if (o) prefs.set("pw-never", [...prefs.get("pw-never", []), o.host]); Pass.dismiss(); toast("Für " + (o ? o.host : "diese Seite") + " fragt Librario nicht mehr."); };
document.addEventListener("mousedown", e => { if (!$("passPop").hidden && !e.target.closest("#passPop") && !e.target.closest("#btnKey") && !e.target.closest("#dlg")) Pass.hide(); });
if (HubPass) HubPass.onState(s => { if (Pass.st) Pass.st.locked = s === "locked"; if (s === "unlocked") { const t = Tabs.cur; if (t && t.pw) Pass.query(t, false).then(() => Pass.sync()); } });
