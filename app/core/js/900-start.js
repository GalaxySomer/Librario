"use strict";

/* ================= Start ================= */
(async function start() {
  Opt.init();
  Bookmarks.render();
  if (!Tabs.restore()) Tabs.create("");
  // Seiten, die ein neues Fenster öffnen wollen (target="_blank", window.open): neuer Tab
  if (HubWeb) HubWeb.onOpen(o => {
    const from = Tabs.byGuest(o.from);
    Tabs.create(o.url, { active: o.disposition !== "background-tab", after: from || Tabs.cur });
  });
  // Links aus den anderen Apps (Skriva, Codia …) kommen über den HUB: hubBus-Thema „web/open“ { url }
  if (HubBus) HubBus.on(m => {
    if (m.topic === "web/open" && m.data && isWeb(m.data.url)) {
      const empty = Tabs.cur && !Tabs.cur.url ? Tabs.cur : null;
      if (empty) Tabs.load(empty, m.data.url); else Tabs.create(m.data.url, { after: Tabs.list[Tabs.list.length - 1] });
      if (m.fromName && m.fromName !== "HUB") toast("Link aus " + m.fromName);
      if (m.request) HubBus.reply(m.request, { ok: true });
    }
    // „Im Internet suchen“ aus einer anderen App: markierter Text { q }
    if (m.topic === "web/search" && m.data && typeof m.data.q === "string" && m.data.q.trim()) {
      const q = m.data.q.trim(), url = isWeb(q) ? q : ENGINES[Opt.o.suche].url + encodeURIComponent(q);
      const empty = Tabs.cur && !Tabs.cur.url ? Tabs.cur : null;
      if (empty) Tabs.load(empty, url); else Tabs.create(url, { after: Tabs.list[Tabs.list.length - 1] });
      if (m.fromName && m.fromName !== "HUB") toast("Suche aus " + m.fromName + ": „" + (q.length > 40 ? q.slice(0, 38) + "…" : q) + "“");
      if (m.request) HubBus.reply(m.request, { ok: true });
    }
  });
  Opt.onChange(() => { Folder.show(); App.syncBar(); if (Tabs.cur && !Tabs.cur.url) Start.render(); });
  await Folder.init();
  await Downloads.init();
  if (Hub) Hub.ready();   // Nachrichten abholen, die beim Start schon warteten
  if (!DESKTOP) toast("Librario läuft im HUB. Hier im Browser öffnen sich Seiten in neuen Fenstern.", 5000);
  window.addEventListener("focus", () => { if (Tabs.cur && !Tabs.cur.url) Start.render(); Folder.init(); });
})();
// für automatische Tests
window.__librario = { Tabs, App, Downloads, SaveDlg, Folder, Bookmarks, History, Opt, Start, Pass, Suggest };

/* ================= Daneben: Librario als Spalte in einer anderen App ================= */
if (SIDE) {
  document.body.classList.add("side");
  document.title = "Librario daneben";
  $("btnSideClose").title = "Daneben schließen (Strg+Umschalt+L)" + (SIDE_NAME ? " – zurück zu " + SIDE_NAME : "");
  $("btnSideClose").onclick = () => HubSide.close();
  $("btnPop").onclick = () => HubSide.popout(Tabs.cur && Tabs.cur.url ? Tabs.cur.url : "");
  // Breite mit der Maus am linken Rand
  const grip = $("sideGrip");
  let drag = false;
  grip.addEventListener("pointerdown", e => { e.preventDefault(); drag = true; grip.setPointerCapture(e.pointerId); document.body.classList.add("grip-drag"); });
  grip.addEventListener("pointermove", e => { if (drag) HubSide.width(e.screenX); });
  const end = e => { if (!drag) return; drag = false; document.body.classList.remove("grip-drag"); HubSide.width(e.screenX, true); };
  grip.addEventListener("pointerup", end); grip.addEventListener("pointercancel", end);
}
