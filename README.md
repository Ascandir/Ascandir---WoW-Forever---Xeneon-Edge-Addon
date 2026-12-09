# Ascandir – WoW Forever – Xeneon Edge

Ein Widget für die **Corsair Xeneon Edge** mit vier Teilen aus WoW Forever:

- **Talente**: die drei Bäume mit Rängen, Voraussetzungen und Wowhead-Beschreibung beim Antippen
- **Werte**: Attribute, Nahkampf, Zauber, Verteidigung, Widerstände, Gold, Ø Gegenstandsstufe
- **Taschen**: alle Taschen in einem Raster (Baganator-Stil), dazu die Bank, sobald du sie einmal geöffnet hast
- **Damage-Meter**: Schaden und Heilung deiner Gruppe, **live**, pro Kampf und gesamt. Begleiter werden dem Besitzer zugerechnet.

**Kein Zusatzprogramm.** Das Widget liest zwei Dateien direkt über iCUE:
- die Datei des Ingame-Addons (Talente, Werte, Taschen)
- das WoW-Kampflog (Damage-Meter)

---

## Downloads

- [Ascandir_XeneonEdge-Addon.zip](dist/Ascandir_XeneonEdge-Addon.zip): das Ingame-Addon
- [AscandirWoWForever.icuewidget](dist/AscandirWoWForever.icuewidget): das Widget für iCUE

Auf GitHub die Datei anklicken und oben rechts auf **Download** klicken.

## Einrichtung

1. **Addon:** `Ascandir_XeneonEdge-Addon.zip` nach `D:\Battle.net\Games\World of Warcraft\_forever_\Interface\AddOns\` entpacken. Danach WoW komplett neu starten.
2. **Widget:** Doppelklick auf `AscandirWoWForever.icuewidget` und es in iCUE auf die Xeneon Edge ziehen. In voller Breite stehen alle vier Teile nebeneinander, in kleineren Größen gibt es Reiter.
3. **Im Spiel:** **`/xew`** eingeben. Das speichert die Daten (die Oberfläche lädt kurz neu) und verbindet das Kampflog.

In den Widget-Einstellungen von iCUE stehen der WoW-Ordner (`D:/Battle.net/Games/World of Warcraft/_forever_`) und dein Account-Ordner (`134976785#1`). Beide sind schon eingetragen.

## Was wann aktuell ist

| Teil | Aktualisierung |
|---|---|
| Damage-Meter | live (wenige Sekunden Verzögerung, so schnell wie WoW das Kampflog schreibt) |
| Talente, Werte, Taschen | bei `/xew`, `/reload` oder Ausloggen |

WoW lässt Addons nur beim Neuladen oder Ausloggen in Dateien schreiben. Ganz ohne Zusatzprogramm geht es deshalb nicht live für Taschen und Talente.

## Befehle

| Befehl | Wirkung |
|---|---|
| `/xew` | Daten speichern (UI neu laden) |
| `/xew log` | Kampflog automatisch einschalten (an/aus, Standard: an) |
| `/xew status` | Status anzeigen |

## Gut zu wissen

- **Kampflog:** Das Addon schaltet beim Login und bei jedem `/xew` das WoW-Kampflog ein und beginnt eine neue Datei. So findet das Widget sie sofort. Die Dateien liegen in `_forever_\Logs` und können mit der Zeit groß werden. Alte `WoWCombatLog-…txt` kannst du gefahrlos löschen.
- **Startreihenfolge:** Startet iCUE erst nach WoW, findet das Widget das Kampflog nach dem nächsten `/xew`.
- **Icons** holt das Widget von Wowhead (braucht Internet). Ohne Verbindung erscheinen Buchstaben.
- **Andere Addons** (OpenMap, Questie, Baganator, FlareUI): Das Addon liest nur Daten und fasst keine Fenster an.
- **Blizzards Regeln:** Es wird nichts automatisiert und kein Bildschirm ausgelesen. Das Widget liest nur Dateien, die WoW selbst schreibt (wie Warcraft Logs).

## Probleme?

| Anzeige | Lösung |
|---|---|
| „Noch keine Addon-Daten“ | im Spiel `/xew` |
| „Kampflog: wartet“ | im Spiel `/xew` |
| „Dateizugriff von iCUE noch nicht bereit“ | iCUE aktualisieren (der Dateizugriff für Widgets ist neu) und das Widget neu hinzufügen |
| Anderer WoW-Ordner | iCUE erlaubt nur fest eingetragene Ordner (`manifest.json`, `permissions`). Gib mir Bescheid, dann trage ich ihn ein. |

## Auf CurseForge veröffentlichen

1. Auf <https://authors.curseforge.com> ein Projekt anlegen (World of Warcraft → Addon) und die **Projekt-ID** notieren.
2. Unter <https://authors.curseforge.com/account/api-tokens> einen **API-Token** erzeugen.
3. Im GitHub-Repo unter **Settings → Secrets and variables → Actions** das Secret `CF_API_KEY` (Token) und die Variable `CF_PROJECT_ID` (Projekt-ID) anlegen.
4. Neue Version: Version in der `.toc` erhöhen, ein Tag wie `v2.0.1` pushen. Die Aktion „CurseForge“ lädt hoch.

Erkennt CurseForge die Spielversion „WoW Forever“ nicht automatisch, lade die erste Version einmal von Hand hoch.

## Für Entwickler

```
addon/Ascandir_XeneonEdge/   Ingame-Addon (Lua)
widget/                      iCUE-Widget (HTML/CSS/JS, Plugin "File System Provider")
tests/                       Test ohne WoW und iCUE (pip install lupa playwright)
tools/build.py               baut dist/ (npm install -g icuewidget-cli)
```
