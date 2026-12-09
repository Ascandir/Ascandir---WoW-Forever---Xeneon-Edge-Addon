-- Ascandir - Xeneon Edge: Ereignisse, Schnappschuss, Kampflog, Karten und Chatbefehle.
local ADDON, ns = ...

local Collect, Json, Pixel, Capture, Records = ns.Collect, ns.Json, ns.Pixel, ns.Capture, ns.Records
local safe = ns.safe

local VERSION = "3.0.0"
local PREFIX = "|cffd4af37Xeneon Edge:|r "
local function say(msg) print(PREFIX .. msg) end
ns.say = say

local DEFAULTS = {
  pixel = true,        -- Live-Streifen oben links
  combatLog = true,    -- Kampflog fürs Damage-Meter einschalten
  autoMaps = true,     -- neue Zonenkarten automatisch übertragen
  mapsInInstances = true,
  advancedLog = true,  -- erweitertes Kampflog (Begleiter richtig zuordnen)
  saveBank = true,
  chat = true,         -- Hinweise im Chat
  rate = 0.2,          -- Streifen-Aktualisierung in Sekunden
  block = 4,           -- Blockgröße des Streifens in Pixeln
  capturedMaps = {},
  mapNames = {},
  bank = {},
}

local loaded, pending = false, false

local function charKey()
  return (UnitName("player") or "?") .. "-" .. (GetRealmName() or "?")
end

------------------------------------------------------------------------
-- Schnappschuss (beim /reload oder Ausloggen in der Datei): Namen, Gilde, Bank, Kartennamen
------------------------------------------------------------------------
local function build()
  local data = { v = 3, addonVersion = VERSION, time = time(), locale = GetLocale() }
  data.char = Collect.Character()
  data.equipment = Collect.Equipment()
  data.bags = Collect.Bags()
  data.reputation = Collect.Reputation()
  data.skills = Collect.Skills()
  data.currencies = Collect.Currencies()
  data.quests = Collect.Quests()
  data.bank = AscandirXEW_Settings.bank[charKey()]
  local mapID = safe(C_Map.GetBestMapForUnit, "player")
  if mapID then AscandirXEW_Settings.mapNames[mapID] = Collect.MapName(mapID) end
  data.mapNames = AscandirXEW_Settings.mapNames
  AscandirXEW_JSON = Json.Encode(data)
end

local function buildSafe()
  local ok, err = pcall(build)
  if not ok and ns.debug then say("Fehler beim Sammeln: " .. tostring(err)) end
end
ns.Save = buildSafe

local function schedule(delay)
  if pending then return end
  pending = true
  C_Timer.After(delay or 3, function()
    pending = false
    if InCombatLockdown() then ns.wantBuild = true return end
    buildSafe()
  end)
end

------------------------------------------------------------------------
-- Kampflog
------------------------------------------------------------------------
local function startCombatLog()
  if not AscandirXEW_Settings.combatLog or not LoggingCombat then return end
  if AscandirXEW_Settings.advancedLog then pcall(SetCVar, "advancedCombatLogging", 1) end
  if not LoggingCombat() then pcall(LoggingCombat, true) end
end
ns.StartCombatLog = startCombatLog

------------------------------------------------------------------------
-- Karten
------------------------------------------------------------------------
local function captureMap(mapID, quiet)
  mapID = mapID or safe(C_Map.GetBestMapForUnit, "player")
  if not mapID then if not quiet then say("Hier gibt es keine Karte.") end return end
  local cell = Capture.MapCell(mapID)
  if not cell then if not quiet then say("Für diese Zone liefert das Spiel kein Kartenbild.") end return end
  AscandirXEW_Settings.capturedMaps[mapID] = true
  AscandirXEW_Settings.mapNames[mapID] = Collect.MapName(mapID)
  if not quiet then say("Übertrage Karte: " .. (Collect.MapName(mapID) or mapID)) end
  Capture.Run({ cell })
end
ns.CaptureMap = function() captureMap() end

local function maybeAutoMap()
  if not AscandirXEW_Settings.autoMaps or Capture.IsRunning() or InCombatLockdown() then return end
  if not AscandirXEW_Settings.mapsInInstances and IsInInstance and IsInInstance() then return end
  local mapID = safe(C_Map.GetBestMapForUnit, "player")
  if mapID and not AscandirXEW_Settings.capturedMaps[mapID] then captureMap(mapID, true) end
end

------------------------------------------------------------------------
-- Ereignisse
------------------------------------------------------------------------
local f = CreateFrame("Frame")
local function register(ev) pcall(f.RegisterEvent, f, ev) end

local BAG_EVENTS = { BAG_UPDATE_DELAYED = true, BAG_UPDATE = true, PLAYERBANKSLOTS_CHANGED = false }
local EQUIP_EVENTS = { PLAYER_EQUIPMENT_CHANGED = true, UPDATE_INVENTORY_DURABILITY = true, UNIT_INVENTORY_CHANGED = true }
local STAT_EVENTS = { UNIT_STATS = true, UNIT_AURA = true, UNIT_MAXHEALTH = true, UNIT_MAXPOWER = true,
  PLAYER_DAMAGE_DONE_MODS = true, UNIT_RESISTANCES = true, UNIT_ATTACK_POWER = true, UNIT_RANGED_ATTACK_POWER = true,
  COMBAT_RATING_UPDATE = true, PLAYER_LEVEL_UP = true }
local REP_EVENTS = { UPDATE_FACTION = "ScanReputation", SKILL_LINES_CHANGED = "ScanSkills", CHAT_MSG_SKILL = "ScanSkills",
  QUEST_LOG_UPDATE = "ScanQuests", QUEST_ACCEPTED = "ScanQuests", QUEST_REMOVED = "ScanQuests", QUEST_TURNED_IN = "ScanQuests",
  QUEST_WATCH_LIST_CHANGED = "ScanQuests", UNIT_QUEST_LOG_CHANGED = "ScanQuests" }

for _, ev in ipairs({ "ADDON_LOADED", "PLAYER_LOGIN", "PLAYER_ENTERING_WORLD", "PLAYER_LOGOUT",
  "PLAYER_REGEN_ENABLED", "BANKFRAME_OPENED", "PLAYERBANKSLOTS_CHANGED", "ZONE_CHANGED_NEW_AREA",
  "DISPLAY_SIZE_CHANGED", "UI_SCALE_CHANGED", "PLAYER_GUILD_UPDATE" }) do register(ev) end
for ev in pairs(BAG_EVENTS) do register(ev) end
for ev in pairs(EQUIP_EVENTS) do register(ev) end
for ev in pairs(STAT_EVENTS) do register(ev) end
for ev in pairs(REP_EVENTS) do register(ev) end
register("CURRENCY_DISPLAY_UPDATE")

-- kurze Bündelung, damit viele Ereignisse hintereinander nur einen Scan auslösen
local scanPending = {}
local function scanSoon(what)
  if scanPending[what] then return end
  scanPending[what] = true
  C_Timer.After(0.3, function()
    scanPending[what] = nil
    pcall(Records[what])
  end)
end

local function saveBank()
  if not AscandirXEW_Settings.saveBank then return end
  local ok, bank = pcall(Collect.Bank)
  if ok and bank and #bank > 0 then
    AscandirXEW_Settings.bank[charKey()] = { time = time(), bags = bank }
  end
end

f:SetScript("OnEvent", function(_, event, arg1)
  if event == "ADDON_LOADED" then
    if arg1 ~= ADDON then return end
    AscandirXEW_Settings = AscandirXEW_Settings or {}
    for k, v in pairs(DEFAULTS) do
      if AscandirXEW_Settings[k] == nil then AscandirXEW_Settings[k] = type(v) == "table" and {} or v end
    end
    loaded = true
  elseif event == "PLAYER_LOGIN" then
    Pixel.Create()
    pcall(ns.Settings.Init)
    Records.ScanAll()
    -- Werte ändern sich auch ohne Ereignis (z. B. Buffs laufen aus): alle 2 Sekunden prüfen
    C_Timer.NewTicker(2, function() pcall(Records.ScanStats) end)
  elseif event == "PLAYER_ENTERING_WORLD" then
    startCombatLog()
    Records.ScanAll()
    schedule(2)
    C_Timer.After(5, maybeAutoMap)
  elseif event == "PLAYER_LOGOUT" then
    if not InCombatLockdown() then buildSafe() end
  elseif event == "PLAYER_REGEN_ENABLED" then
    if ns.wantBuild then ns.wantBuild = false schedule(1) end
  elseif event == "BANKFRAME_OPENED" or event == "PLAYERBANKSLOTS_CHANGED" then
    C_Timer.After(0.5, function() saveBank() schedule(1) end)
  elseif event == "ZONE_CHANGED_NEW_AREA" then
    schedule(3)
    C_Timer.After(3, maybeAutoMap)
  elseif event == "DISPLAY_SIZE_CHANGED" or event == "UI_SCALE_CHANGED" then
    Pixel.Layout()
  elseif BAG_EVENTS[event] then
    scanSoon("ScanBags")
    schedule()
  elseif EQUIP_EVENTS[event] then
    if event == "UNIT_INVENTORY_CHANGED" and arg1 ~= "player" then return end
    scanSoon("ScanEquipment")
    scanSoon("ScanStats")
    schedule()
  elseif REP_EVENTS[event] then
    scanSoon(REP_EVENTS[event])
    schedule()
  elseif STAT_EVENTS[event] then
    if arg1 and type(arg1) == "string" and arg1 ~= "player" then return end
    scanSoon("ScanStats")
  elseif loaded then
    schedule()
  end
end)

------------------------------------------------------------------------
-- Chatbefehle
------------------------------------------------------------------------
local function onOff(v) return v and "|cff40ff40an|r" or "|cffff4040aus|r" end

SLASH_ASCANDIRXEW1 = "/xew"
SLASH_ASCANDIRXEW2 = "/xeneon"
SlashCmdList.ASCANDIRXEW = function(msg)
  msg = (msg or ""):lower():gsub("^%s+", ""):gsub("%s+$", "")
  if msg == "" or msg == "optionen" or msg == "config" or msg == "einstellungen" then
    ns.Settings.Open()
  elseif msg == "karte" or msg == "map" then
    captureMap()
  elseif msg == "autokarte" then
    AscandirXEW_Settings.autoMaps = not AscandirXEW_Settings.autoMaps
    say("Neue Zonen automatisch übertragen: " .. onOff(AscandirXEW_Settings.autoMaps))
  elseif msg == "pixel" then
    AscandirXEW_Settings.pixel = AscandirXEW_Settings.pixel == false
    Pixel.SetShown(AscandirXEW_Settings.pixel)
    say("Live-Streifen: " .. onOff(AscandirXEW_Settings.pixel))
  elseif msg == "log" then
    AscandirXEW_Settings.combatLog = not AscandirXEW_Settings.combatLog
    say("Kampflog fürs Damage-Meter: " .. onOff(AscandirXEW_Settings.combatLog))
    if AscandirXEW_Settings.combatLog then startCombatLog() elseif LoggingCombat then pcall(LoggingCombat, false) end
  elseif msg == "sync" then
    if InCombatLockdown() then say("Nicht im Kampf.") return end
    buildSafe()
    ReloadUI()
  elseif msg == "status" then
    say(("Live-Streifen %s, Kampflog %s, %d Live-Datensätze."):format(
      onOff(AscandirXEW_Settings.pixel ~= false), onOff(LoggingCombat and LoggingCombat()), Records.Count()))
  elseif msg == "debug" then
    ns.debug = not ns.debug
    say("Debug: " .. onOff(ns.debug))
  else
    say("Befehle:")
    print("  |cffffd100/xew|r  - Einstellungen öffnen")
    print("  |cffffd100/xew karte|r  - Karte der aktuellen Zone ans Widget übertragen")
    print("  |cffffd100/xew autokarte|r  - neue Zonen automatisch übertragen: " .. onOff(AscandirXEW_Settings.autoMaps))
    print("  |cffffd100/xew pixel|r  - Live-Streifen oben links: " .. onOff(AscandirXEW_Settings.pixel ~= false))
    print("  |cffffd100/xew log|r  - Kampflog fürs Damage-Meter: " .. onOff(AscandirXEW_Settings.combatLog))
    print("  |cffffd100/xew sync|r  - Namen und Bank sofort speichern (lädt die UI neu)")
    print("  |cffffd100/xew status|r  - Status")
  end
end
