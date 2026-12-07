# Librario

Librario ist der Browser im HUB: Surfen in Tabs, ohne das Fenster zu wechseln – und Downloads landen direkt im Projektordner, genau in dem Unterordner, den du aussuchst. Gemacht für das Zusammenspiel mit [Skriva](https://github.com/GalaxySomer/Skriva), [Codia](https://github.com/GalaxySomer/Codia), [Diaplot](https://github.com/GalaxySomer/Diaplot) und [Assemblix](https://github.com/GalaxySomer/Assemblix).

## Was Librario kann

- **Tabs** wie in Chrome: öffnen, schließen (auch mit der mittleren Maustaste), verschieben, duplizieren, geschlossene wieder öffnen. Links mit `target="_blank"` werden neue Tabs. Die offenen Tabs sind beim nächsten Start wieder da.
- **Adresszeile** mit Suche (DuckDuckGo, Google, Ecosia, Startpage oder Bing), **Suchvorschlägen** der Suchmaschine beim Tippen (abschaltbar), Vorschlägen aus Lesezeichen und Verlauf und Schloss für sichere Seiten. Das Suchfeld der Startseite hat dieselben Vorschläge.
- **Letzter Tab zu:** Librario zeigt wieder die Startseite statt eines leeren Fensters.
- **Startseite** mit Suchfeld, deinen Apps aus dem HUB (ein Klick öffnet sie), Schnellzugriff und den letzten Downloads.
- **Lesezeichen** (☆ oder Strg+D, Leiste unter der Adresszeile), **Verlauf** (Strg+H), **Suchen auf der Seite** (Strg+F), **Zoom** je Tab, Drucken, Vollbild, Entwicklertools.
- **Rechtsklick** in Seiten: Link in neuem Tab, Bild speichern oder kopieren, Auswahl suchen, Rechtschreibvorschläge.

## Downloads in den Projektordner

Der Projektordner ist der Ordner von Skriva (wie bei Codia), solange Librario keinen eigenen hat – 📁 oben rechts wählt einen anderen.

- Startet ein Download, fragt Librario **„Download speichern“**: Dateiname, Ordnerbaum des Projektordners (der zuletzt gewählte Unterordner ist schon ausgewählt), **＋ Neuer Ordner**. Daneben **Anderer Ort …** (beliebiger Ort auf dem PC) und **In „Downloads“**.
- Die Datei lädt währenddessen schon im Hintergrund. Schließt man das Fenster, wartet der Download unter ⇩ auf einen Ort.
- Mit **„Nicht mehr fragen“** gehen Downloads ohne Rückfrage in den zuletzt gewählten Ordner. Umschalten im Download-Fenster oder unter HUB → Librario → Einstellungen → Downloads.
- Im Download-Fenster (⇩, Strg+J): Fortschritt, Anhalten, Abbrechen, Öffnen, im Ordner zeigen – und **in der passenden App öffnen**, z. B. eine PDF in Skriva oder eine `.py` in Codia.

## Passwörter mit KeePassXC

Librario speichert selbst keine Passwörter. Dafür nutzt es [KeePassXC](https://keepassxc.org), einen freien Open-Source-Passwortmanager, über dessen offizielle Browser-Schnittstelle (dieselbe wie die Erweiterung keepassxc-browser, verschlüsselt mit NaCl).

1. KeePassXC installieren, eine Datenbank anlegen und unter **Werkzeuge → Einstellungen → Browser-Integration** die Integration einschalten.
2. Auf einer Anmeldeseite auf 🔑 in der Adresszeile klicken → **Mit KeePassXC verbinden** und die Verbindung in KeePassXC bestätigen.
3. Danach zeigt 🔑 die passenden Anmeldungen der Seite: **Einfügen**, Passwort kopieren (wird nach 30 Sekunden aus der Zwischenablage gelöscht), Einmal-Code (TOTP) kopieren, **Passwort erzeugen** mit KeePassXC.
4. Meldest du dich mit neuen Daten an, fragt Librario, ob sie in KeePassXC gespeichert werden sollen (Gruppe „Librario“), bei geändertem Passwort „Aktualisieren“, oder „Nie für diese Seite“.

## „Im Internet suchen“ in allen Apps

Markierst du in Skriva, Codia, Diaplot oder Assemblix Text, erscheint darunter **Im Internet suchen**. Ein Klick öffnet die Suche als Tab in Librario (mit der eingestellten Suchmaschine; ein markierter Link wird direkt geöffnet). Abschaltbar unter HUB → Librario → Einstellungen.

## Zusammenspiel mit dem HUB

- Librario braucht **HUB 2.9.0**. Der HUB zeigt Webseiten in `<webview>` (ohne Zugriff auf den HUB, eigene Sitzung), macht aus neuen Fenstern Tabs, leitet Tastenkürzel weiter und speichert Downloads dort, wo Librario es sagt (`window.hubWeb`).
- **Links aus den anderen Apps** gehen als neuer Tab in Librario auf (Einstellung „Links aus anderen Apps“). Andere Apps können auch selbst eine Seite öffnen: `hubBus.send("librario", "web/open", { url }, { launch: true, focus: true })`.
- Einstellungen im HUB: Downloads (fragen/direkt), Suchmaschine, Suchvorschläge, Links aus anderen Apps, „Im Internet suchen“ in anderen Apps, Farben (hell/dunkel/automatisch).

## Aufbau

```
app/features.json          Features und Einstellungen (Grundlage für das Manifest)
app/index.template.html    Oberfläche
app/core/css/              Aussehen
app/core/js/100-basis.js   Hilfsfunktionen, Einstellungen, Suchmaschinen
app/core/js/200-tabs.js    Tabs mit <webview>, Verlauf, Lesezeichen
app/core/js/300-…          Adresszeile, Suchen, Kontextmenüs, Tastenkürzel, Startseite, Verlauf-Fenster
app/core/js/400-downloads  Projektordner, Downloads, „Download speichern“
app/core/js/500-passwoerter  Passwörter über KeePassXC (🔑, Einfügen, Speichern anbieten)
app/core/js/900-start.js   Start
tools/build.js             erzeugt app/manifest.json (Prüfsummen) und dist/librario.html
```

Nach Änderungen `node tools/build.js` ausführen und `app/manifest.json` mit committen – daran erkennt der HUB das Update.
