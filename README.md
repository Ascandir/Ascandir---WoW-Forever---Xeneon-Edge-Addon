# Ascandir – WoW Forever – Xeneon Edge

Ein Widget **„WoW Forever“** für die **Corsair Xeneon Edge**, das live zeigt, was in WoW Forever passiert. In den Widget-Einstellungen von iCUE wählst du unter **Anzeige**, was es zeigt. Für mehrere Ansichten gleichzeitig platzierst du das Widget einfach mehrmals:

| Anzeige | Inhalt |
|---|---|
| **Charakter** | Charakterfenster wie im Spiel: Charakterbild aus dem Spiel (8 Blickwinkel, per Wischen drehbar), Ausrüstung mit Gegenstandsstufe, Reiter für **Werte, Ruf, Fertigkeiten, Währungen** |
| **Taschen** | alle Taschen live in einem Raster, Bank vom letzten Besuch |
| **Karte** | **OpenMap-Karte** (OpenMaps echte nahtlose Karte, kachelweise übertragen), **nahtlos aus WoW-Karten** oder einzelne Zone – frei verschieb- und zoombar, mit Live-Position, Blickrichtung, Laufspur und Quest-Markierungen |
| **Damage-Meter** | Schaden und Heilung der Gruppe live, pro Kampf und gesamt |
| **Quests** | Questlog live mit Fortschritt, abgeschlossen und verfolgt |

## Installation

1. **[AscandirXeneonEdge-Setup.exe](dist/AscandirXeneonEdge-Setup.exe)** herunterladen (auf GitHub anklicken, dann oben rechts auf **Download**) und starten.
   Windows warnt eventuell („Der Computer wurde durch Windows geschützt“), weil das Programm nicht signiert ist: **Weitere Informationen → Trotzdem ausführen**.
2. Im Installer:
   - **Begleit-App** wird installiert (ohne Adminrechte).
   - **Ingame-Addon** wird in deinen WoW-Ordner kopiert. Der Installer schlägt den Ordner vor, bei dir `D:\Battle.net\Games\World of Warcraft\_forever_`.
   - **Mit Windows starten** ist angehakt.
   - Am Ende **„Widget in iCUE importieren“** angehakt lassen: iCUE öffnet den Import für „WoW Forever“.
3. WoW starten (bzw. neu starten, damit das Addon geladen wird).
4. In iCUE „WoW Forever“ auf die Xeneon Edge ziehen und in den Widget-Einstellungen die **Anzeige** wählen. Für weitere Ansichten das Widget noch einmal hinzufügen.

Fertig. Die Begleit-App läuft unsichtbar im Infobereich der Taskleiste (Symbol mit goldenem Pfeil). Ein Rechtsklick zeigt den Status.

Deinstallieren: Windows-Einstellungen → Apps → „Ascandir Xeneon Edge“.

## Wie es funktioniert

WoW lässt Addons nichts nach außen schicken und keine Dateien schreiben (außer beim `/reload`/Ausloggen). Deshalb:

- Das **Addon** zeigt oben links im Spiel einen **winzigen Farbstreifen** (256 × 8 Pixel). Darin stecken Position, Gold, Stufe und reihum alle Taschenplätze, Ausrüstung, Werte, Ruf, Fertigkeiten und Quests. Geändertes kommt sofort, der Rest alle paar Sekunden.
- Die **Begleit-App** liest nur diesen Streifen, etwa 8-mal pro Sekunde, und gibt die Daten an die Widgets. Läuft WoW nicht, ruht sie fast vollständig. Sie ist 50 KB groß und nutzt das in Windows eingebaute .NET.
- Das **Damage-Meter** liest das WoW-Kampflog. Das Addon schaltet es automatisch ein.
- **Kartenbilder:** Betrittst du eine Zone zum ersten Mal, zeichnet das Addon die Zonenkarte etwa 1 Sekunde in die Bildschirmmitte und die App fotografiert sie. Die Kontinentkarte kommt beim ersten Mal mit. Danach liegt alles im Zwischenspeicher. OpenMap & Co. bleiben dabei unberührt.
- **Charakterbild:** Beim Login und nach jedem Ausrüstungswechsel zeigt das Addon deinen Charakter etwa 2 Sekunden aus 8 Blickwinkeln in der Bildschirmmitte (WoWs eigenes Modell mit Gesicht, Frisur, Transmog). Die App macht daraus Bilder mit durchsichtigem Hintergrund. Nie im Kampf.
- **Icons und Gegenstandsnamen** kommen von Wowhead und werden zwischengespeichert. Dafür braucht die App Internet.

## Befehle im Spiel

| Befehl | Wirkung |
|---|---|
| `/xew karte` | Karte der aktuellen Zone (neu) übertragen |
| `/xew kontinent` | alle Zonen des Kontinents übertragen (für die nahtlose Karte, ca. 30 Sekunden) |
| `/xew openmap` | OpenMaps Karte des Kontinents übertragen (Karten-Stil „OpenMap-Karte“, braucht das Addon OpenMap) |
| `/xew bild` | Charakterbild neu aufnehmen |
| `/xew stopp` | laufende Bildübertragung abbrechen |
| `/xew autokarte` | neue Zonen automatisch übertragen (an/aus, Standard: an) |
| `/xew pixel` | Live-Streifen an/aus |
| `/xew log` | Kampflog fürs Damage-Meter an/aus |
| `/xew sync` | Namen, Gilde, Bank, Questtexte sofort speichern (lädt die UI neu) |
| `/xew status` | Status |

## Gut zu wissen

- **Live-Streifen:** Nichts darf die linke obere Ecke von WoW verdecken. **HDR funktioniert** (Windows-HDR und HDR im Spiel): Der Streifen trägt einen Graukeil mit, die App misst ihn in jedem Bild und liest die Daten relativ dazu. Kartenbilder werden dabei auf ihre normalen Farben zurückgerechnet.
- **OpenMap-Karte:** `/xew openmap` öffnet die Weltkarte mit goldenem Rahmen um den Aufnahmebereich und einem Fenster „Aufnahme starten“. Erst nach dem Klick (und 3 Sekunden Countdown) schiebt OpenMaps Ansicht Stück für Stück über den Kontinent (über OpenMaps offizielle Schnittstelle `OpenMapAPI`) und fotografiert jede Kachel. Danach kommt die Weltkarte wieder an ihren Platz. Symbole, die OpenMap gerade zeigt (Städte, Questie-Symbole), sind mit im Bild; dein Pfeil wird dafür kurz ausgeblendet.
- **Ansicht-Buttons:** Unten im Widget wechselst du per Touch zwischen Charakter, Taschen, Karte, Damage-Meter und Quests (abschaltbar in den Widget-Einstellungen).
- **Nahtlose Karte:** Zonen, die noch nie übertragen wurden, zeigen nur die gröbere Kontinentkarte. `/xew kontinent` holt alle auf einmal. An den Zonengrenzen überlappen sich die Zonenbilder leicht.
- **Namen neuer Gegenstände und Quests** holt die App von Wowhead. Die Questzieltexte kommen beim nächsten Login oder mit `/xew sync`.
- **Andere Addons** (OpenMap, Questie, Baganator, FlareUI): Das Addon liest nur Daten und verändert keine fremden Fenster.
- **Blizzards Regeln:** Es wird nichts automatisiert und kein Spielspeicher gelesen. Das Auslesen eines Bildschirmbereichs durch ein Fremdprogramm ist trotzdem eine Grauzone. Nutzung auf eigenes Risiko.

## Probleme?

| Anzeige im Widget | Lösung |
|---|---|
| „Begleit-App nicht gestartet“ | Startmenü → Ascandir Xeneon Edge |
| „WoW läuft nicht“ | WoW starten |
| „Kein Live-Signal“ | linke obere Ecke frei? `/xew` → Live-Streifen an, ggf. Streifengröße „Groß“. Sonst Taskleisten-Symbol → Diagnose erstellen |
| Karte fehlt | `/xew karte` bzw. `/xew kontinent` |
| Charakterbild fehlt | `/xew bild` (nicht im Kampf) |

Rechtsklick auf das Taskleisten-Symbol → **Protokoll öffnen** zeigt, was die App gerade macht. Mit **WoW-Ordner wählen …** stellst du den Ordner von Hand ein.

## CurseForge

Das Repo ist vorbereitet, das Addon per GitHub-Aktion auf CurseForge zu veröffentlichen: Projekt auf <https://authors.curseforge.com> anlegen, API-Token erzeugen, im GitHub-Repo unter *Settings → Secrets and variables → Actions* `CF_API_KEY` (Secret) und `CF_PROJECT_ID` (Variable) eintragen, dann ein Tag wie `v3.0.1` pushen.

## Für Entwickler

```
addon/Ascandir_XeneonEdge/   Ingame-Addon (Lua): Records.lua (Live-Datensätze), Pixel.lua (Streifen), Capture.lua (Karten, Charakterbild)
companion/src/               Begleit-App (C#, .NET Framework 4.x): Core (Streifen, Dateien, Kampflog), Web (localhost:47800), Program (Tray)
widgets/                     Ansichten (charakter, taschen, karte, damage, quests) + shared/; tools/build.py baut daraus ein Widget (widgets/wow)
installer/setup.nsi          Installer (NSIS)
tests/test_e2e.py            Ende-zu-Ende-Test: Addon (lupa) -> App (Mono) -> Widgets (Playwright)
tools/build.py               baut build/ und dist/ (benötigt mono-mcs, nsis, icuewidget-cli)
```

Spielgrafiken gehören Blizzard Entertainment; Icons und Gegenstandsdaten kommen von Wowhead.
