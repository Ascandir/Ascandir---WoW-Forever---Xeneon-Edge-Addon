# Ascandir – WoW Forever – Xeneon Edge

Ein Widget für die **Corsair Xeneon Edge**, das deinen WoW-Forever-Charakter zeigt:

- **Karte mit Live-Position**: Zonenkarte, Spielerpfeil mit Blickrichtung, Laufspur und Quest-Markierungen
- **Charakter**: animiertes 3D-Modell mit deiner aktuellen Ausrüstung, Ausrüstungsplätze wie im Charakterfenster, Werte, Widerstände, Leben/Ressource/EP live
- **Talente**: die drei klassischen Bäume mit echten Icons und Hintergründen
- **Taschen**: alle Taschen in einem Raster (Baganator-Stil), dazu die Bank, sobald du sie einmal geöffnet hast
- **Quests**: Questlog mit Zielen, Fortschritt und Schwierigkeitsfarben. Tippst du eine Quest an, wird sie auf der Karte hervorgehoben.

Das Projekt hat drei Teile:

| Teil | Was er macht |
|---|---|
| **Ingame-Addon** `Ascandir_XeneonEdge` | sammelt die Daten im Spiel |
| **Begleit-App** (Windows, kein Installieren nötig) | liest die Daten und stellt sie dem Widget bereit |
| **iCUE-Widget** | die Anzeige auf der Xeneon Edge |

---

## Downloads

Alle Dateien liegen im Ordner [`dist`](dist):

- [Ascandir_XeneonEdge-Addon.zip](dist/Ascandir_XeneonEdge-Addon.zip): das Ingame-Addon
- [Ascandir_XeneonEdge-Begleit-App.zip](dist/Ascandir_XeneonEdge-Begleit-App.zip): die Begleit-App
- [AscandirWoWForever.icuewidget](dist/AscandirWoWForever.icuewidget): das Widget für iCUE

Auf GitHub die Datei anklicken und dann oben rechts auf **Download** (Pfeil-Symbol).

---

## Einrichtung (einmalig, ca. 5 Minuten)

### 1. Addon installieren
Entpacke `Ascandir_XeneonEdge-Addon.zip` nach:

```
World of Warcraft\_forever_\Interface\AddOns\
```

Danach muss es dort den Ordner `AddOns\Ascandir_XeneonEdge` mit der `.toc`-Datei darin geben. Starte das Spiel komplett neu, denn ein `/reload` erkennt neue Addons nicht.

> Sobald das Addon auf CurseForge ist, geht das auch über die CurseForge-App (siehe unten).

### 2. Begleit-App starten
1. Entpacke `Ascandir_XeneonEdge-Begleit-App.zip` an einen festen Ort, z. B. `Dokumente\Ascandir Xeneon Edge`.
2. Doppelklick auf **`Start.bat`**. Es öffnet sich ein schwarzes Fenster. Lass es offen.
3. Optional: **`Autostart-einrichten.bat`** startet die App ab jetzt automatisch mit Windows (minimiert).

Die App findet deinen WoW-Ordner selbst. Klappt das nicht, lege neben `Start.bat` eine Datei `config.json` an:
```json
{ "wowPath": "D:\\Spiele\\World of Warcraft" }
```

Falls Windows warnt („Der Computer wurde durch Windows geschützt“): auf **Weitere Informationen → Trotzdem ausführen** klicken. Die App ist ein lesbares PowerShell-Skript.

### 3. Widget in iCUE importieren
Doppelklick auf `AscandirWoWForever.icuewidget`, oder in iCUE bei den Widgets auf **+** klicken und die Datei auswählen. Zieh das Widget dann auf die Xeneon Edge. Am besten passt die größte Größe (ganze Breite), dann sind Karte und Reiter gleichzeitig zu sehen.

### 4. Im Spiel
1. Einloggen und **`/xew sync`** eingeben. Das speichert deine Daten (lädt die Oberfläche kurz neu) und überträgt danach automatisch die Bilder.
2. In jeder neuen Zone einmal **`/xew karte`** eingeben, damit die Zonenkarte ins Widget kommt. Mit `/xew autokarte` passiert das automatisch beim ersten Betreten einer Zone.

Fertig.

---

## Befehle im Spiel

| Befehl | Wirkung |
|---|---|
| `/xew sync` | Daten fürs Widget speichern (UI-Neuladen) und danach Bilder übertragen |
| `/xew bilder` | Icons, Porträt, Talent-Hintergründe und die aktuelle Karte übertragen |
| `/xew karte` | nur die Karte der aktuellen Zone übertragen |
| `/xew autokarte` | neue Zonen automatisch übertragen (an/aus) |
| `/xew syncbilder` | Bilder nach `/xew sync` automatisch übertragen (an/aus, Standard: an) |
| `/xew pixel` | Live-Streifen oben links (an/aus) |
| `/xew status` | Status anzeigen |

---

## Was live ist und was nicht

WoW erlaubt Addons nicht, Daten direkt nach außen zu schicken. Deshalb gibt es zwei Wege:

- **Live (ca. 0,2 Sekunden Verzögerung):** Position, Blickrichtung, Zone, Stufe, EP, Leben, Ressource, Gold, Kampf-Status. Das Addon zeigt dafür oben links einen **winzigen Farbstreifen** (ca. 84 × 4 Pixel), den die Begleit-App ausliest.
- **Beim Speichern (`/xew sync`, Ausloggen, `/reload`):** Ausrüstung, Taschen, Talente, Quests, Werte. Ändert sich davon etwas, zeigt das Widget unten den Hinweis „geändert – /xew sync aktualisiert“.

### Bilder (Icons, Karten, Porträt)
Damit alles wie im Spiel aussieht, zeichnet das Addon bei `/xew bilder` bzw. `/xew karte` die Grafiken aus den Spieldateien **etwa 1–2 Sekunden** in die Bildschirmmitte. Die Begleit-App fotografiert sie und schneidet sie aus. Währenddessen kurz nicht bewegen und nichts über das Spiel legen. Im Kampf passiert das nie.

### Das 3D-Modell
Der Charakter wird mit dem Modellbetrachter von **Wowhead** gezeigt. Die Begleit-App lädt die Modelldaten beim ersten Mal aus dem Internet und speichert sie in `daten\modelviewer`. Die erste Anzeige dauert deshalb etwas.

- Rasse, Geschlecht und Ausrüstung kommen aus dem Spiel. **Gesicht, Hautfarbe und Frisur** gibt das Spiel nicht an Addons weiter: Stell sie einmal unter **Aussehen** im Charakter-Reiter ein. Das wird gespeichert.
- Neue Forever-Gegenstände, die Wowhead (noch) nicht kennt, fehlen am Modell.
- Unten im Modell kannst du Animationen wählen (Stehen, Tanzen, Jubeln …). Das Modell dreht sich langsam von selbst und hält kurz an, wenn du es antippst.

---

## Verträglichkeit mit anderen Addons

Das Addon **liest nur** und fasst kein fremdes Fenster an. Es ist auf diese Addons ausgelegt (im Spiel noch nicht ausprobiert):

- **OpenMap**: Die Weltkarte bleibt unberührt. Für das Widget zeichnet das Addon ein eigenes Kartenbild.
- **Questie**: Das Addon liest das normale Questlog. Questies Anzeige bleibt, wie sie ist.
- **Baganator**: Das Addon liest die Taschen direkt über die Spiel-Schnittstelle.
- **FlareUI**: Der Live-Streifen hängt an keinem UI-Fenster und liegt ganz oben. Ihn sollte nichts verdecken. Falls doch ein FlareUI-Element in der linken oberen Ecke liegt, verschieb es ein paar Pixel.

---

## Probleme?

| Anzeige im Widget | Lösung |
|---|---|
| „Begleit-App nicht erreichbar“ | `Start.bat` starten und das Fenster offen lassen |
| „WoW läuft nicht“ | WoW starten. Die App sucht das Fenster selbst. |
| „Kein Live-Signal“ | Liegt etwas über der linken oberen Ecke von WoW? Ist `/xew pixel` an? **HDR** in Windows aus (verfälscht die Farben). Im Spiel **„Fenstermodus (Vollbild)“** nutzen. |
| „Keine Addon-Daten“ | im Spiel `/xew sync` |
| Karte fehlt | `/xew karte` in der Zone |
| grüne Karte | deutsches Forever-Kartenproblem. Die Karten-Fix-Addons reparieren nur die Blizzard-Karte, nicht das Bild fürs Widget. Kommt das vor, gib mir Bescheid. |
| Icons nur als Buchstaben | `/xew bilder` |
| 3D-Modell lädt nicht | Die Begleit-App braucht Internet für Wowhead. Ausschalten geht in den Widget-Einstellungen von iCUE („3D character“). |

**Vorschau ohne iCUE:** Läuft die App, kannst du das Widget im Browser öffnen: <http://localhost:47800/widget/index.html>. Das ist praktisch zum Testen, oder um es auf einem anderen Bildschirm im Vollbild (F11) zu zeigen.

### Hinweis zu Blizzards Regeln
Das Addon und die App automatisieren nichts im Spiel und lesen keinen Spielspeicher. Die App liest nur einen kleinen Bildschirmbereich, ähnlich wie eine Aufnahmesoftware. Trotzdem ist das Auslesen von Spieldaten durch Fremdprogramme eine Grauzone in Blizzards Nutzungsbedingungen. Die Nutzung geschieht auf eigenes Risiko.

---

## Auf CurseForge veröffentlichen

Das Repo ist so vorbereitet, dass GitHub das Addon automatisch auf CurseForge hochlädt:

1. Auf <https://authors.curseforge.com> ein neues Projekt anlegen: **World of Warcraft → Addon**, Name z. B. „Ascandir - Xeneon Edge“. Die **Projekt-ID** steht danach rechts in der Projektübersicht.
2. Unter <https://authors.curseforge.com/account/api-tokens> einen **API-Token** erzeugen.
3. Im GitHub-Repo unter **Settings → Secrets and variables → Actions**:
   - bei *Secrets* `CF_API_KEY` = der Token
   - bei *Variables* `CF_PROJECT_ID` = die Projekt-ID
4. Für eine neue Version: Version in `addon/Ascandir_XeneonEdge/Ascandir_XeneonEdge.toc` erhöhen, committen und ein Tag wie `v1.0.1` pushen. Die Aktion „CurseForge“ baut das Paket und lädt es hoch.

Falls CurseForge die Spielversion „WoW Forever“ beim automatischen Hochladen nicht zuordnet, lade die erste Version einmal von Hand hoch (`dist/Ascandir_XeneonEdge-Addon.zip`) und wähle dort die Forever-Spielversion.

---

## Für Entwickler

```
addon/Ascandir_XeneonEdge/   Ingame-Addon (Lua)
companion/                   Begleit-App (PowerShell 5.1 + C#-Hilfsklasse, Port 47800)
widget/                      iCUE-Widget (HTML/CSS/JS)
tests/                       Test ohne WoW: Mock-API, Pixel-/Bild-Dekodierung, Widget-Vorschau
tools/build.py               baut dist/ (benötigt: npm install -g icuewidget-cli)
```

Test: `pip install lupa pillow` und dann `python3 tests/test_pipeline.py`.

Datenwege der Begleit-App: `/live`, `/snapshot`, `/images`, `/img/<name>.png`, `/item/<id>`, `/modelviewer/...`, `/appearance`, `/widget/...`.

3D-Modell: Wowhead ZamModelViewer, Einbindung angelehnt an [wow-model-viewer](https://github.com/Miorey/wow-model-viewer) (ISC). Spielgrafiken und Modelldaten gehören Blizzard Entertainment bzw. Wowhead.
