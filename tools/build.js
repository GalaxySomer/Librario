#!/usr/bin/env node
// Erstellt app/manifest.json (Dateiliste mit Prüfsummen und Versionen) und dist/librario.html (Browser-Version mit allen Features).
//   node tools/build.js              Versionen geänderter Features automatisch erhöhen
//   node tools/build.js --version 2.1.0   App-Version festlegen
//   node tools/build.js --features core,avr --out dist/test.html   Browser-Version nur mit bestimmten Features
"use strict";
const fs = require("fs"), path = require("path"), crypto = require("crypto");
const { assemble, withDeps } = require("./assemble");

const ROOT = path.join(__dirname, ".."), APP = path.join(ROOT, "app");
const arg = n => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : null; };
const meta = JSON.parse(fs.readFileSync(path.join(APP, "features.json"), "utf8"));
// Abhängigkeiten: "requires": { "hub": "2.4.0", "apps": { "skriva": "2.3.0" } } für die ganze App oder je Feature.
// Der HUB (ab 2.4.0) installiert sonst nichts, was ein zu alter HUB oder eine zu alte andere App nicht kann.
function checkReq(r, where) {
  if (r == null) return;
  const bad = m => { throw new Error("features.json, " + where + ": " + m); };
  if (typeof r !== "object") bad("requires muss ein Objekt sein");
  for (const k of Object.keys(r)) if (k !== "hub" && k !== "apps") bad("unbekannter Schlüssel „" + k + "“ in requires");
  if (r.hub != null && !/^\d+\.\d+\.\d+$/.test(r.hub)) bad("requires.hub muss eine Version wie 2.4.0 sein");
  for (const [id, v] of Object.entries(r.apps || {})) if (!/^[a-z0-9][a-z0-9-]*$/.test(id) || !/^\d+\.\d+\.\d+$/.test(v)) bad("requires.apps." + id + " muss eine Version wie 1.2.0 sein");
}
checkReq(meta.requires, "App");
// Eigene Einstellungen der App, die der HUB (ab 2.5.1) unter „Einstellungen“ anzeigt
const COL = /^#[0-9a-f]{3,8}$/i, ID = /^[a-z0-9][a-z0-9-]*$/;
for (const s of meta.settings || []) {
  const bad = m => { throw new Error("features.json, settings." + s.id + ": " + m); };
  if (!ID.test(s.id || "") || !s.title || !Array.isArray(s.choices) || s.choices.length < 2) bad("braucht id, title und mindestens zwei choices");
  if (!s.choices.some(c => c.id === s.default)) bad("default muss eine der choices sein");
  for (const c of s.choices) {
    if (!ID.test(c.id || "") || !c.name) bad("jede Wahl braucht id und name");
    for (const [k, v] of Object.entries(c.preview || {})) if (typeof v === "string" && !COL.test(v)) bad("preview." + k + " muss eine Farbe wie #ffffff sein");
  }
}
for (const f of meta.features) checkReq(f.requires, "Feature " + f.id);
const oldMan = (() => { try { return JSON.parse(fs.readFileSync(path.join(APP, "manifest.json"), "utf8")); } catch (e) { return null; } })();

const sha = buf => crypto.createHash("sha256").update(buf).digest("hex");
const rel = p => path.relative(APP, p).split(path.sep).join("/");
const list = dir => fs.existsSync(dir) ? fs.readdirSync(dir).sort().map(n => path.join(dir, n)) : [];
const files = [];
function collect(fid, dir) {
  for (const p of list(path.join(dir, "css"))) if (p.endsWith(".css")) files.push({ path: rel(p), feature: fid, type: "css" });
  for (const p of list(path.join(dir, "js"))) if (p.endsWith(".js")) files.push({ path: rel(p), feature: fid, type: "js" });
  for (const p of list(path.join(dir, "data"))) files.push({ path: rel(p), feature: fid, type: "data", id: path.basename(p).replace(/\.[^.]+$/, "") });
  for (const p of list(path.join(dir, "tools"))) files.push({ path: rel(p), feature: fid, type: "tool" });
  for (const p of list(path.join(dir, "assets"))) files.push({ path: rel(p), feature: fid, type: "asset" });
}
collect("core", path.join(APP, "core"));
files.push({ path: "index.template.html", feature: "core", type: "template" });
for (const f of meta.features) if (f.id !== "core") {
  if (!fs.existsSync(path.join(APP, "features", f.id))) throw new Error("Ordner fehlt: features/" + f.id);
  collect(f.id, path.join(APP, "features", f.id));
}
// Ladereihenfolge: Nummer vor dem Dateinamen (über alle Features hinweg)
const num = p => parseInt(path.basename(p), 10) || 0;
files.sort((a, b) => (a.type === b.type ? num(a.path) - num(b.path) : 0));
const typeOrder = { template: 0, css: 1, data: 2, js: 3, tool: 4, asset: 5 };
files.sort((a, b) => typeOrder[a.type] - typeOrder[b.type] || num(a.path) - num(b.path) || a.path.localeCompare(b.path));
for (const f of files) {
  const buf = fs.readFileSync(path.join(APP, f.path));
  f.size = buf.length; f.sha256 = sha(buf);
}

const bump = v => { const p = String(v || "0.0.0").split(".").map(Number); p[2]++; return p.join("."); };
let anyChanged = !oldMan || JSON.stringify(oldMan.settings || null) !== JSON.stringify(meta.settings || null);
const features = meta.features.map(f => {
  const own = files.filter(x => x.feature === f.id);
  const hash = sha(own.map(x => x.path + ":" + x.sha256).join("\n"));
  const old = oldMan && oldMan.features.find(x => x.id === f.id);
  const changed = !old || old.hash !== hash;
  if (changed) anyChanged = true;
  return Object.assign({}, f, { deps: f.deps || [], required: !!f.required, version: !old ? "1.0.0" : changed ? bump(old.version) : old.version,
    size: own.reduce((a, x) => a + x.size, 0), hash });
});
// neueste HUB-Version (tools/hub.json, von Hand gepflegt): ältere HUBs ohne Selbst-Update zeigen damit einen Hinweis
const HUB = require("./hub.json");
const HUB_INFO = { latest: HUB.latest, release: "https://github.com/" + HUB.repo + "/releases/tag/hub-v" + HUB.latest };
const version = arg("--version") || (!oldMan ? "1.0.0" : anyChanged ? bump(oldMan.version) : oldMan.version);
const manifest = {
  schema: 1, app: meta.app, version, date: anyChanged || !oldMan ? new Date().toISOString().slice(0, 10) : oldMan.date,
  repo: "GalaxySomer/Librario", branch: "main", hub: HUB_INFO,
  ...(meta.requires ? { requires: meta.requires } : {}),
  ...(meta.settings ? { settings: meta.settings } : {}),
  features, files
};
fs.writeFileSync(path.join(APP, "manifest.json"), JSON.stringify(manifest, null, 1) + "\n");

const want = arg("--features") ? withDeps(manifest, arg("--features").split(",")) : manifest.features.map(f => f.id);
const out = path.resolve(ROOT, arg("--out") || "dist/librario.html");
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, assemble(manifest, want, p => fs.readFileSync(path.join(APP, p), "utf8"), { inline: true }));
console.log("Version " + version + (anyChanged ? " (geändert)" : "") + " · " + files.length + " Dateien · " + out + " (" + want.join(", ") + ")");
