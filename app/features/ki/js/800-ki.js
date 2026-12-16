"use strict";

/* ================= KI-Assistent (Feature „ki“, gleiche Datei in Skriva, Diaplot, Codia, Assemblix und Librario) =================
   Ein Chat-Fenster rechts, das mit Claude (Anthropic) oder ChatGPT (OpenAI) spricht. Anbieter, Modell und API-Schlüssel
   stellt man im HUB ein (ab 2.11.0, window.hubAI), ohne HUB im Fenster selbst (Browser-Version).
   Was die KI darf, wählt man unten im Fenster:
     chat      Nur Chat – sieht nichts von der App
     sehen     Nur ansehen – sieht das geöffnete Dokument, ändert nichts
     dokument  Dokument bearbeiten – darf im geöffneten Dokument alles, was man selbst darin kann
     ordner    Ganzer Ordner – dazu alle Dateien im Ordner lesen, anlegen, ändern und löschen
   Jede App meldet sich mit KI.register(adapter) an (eigene Datei 810-ki-<app>.js):
     { app: "Assemblix", key: "assemblix", about: "Systemtext über die App",
       doc(): Name des geöffneten Dokuments oder null, view(): Inhalt des Dokuments als Text für die KI,
       tools: [{ name, description, schema, level: "sehen"|"dokument"|"ordner", run(input) → Text oder Promise }],
       snapshot()/restore(s): Stand vor den Änderungen der KI (Rückgängig), files: { list, read, write, remove, mkdir, changed }  (Ordner),
       hint: Begrüßungstext, place(btn): Knopf in die Kopfzeile setzen } */
const KI = (() => {
  const LEVELS = [
    ["chat", "Nur Chat", "Die KI sieht nichts von der App."],
    ["sehen", "Nur ansehen", "Die KI sieht das geöffnete Dokument, ändert aber nichts."],
    ["dokument", "Dokument bearbeiten", "Die KI darf im geöffneten Dokument alles erstellen und ändern, was du selbst kannst."],
    ["ordner", "Alle Dateien im Ordner", "Die KI darf dazu alle Dateien im Ordner lesen, anlegen, ändern und löschen."]
  ];
  const RANK = { chat: 0, sehen: 1, dokument: 2, ordner: 3 };
  const BROWSER = {   // ohne HUB: Einstellungen im Fenster, Schlüssel nur in diesem Browser
    claude: { name: "Claude (Anthropic)", short: "Claude", url: "https://api.anthropic.com/v1/messages", model: "claude-opus-5-5", keyUrl: "https://console.anthropic.com/settings/keys" },
    openai: { name: "ChatGPT (OpenAI)", short: "ChatGPT", url: "https://api.openai.com/v1/chat/completions", model: "gpt-5", keyUrl: "https://platform.openai.com/api-keys" }
  };
  const FALLBACK = ["claude-fable-5-2", "claude-fable-5-1", "claude-opus-5-5", "claude-opus-5", "claude-sonnet-5-5"];
  const HUB = window.hubAI || null;
  const esc = s => String(s == null ? "" : s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  let A = null, P = "ki-";   // Adapter der App, Präfix für localStorage
  const get = (k, d) => { try { const v = JSON.parse(localStorage.getItem(P + k)); return v == null ? d : v; } catch (e) { return d; } };
  const set = (k, v) => { try { localStorage.setItem(P + k, JSON.stringify(v)); } catch (e) {} };
  let el = {}, history = [], histProvider = null, lastView = "", busy = null, reqId = 0;
  let turnSnap = null, turnChanges = [], turnFiles = [];

  /* ---------- Anbieter ---------- */
  function status() {
    if (HUB) return HUB.status() || { provider: "claude", name: "Claude (Anthropic)", short: "Claude", model: "", ready: false };
    const c = get("browser", { provider: "claude", keys: {}, models: {} }), p = BROWSER[c.provider] ? c.provider : "claude";
    return { provider: p, name: BROWSER[p].name, short: BROWSER[p].short, model: (c.models[p] || BROWSER[p].model).trim(), ready: !!(c.keys[p] || "").trim() };
  }
  async function request(provider, body, signal) {
    if (HUB) {
      const id = "k" + (++reqId) + "-" + Date.now();
      const stop = () => HUB.abort(id);
      signal.addEventListener("abort", stop);
      try { return await HUB.request(id, provider, body); }
      catch (e) { if (signal.aborted) { const er = new Error("Abgebrochen."); er.name = "AbortError"; throw er; } throw e; }
      finally { signal.removeEventListener("abort", stop); }
    }
    const c = get("browser", { keys: {}, models: {} }), key = (c.keys[provider] || "").trim(), b = Object.assign({}, body, { model: status().model });
    let headers;
    if (provider === "claude") {
      headers = { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2026-10-21", "anthropic-dangerous-direct-browser-access": "true" };
      if (FALLBACK.includes(b.model)) { b.fallbacks = "default"; headers["anthropic-beta"] = "server-side-fallback-2026-07-01"; }
    } else headers = { "content-type": "application/json", authorization: "Bearer " + key };
    const r = await fetch(BROWSER[provider].url, { method: "POST", headers, body: JSON.stringify(b), signal });
    return { status: r.status, json: await r.json().catch(() => ({})), model: b.model };
  }

  /* ---------- Werkzeuge ---------- */
  const level = () => get("level", "sehen");
  const allows = l => RANK[level()] >= RANK[l || "sehen"];
  function fileTools() {
    const F = A.files;
    if (!F) return [];
    const parts = p => String(p || "").split(/[\\/]+/).map(s => s.trim()).filter(s => s && s !== ".");
    const check = p => { if (p.some(s => s === "..")) throw new Error("Ungültiger Pfad."); return p; };
    const list = [
      { name: "ordner_liste", level: "ordner", description: "Listet Dateien und Unterordner im Ordner der App auf. pfad leer = oberste Ebene. tiefe = wie viele Ebenen (Standard 2, höchstens 6).",
        schema: { type: "object", properties: { pfad: { type: "string" }, tiefe: { type: "integer" } } },
        async run(a) {
          const out = [], max = Math.max(1, Math.min(6, a.tiefe || 2));
          async function walk(p, d) {
            let items; try { items = await F.list(p); } catch (e) { out.push("(" + (p.join("/") || "/") + ": " + e.message + ")"); return; }
            items.sort((x, y) => (x.kind === "dir" ? 0 : 1) - (y.kind === "dir" ? 0 : 1) || x.name.localeCompare(y.name));
            for (const it of items) {
              if (/^(\.venv|node_modules|\.git|__pycache__)$/.test(it.name)) continue;
              out.push("  ".repeat(d) + (it.kind === "dir" ? it.name + "/" : it.name));
              if (out.length > 800) return;
              if (it.kind === "dir" && d + 1 < max) await walk([...p, it.name], d + 1);
            }
          }
          await walk(check(parts(a.pfad)), 0);
          return out.join("\n") || "(leer)";
        } },
      { name: "datei_lesen", level: "ordner", description: "Liest eine Textdatei aus dem Ordner (Pfad relativ zum Ordner, z. B. \"Mathe/notizen.txt\").",
        schema: { type: "object", properties: { pfad: { type: "string" } }, required: ["pfad"] },
        async run(a) { const t = await F.read(check(parts(a.pfad))); return t.length > 150000 ? t.slice(0, 150000) + "\n… (gekürzt, " + t.length + " Zeichen)" : t; } },
      { name: "datei_schreiben", level: "ordner", description: "Legt eine Textdatei im Ordner an oder überschreibt sie mit dem ganzen neuen Inhalt. Fehlende Unterordner werden angelegt.",
        schema: { type: "object", properties: { pfad: { type: "string" }, inhalt: { type: "string" } }, required: ["pfad", "inhalt"] },
        async run(a) {
          const p = check(parts(a.pfad)); if (!p.length) throw new Error("Pfad fehlt.");
          await keepFile(p);
          if (F.mkdir && p.length > 1) await F.mkdir(p.slice(0, -1));
          await F.write(p, String(a.inhalt == null ? "" : a.inhalt));
          if (F.changed) await F.changed(p);
          turnChanges.push(p.join("/") + " gespeichert");
          return "Gespeichert: " + p.join("/");
        } },
      { name: "datei_loeschen", level: "ordner", description: "Löscht eine Datei im Ordner (Ordner nur, wenn sie leer sind).",
        schema: { type: "object", properties: { pfad: { type: "string" } }, required: ["pfad"] },
        async run(a) {
          const p = check(parts(a.pfad)); if (!p.length || !F.remove) throw new Error("Geht nicht.");
          let inner = null; try { inner = await F.list(p); } catch (e) {}
          if (inner && inner.length) throw new Error("Der Ordner ist nicht leer. Lösche zuerst die Dateien darin einzeln.");
          await keepFile(p);
          await F.remove(p);
          if (F.changed) await F.changed(p, true);
          turnChanges.push(p.join("/") + " gelöscht");
          return "Gelöscht: " + p.join("/");
        } }
    ];
    if (F.mkdir) list.push({ name: "ordner_anlegen", level: "ordner", description: "Legt einen Unterordner an.",
      schema: { type: "object", properties: { pfad: { type: "string" } }, required: ["pfad"] },
      async run(a) { const p = check(parts(a.pfad)); await F.mkdir(p); if (F.changed) await F.changed(p); turnChanges.push("Ordner " + p.join("/") + " angelegt"); return "Angelegt: " + p.join("/"); } });
    return list;
  }
  // alten Stand einer Datei merken, damit „Rückgängig“ ihn wiederherstellt
  async function keepFile(p) {
    const k = p.join("/");
    const had = turnFiles.find(f => f.k === k);
    if (had) return;
    let old;
    try { old = await A.files.read(p); if (old.length > 4e6) old = undefined; }
    catch (e) { old = e.name === "NotFoundError" || /ENOENT|not ?found|nicht gefunden|existiert nicht/i.test(e.message) ? null : undefined; }
    // nicht lesbar (z. B. Bild, PDF): nicht anfassen, sonst ginge sie ohne Rückgängig verloren
    if (old === undefined) throw new Error("„" + k + "“ ist keine Textdatei (oder zu groß). Solche Dateien ändert oder löscht die KI nicht.");
    turnFiles.push({ k, p, old });
  }
  function tools() {
    if (level() === "chat") return [];
    return [...(A.tools || []), ...fileTools()].filter(t => allows(t.level));
  }
  async function runTool(name, input) {
    const t = tools().find(x => x.name === name);
    if (!t) throw new Error("Das Werkzeug „" + name + "“ ist mit der eingestellten Berechtigung nicht erlaubt.");
    if (RANK[t.level || "sehen"] >= 2 && !turnSnap && A.snapshot) turnSnap = { s: await A.snapshot() };
    const r = await t.run(input || {});
    if (RANK[t.level || "sehen"] >= 2) lastView = "";
    return r == null ? "Erledigt." : typeof r === "string" ? r : JSON.stringify(r);
  }

  /* ---------- Anfrage ---------- */
  function system() {
    const lv = level(), L = LEVELS.find(x => x[0] === lv);
    let s = "Du bist der KI-Assistent in der App „" + A.app + "“ (Teil einer Lern- und Arbeitsumgebung für Studierende mit den Apps Skriva, Diaplot, Codia, Assemblix und Librario im HUB). " +
      "Antworte auf Deutsch, außer der Nutzer schreibt in einer anderen Sprache. Antworte knapp und verständlich. Formeln im Chat schreibst du in LaTeX zwischen $…$.\n" +
      (A.about ? A.about + "\n" : "") +
      "Berechtigung, die der Nutzer gewählt hat: " + L[1] + ". " + L[2] + "\n";
    if (lv === "chat") s += "Du siehst nichts aus der App. Wenn der Nutzer willst, dass du etwas ansiehst oder änderst, sag ihm, dass er unten im KI-Fenster die Berechtigung ändern kann.\n";
    else if (lv === "sehen") s += "Du kannst nichts verändern. Wenn der Nutzer Änderungen will, schlag sie vor; er kann unten „Dokument bearbeiten“ wählen.\n";
    else s += "Benutze die Werkzeuge, um Dinge zu erstellen oder zu ändern, wenn der Nutzer das möchte. Ändere nur, worum gebeten wurde, und sag danach in einem Satz, was du geändert hast. " +
      "Behaupte nie eine Änderung, ohne das Werkzeug benutzt zu haben. Prüfe dein Ergebnis mit den Lese-Werkzeugen, wenn es um etwas Kniffliges geht. Der Nutzer kann alle Änderungen eines Schritts mit einem Klick rückgängig machen.\n";
    if (lv === "ordner" && A.files) s += "Du darfst auch alle Dateien im Ordner der App lesen und bearbeiten (ordner_liste, datei_lesen, datei_schreiben …). Lösche nur, wenn der Nutzer es ausdrücklich will.\n";
    return s;
  }
  function userContent(text) {
    if (level() === "chat" || !A.view) return text;
    let v = "";
    try { v = A.view() || ""; } catch (e) { v = "(Inhalt nicht lesbar: " + e.message + ")"; }
    if (!v) return text;
    if (v.length > 120000) v = v.slice(0, 120000) + "\n… (gekürzt; Einzelheiten mit den Lese-Werkzeugen)";
    if (v === lastView) return text + "\n\n(Das Dokument ist unverändert seit der letzten Nachricht.)";
    lastView = v;
    return "<app_inhalt>\n" + v + "\n</app_inhalt>\n\n" + text;
  }
  async function callClaude(signal) {
    const body = { max_tokens: 16000, system: system(), messages: history, output_config: { effort: "medium" } };
    const T = tools();
    if (T.length) body.tools = T.map(t => ({ name: t.name, description: t.description, input_schema: t.schema }));
    const r = await request("claude", body, signal);
    const j = r.json || {};
    if (r.status < 200 || r.status >= 300) throw apiError(r.status, j.error && j.error.message, r.model);
    const content = j.content || [];
    history.push({ role: "assistant", content });   // vollständig zurückgeben (auch Denk-Blöcke)
    return { text: content.filter(c => c.type === "text").map(c => c.text).join("\n\n"), calls: content.filter(c => c.type === "tool_use").map(c => ({ id: c.id, name: c.name, input: c.input })), stop: j.stop_reason };
  }
  async function callOpenAI(signal) {
    const body = { messages: [{ role: "system", content: system() }, ...history] };
    const T = tools();
    if (T.length) body.tools = T.map(t => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.schema } }));
    const r = await request("openai", body, signal);
    const j = r.json || {};
    if (r.status < 200 || r.status >= 300) throw apiError(r.status, j.error && j.error.message, r.model);
    const ch = (j.choices || [])[0] || { message: { content: "" } }, msg = ch.message;
    history.push(msg);
    const calls = (msg.tool_calls || []).map(c => { let input; try { input = JSON.parse(c.function.arguments || "{}"); } catch (e) { input = { __bad: true }; } return { id: c.id, name: c.function.name, input }; });
    return { text: msg.content || "", calls, stop: ch.finish_reason === "content_filter" ? "refusal" : ch.finish_reason === "length" ? "max_tokens" : "" };
  }
  function apiError(st, msg, model) {
    const who = status().name;
    const t = st === 401 || st === 403 ? "Der API-Schlüssel wurde abgelehnt. Prüfe ihn " + (HUB ? "im HUB unter „Über den HUB → KI-Assistent“." : "bei ⚙.") :
      st === 404 ? "Das Modell „" + model + "“ gibt es bei " + who + " nicht (oder nicht für deinen Schlüssel)." :
      st === 429 ? "Zu viele Anfragen oder kein Guthaben mehr. Warte kurz oder prüfe dein Konto bei " + who + "." :
      st >= 500 ? who + " ist gerade überlastet. Versuch es gleich noch einmal." : "Anfrage fehlgeschlagen (" + st + ").";
    return new Error(t + (msg ? "\n" + msg : ""));
  }
  function addResults(provider, results) {
    if (provider === "claude") history.push({ role: "user", content: results.map(r => ({ type: "tool_result", tool_use_id: r.id, content: r.text, is_error: r.err || undefined })) });
    else results.forEach(r => history.push({ role: "tool", tool_call_id: r.id, content: (r.err ? "Fehler: " : "") + r.text }));
  }
  async function send() {
    if (busy) { busy.abort(); return; }
    const text = el.input.value.trim();
    if (!text) return;
    const st = status();
    if (!st.ready) { openSettings(); return; }
    const provider = st.provider;
    if (histProvider && histProvider !== provider) { history = []; lastView = ""; bubble("info", "Neuer Chat, weil der Anbieter gewechselt wurde."); }
    histProvider = provider;
    el.input.value = ""; autosize();
    bubble("user", text);
    const before = history.length;
    history.push({ role: "user", content: userContent(text) });
    const wait = bubble("wait", "denkt nach …");
    busy = new AbortController();
    el.send.textContent = "■"; el.send.title = "Abbrechen";
    turnSnap = null; turnChanges = []; turnFiles = [];
    let toolsUsed = 0;
    try {
      for (let step = 0; step < 25; step++) {
        const res = await (provider === "claude" ? callClaude : callOpenAI)(busy.signal);
        if (res.text.trim()) { bubble("ai", res.text); el.log.appendChild(wait); }
        if (res.stop === "refusal") { bubble("err", "Die KI hat diese Anfrage abgelehnt."); break; }
        if (!res.calls.length) { if (res.stop === "max_tokens") bubble("info", "Die Antwort wurde wegen der Länge abgeschnitten."); break; }
        wait.querySelector(".ki-txt").textContent = "arbeitet in " + A.app + " …";
        const results = [];
        for (const c of res.calls) {
          toolsUsed++;
          try { if (c.input && c.input.__bad) throw new Error("Ungültige Eingabe (kein gültiges JSON)."); results.push({ id: c.id, text: await runTool(c.name, c.input) }); }
          catch (e) { results.push({ id: c.id, text: e.message || String(e), err: true }); }
        }
        addResults(provider, results);
        if (step === 24) bubble("info", "Angehalten: sehr viele Schritte hintereinander. Schreib „weiter“, wenn die KI weitermachen soll.");
      }
    } catch (e) {
      if (e.name === "AbortError" || /Abgebrochen/.test(e.message)) bubble("info", "Abgebrochen.");
      else bubble("err", /Failed to fetch|NetworkError|Load failed|ERR_INTERNET|ERR_NAME/i.test(e.message) ? "Keine Verbindung zu " + status().name + ". Besteht eine Internetverbindung?" : e.message);
      // unvollständigen Gesprächsschritt verwerfen, damit der Verlauf gültig bleibt
      if (!toolsUsed) history.length = before;
      else {
        const last = history[history.length - 1];
        if (provider === "claude" && last && last.role === "assistant") history.push({ role: "user", content: (last.content || []).filter(c => c.type === "tool_use").map(c => ({ type: "tool_result", tool_use_id: c.id, content: "abgebrochen", is_error: true })) });
        if (provider === "openai" && last && last.role === "assistant" && last.tool_calls) last.tool_calls.forEach(c => history.push({ role: "tool", tool_call_id: c.id, content: "abgebrochen" }));
      }
    }
    wait.remove();
    if (turnChanges.length) {
      const d = bubble("act", "✎ " + summary(turnChanges));
      const snap = turnSnap, files = turnFiles;
      if ((snap && A.restore) || files.length) {
        const b = document.createElement("button");
        b.textContent = "Rückgängig";
        b.onclick = async () => {
          b.disabled = true;
          try {
            if (snap && A.restore) await A.restore(snap.s);
            for (const f of files.slice().reverse()) {
              if (f.old === null) { try { await A.files.remove(f.p); } catch (e) {} } else await A.files.write(f.p, f.old);
              if (A.files.changed) await A.files.changed(f.p, f.old === null);
            }
            b.textContent = "Rückgängig gemacht"; lastView = "";
            history.push({ role: "user", content: "(Hinweis: Der Nutzer hat deine letzten Änderungen rückgängig gemacht.)" }, provider === "claude" ? { role: "assistant", content: [{ type: "text", text: "Verstanden." }] } : { role: "assistant", content: "Verstanden." });
          } catch (e) { b.disabled = false; bubble("err", "Rückgängig ging nicht: " + e.message); }
        };
        d.appendChild(b);
      }
    }
    busy = null;
    el.send.textContent = "Senden"; el.send.title = "";
    refresh();
    el.input.focus();
  }
  function summary(list) {
    const n = {}; list.forEach(x => n[x] = (n[x] || 0) + 1);
    const parts = Object.entries(n).map(([t, k]) => k > 1 ? t + " (" + k + "×)" : t);
    return parts.length > 6 ? parts.slice(0, 6).join(", ") + " und " + (parts.length - 6) + " weitere" : parts.join(", ");
  }

  /* ---------- Anzeige ---------- */
  function md(s) {
    const blocks = [];
    s = String(s).replace(/```[\w+-]*\n?([\s\S]*?)```/g, (_, c) => { blocks.push("<pre><code>" + esc(c.replace(/\n$/, "")) + "</code></pre>"); return "\u0000" + (blocks.length - 1) + "\u0000"; });
    const inline = t => esc(t).replace(/`([^`]+)`/g, "<code>$1</code>").replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>").replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<i>$2</i>");
    const out = []; let list = null;
    const flush = () => { if (list) { out.push("<" + list.t + ">" + list.items.map(i => "<li>" + i + "</li>").join("") + "</" + list.t + ">"); list = null; } };
    s.split("\n").forEach(line => {
      let m;
      if ((m = line.match(/^\u0000(\d+)\u0000$/))) { flush(); out.push(blocks[+m[1]]); return; }
      if ((m = line.match(/^\s*[-*•]\s+(.*)/))) { if (!list || list.t !== "ul") { flush(); list = { t: "ul", items: [] }; } list.items.push(inline(m[1])); return; }
      if ((m = line.match(/^\s*\d+[.)]\s+(.*)/))) { if (!list || list.t !== "ol") { flush(); list = { t: "ol", items: [] }; } list.items.push(inline(m[1])); return; }
      flush();
      if ((m = line.match(/^#{1,6}\s+(.*)/))) { out.push("<h4>" + inline(m[1]) + "</h4>"); return; }
      if (line.trim()) out.push("<p>" + inline(line) + "</p>");
    });
    flush();
    return out.join("").replace(/\u0000(\d+)\u0000/g, (_, i) => blocks[+i]);
  }
  function renderMath(t) {
    if (!window.katex) return;
    t.querySelectorAll("p, li, h4").forEach(n => {
      if (!/\$/.test(n.textContent)) return;
      n.innerHTML = n.innerHTML.replace(/\$\$([^$]+)\$\$|\$([^$\n]+)\$/g, (all, d, i) => {
        try { return katex.renderToString((d || i).replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&"), { displayMode: !!d, throwOnError: true }); } catch (e) { return all; }
      });
    });
  }
  function bubble(kind, text) {
    const d = document.createElement("div");
    d.className = "ki-msg ki-" + kind;
    const t = document.createElement("div");
    t.className = "ki-txt";
    if (kind === "ai") { t.innerHTML = md(text); renderMath(t); } else t.textContent = text;
    d.appendChild(t);
    if (kind === "ai") {
      const acts = document.createElement("div"); acts.className = "ki-acts";
      const cp = document.createElement("button"); cp.textContent = "Kopieren";
      cp.onclick = async () => { try { await navigator.clipboard.writeText(text); cp.textContent = "Kopiert ✓"; } catch (e) {} };
      acts.appendChild(cp); d.appendChild(acts);
    }
    el.log.appendChild(d);
    el.log.scrollTop = el.log.scrollHeight;
    return d;
  }
  function hello() {
    bubble("info", (A.hint || "Frag etwas oder lass dir helfen.") + " Unten stellst du ein, was die KI sehen und ändern darf. Änderungen lassen sich mit „Rückgängig“ zurücknehmen.");
  }

  /* ---------- Fenster ---------- */
  function build() {
    const panel = document.createElement("aside");
    panel.id = "kiPanel"; panel.className = "ki-panel"; panel.hidden = true; panel.setAttribute("aria-label", "KI-Assistent");
    panel.innerHTML = '<div class="ki-resize" title="Breite ändern"></div>' +
      '<div class="ki-head"><b>✨ KI</b><span class="ki-who"></span><span class="ki-sp"></span>' +
      '<button class="ki-hb" data-k="new" title="Neuer Chat">＋ Neu</button><button class="ki-hb" data-k="gear" title="Anbieter, Modell und API-Schlüssel">⚙</button><button class="ki-hb" data-k="close" title="Schließen (Strg+Umschalt+K)">✕</button></div>' +
      '<div class="ki-set" hidden></div><div class="ki-log"></div>' +
      '<div class="ki-bar"><label>Darf <select class="ki-lv">' + LEVELS.map(l => '<option value="' + l[0] + '">' + esc(l[1]) + "</option>").join("") + '</select></label><div class="ki-note"></div></div>' +
      '<div class="ki-in"><textarea rows="1" spellcheck="true"></textarea><button class="ki-send">Senden</button></div>';
    document.documentElement.appendChild(panel);   // nicht in <body>: das wird beim Öffnen schmaler
    el = { panel, log: panel.querySelector(".ki-log"), input: panel.querySelector("textarea"), send: panel.querySelector(".ki-send"), who: panel.querySelector(".ki-who"),
      lv: panel.querySelector(".ki-lv"), note: panel.querySelector(".ki-note"), set: panel.querySelector(".ki-set") };
    const btn = document.createElement("button");
    btn.className = "ki-btn"; btn.type = "button"; btn.title = "KI-Assistent (Strg+Umschalt+K)";
    btn.innerHTML = '<span class="ki-spark">✨</span><span class="ki-lbl">KI</span>';
    btn.onclick = toggle;
    el.btn = btn;
    if (!(A.place && A.place(btn) !== false)) { const sw = document.getElementById("hub-switcher"); if (sw && sw.parentNode) sw.parentNode.insertBefore(btn, sw); else { btn.classList.add("ki-float"); document.body.appendChild(btn); } }
    panel.querySelector(".ki-head").onclick = e => {
      const k = e.target.closest("[data-k]"); if (!k) return;
      if (k.dataset.k === "close") close();
      if (k.dataset.k === "gear") openSettings(true);
      if (k.dataset.k === "new") { if (busy) busy.abort(); history = []; lastView = ""; el.log.innerHTML = ""; hello(); el.input.focus(); }
    };
    el.lv.value = level();
    el.lv.onchange = () => { set("level", el.lv.value); lastView = ""; refresh(); };
    el.send.onclick = send;
    el.input.addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); } e.stopPropagation(); });
    el.input.addEventListener("input", autosize);
    el.input.addEventListener("focus", refresh);
    setInterval(() => { if (!panel.hidden && !busy) refresh(); }, 2500);
    ["keyup", "keypress"].forEach(t => el.input.addEventListener(t, e => e.stopPropagation()));
    // Breite ziehen
    panel.querySelector(".ki-resize").onpointerdown = e => {
      e.preventDefault();
      const move = ev => { const vw = document.documentElement.clientWidth - (window.__hubSideW || 0), w = Math.max(300, Math.min(vw - 200, vw - ev.clientX)); document.documentElement.style.setProperty("--ki-w", w + "px"); };
      const up = () => { removeEventListener("pointermove", move); removeEventListener("pointerup", up); set("w", getComputedStyle(document.documentElement).getPropertyValue("--ki-w").trim()); window.dispatchEvent(new Event("resize")); };
      addEventListener("pointermove", move); addEventListener("pointerup", up);
    };
    if (get("w", "")) document.documentElement.style.setProperty("--ki-w", get("w", ""));
    // innerWidth ist nur der Teil, der der App bleibt (Menüs und Hinweise der App rechnen damit)
    const iw = Object.getOwnPropertyDescriptor(window, "innerWidth");
    if (iw && iw.get && iw.configurable) Object.defineProperty(window, "innerWidth", { configurable: true, enumerable: true,
      get() { return iw.get.call(window) - (!panel.hidden && matchMedia("(min-width: 761px)").matches ? panel.offsetWidth : 0); } });
    document.addEventListener("keydown", e => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && e.key.toLowerCase() === "k") { e.preventDefault(); e.stopPropagation(); toggle(); }
      else if (e.key === "Escape" && !panel.hidden && panel.contains(document.activeElement)) close();
    }, true);
    if (HUB && HUB.onChange) HUB.onChange(() => { refresh(); if (!el.set.hidden) openSettings(); });
    hello();
    refresh();
    if (get("open", false)) open();
  }
  function theme() {
    // dunkel, wenn der Hintergrund der App dunkel ist
    const pick = n => { for (; n; n = n.parentElement) { const c = getComputedStyle(n).backgroundColor; const m = c.match(/\d+(\.\d+)?/g); if (m && (m.length < 4 || +m[3] > 0.5)) return m.slice(0, 3).map(Number); } return [255, 255, 255]; };
    const [r, g, b] = pick(document.querySelector("main, #main, .main, #app, body") || document.body);
    el.panel.classList.toggle("ki-dark", (r * 299 + g * 587 + b * 114) / 1000 < 110);
  }
  // Platz für „Librario daneben“ (HUB 2.10.0) rechts lassen
  function side() { document.documentElement.style.setProperty("--ki-side", (window.__hubSideW || 0) + "px"); }
  addEventListener("hub-side", () => setTimeout(() => { side(); if (el.panel && !el.panel.hidden) window.dispatchEvent(new Event("resize")); }, 0));
  function open() {
    theme(); side();
    el.panel.hidden = false; el.btn.classList.add("on");
    document.documentElement.classList.add("ki-open");
    set("open", true);
    window.dispatchEvent(new Event("resize"));
    refresh();
    if (!status().ready) openSettings();
    setTimeout(() => el.input.focus(), 0);
  }
  function close() {
    el.panel.hidden = true; el.btn.classList.remove("on");
    document.documentElement.classList.remove("ki-open");
    set("open", false);
    window.dispatchEvent(new Event("resize"));
  }
  const toggle = () => el.panel.hidden ? open() : close();
  function refresh() {
    if (!el.panel) return;
    const st = status();
    el.who.textContent = st.ready ? st.short + " · " + st.model : "nicht eingerichtet";
    const lv = level(), L = LEVELS.find(x => x[0] === lv) || LEVELS[1];
    let doc = null; try { doc = A.doc ? A.doc() : null; } catch (e) {}
    el.note.textContent = L[2] + (lv !== "chat" && lv !== "ordner" && A.doc ? (doc ? " Geöffnet: „" + doc + "“." : " Gerade ist nichts geöffnet.") : "") + (lv === "ordner" && !A.files ? " (Diese App hat keinen Ordner.)" : "");
    el.input.placeholder = st.ready ? "Frag etwas … (Enter sendet, Umschalt+Enter neue Zeile)" : HUB ? "Zuerst im HUB einen API-Schlüssel eintragen" : "Zuerst bei ⚙ einen API-Schlüssel eintragen";
  }
  function autosize() { el.input.style.height = "auto"; el.input.style.height = Math.min(180, el.input.scrollHeight) + "px"; }
  function openSettings(toggleIt) {
    const s = el.set;
    if (toggleIt && !s.hidden) { s.hidden = true; return; }
    s.hidden = false;
    const st = status();
    if (HUB) {
      s.innerHTML = (st.ready ? "<p>Die KI benutzt <b>" + esc(st.name) + "</b> mit dem Modell <b>" + esc(st.model) + "</b>. Anbieter, Modell und API-Schlüssel stellst du für alle Apps im HUB ein.</p>"
        : "<p>Für die KI brauchst du einen API-Schlüssel von Anthropic (Claude) oder OpenAI (ChatGPT). Du trägst ihn einmal im HUB ein, dann können ihn alle Apps nutzen.</p>") +
        '<div class="ki-row"><button class="ki-primary" data-s="hub">Im HUB einstellen</button><button data-s="done">Schließen</button></div>';
    } else {
      const c = get("browser", { provider: "claude", keys: {}, models: {} }), p = BROWSER[c.provider] ? c.provider : "claude";
      s.innerHTML = '<label>Anbieter <select data-s="prov">' + Object.entries(BROWSER).map(([k, v]) => '<option value="' + k + '"' + (k === p ? " selected" : "") + ">" + esc(v.name) + "</option>").join("") + "</select></label>" +
        '<label>API-Schlüssel <input data-s="key" type="password" autocomplete="off" spellcheck="false" value="' + esc(c.keys[p] || "") + '"></label>' +
        '<label>Modell <input data-s="model" spellcheck="false" value="' + esc(c.models[p] || BROWSER[p].model) + '"></label>' +
        '<p>Den Schlüssel bekommst du <a href="' + BROWSER[p].keyUrl + '" target="_blank" rel="noopener">hier</a>. Er bleibt nur in diesem Browser und geht direkt an den Anbieter. Jede Anfrage kostet dort ein wenig Guthaben.</p>' +
        '<div class="ki-row"><button class="ki-primary" data-s="done">Fertig</button></div>';
      const save = () => { const k = s.querySelector('[data-s="key"]').value.trim(), m = s.querySelector('[data-s="model"]').value.trim(); c.keys[p] = k; if (m) c.models[p] = m; set("browser", c); refresh(); };
      s.querySelector('[data-s="prov"]').onchange = e => { save(); c.provider = e.target.value; set("browser", c); openSettings(); refresh(); };
      s.querySelector('[data-s="key"]').oninput = save; s.querySelector('[data-s="model"]').oninput = save;
    }
    s.onclick = e => { const b = e.target.closest("button[data-s]"); if (!b) return; if (b.dataset.s === "hub") HUB.openSettings(); s.hidden = true; refresh(); el.input.focus(); };
  }

  function register(adapter) {
    A = adapter; P = "ki-" + (adapter.key || adapter.app || "app").toLowerCase() + "-";
    const go = () => { try { build(); } catch (e) { console.error("KI:", e); } };
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", go); else setTimeout(go, 0);
  }
  // Dateizugriff über den Ordner der App im HUB (hubFs); changed(parts, removed) meldet der App Änderungen
  function hubFiles(changed) {
    const fs = window.hubFs;
    if (!fs) return null;
    return {
      list: async p => (await fs.list(p)).map(e => ({ name: e.name, kind: e.kind === "dir" ? "dir" : "file" })),
      read: async p => { const r = await fs.read(p); const u8 = r.data instanceof Uint8Array ? r.data : new Uint8Array(r.data);
        if (u8.subarray(0, 8000).includes(0)) throw new Error("Das ist keine Textdatei (" + u8.length + " Bytes)."); return new TextDecoder("utf-8").decode(u8); },
      write: (p, t) => fs.write(p, new TextEncoder().encode(t)),
      remove: p => fs.remove(p),
      mkdir: p => fs.mkdir(p),
      changed
    };
  }
  // Apps melden Wechsel des Dokuments, damit der Hinweis unten stimmt und die KI den neuen Stand sieht
  function docChanged() { lastView = ""; refresh(); }
  // Werkzeuge melden, was sie geändert haben (erscheint unter der Antwort mit „Rückgängig“)
  function note(t) { if (busy) turnChanges.push(String(t)); }
  return { register, docChanged, hubFiles, note, open, close, toggle, md, get busy() { return !!busy; } };
})();
