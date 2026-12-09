-- Ascandir - Xeneon Edge: Ereignisse, Schnappschuss und Chatbefehle.
local ADDON, ns = ...

local Collect, Json, Pixel, Capture = ns.Collect, ns.Json, ns.Pixel, ns.Capture
local safe = ns.safe

local PREFIX = "|cffd4af37Xeneon Edge:|r "
local function say(msg) print(PREFIX .. msg) end

local DEFAULTS = {
  pixel = true,          -- Live-Streifen an
  autoMaps = false,      -- neue Zonenkarten automatisch übertragen
  imagesAfterSync = true,-- nach /xew sync automatisch Bilder übertragen
  mapNames = {},
  capturedMaps = {},
  bank = {},
}

ns.dirty = false
local loaded = false
local initialBuildDone = false
local pending = false
local lastBuild = nil

------------------------------------------------------------------------
-- Schnappschuss bauen (wird beim /reload oder Ausloggen in die Datei geschrieben)
------------------------------------------------------------------------
local function charKey()
  return (UnitName("player") or "?") .. "-" .. (GetRealmName() or "?")
end

local function build()
  local data = { v = 1, addonVersion = "1.0.0" }
  data.time = time()
  data.locale = GetLocale()
  data.char = Collect.Character()
  data.equipment = Collect.Equipment()
  data.bags = Collect.Bags()
  data.talents = Collect.Talents()
  data.quests = Collect.Quests()
  data.pos = Collect.Position()
  if data.pos.map then
    AscandirXEW_Settings.mapNames[data.pos.map] = data.pos.name
    data.questPOIs = { [tostring(data.pos.map)] = Collect.QuestPOIs(data.pos.map) }
  end
  -- Kartennamen aus Quest-Wegpunkten merken
  for _, q in ipairs(data.quests) do
    if q.wp and q.wp.map and not AscandirXEW_Settings.mapNames[q.wp.map] then
      AscandirXEW_Settings.mapNames[q.wp.map] = Collect.MapName(q.wp.map)
    end
  end
  data.mapNames = AscandirXEW_Settings.mapNames
  data.bank = AscandirXEW_Settings.bank[charKey()]
  data.settings = { pixel = AscandirXEW_Settings.pixel ~= false }
  lastBuild = data
  AscandirXEW_JSON = Json.Encode(data)
  if initialBuildDone and ns.changedSinceLoad then ns.dirty = true end
  initialBuildDone = true
end

local function buildSafe()
  local ok, err = pcall(build)
  if not ok then
    if ns.debug then say("Fehler beim Sammeln: " .. tostring(err)) end
  end
end

-- Mehrere Ereignisse kurz hintereinander nur einmal verarbeiten. Nie im Kampf.
local function schedule(delay)
  if pending then return end
  pending = true
  C_Timer.After(delay or 1.5, function()
    pending = false
    if InCombatLockdown() then
      ns.wantBuild = true
      return
    end
    buildSafe()
  end)
end

------------------------------------------------------------------------
-- Bilder
------------------------------------------------------------------------
local function sortedIcons()
  local list = {}
  for id in pairs(Collect.wantedIcons) do list[#list + 1] = id end
  table.sort(list)
  return list
end

local function captureImages(withMap)
  buildSafe()
  local cells = {}
  cells[#cells + 1] = Capture.PortraitCell()
  local classID = lastBuild and lastBuild.char and lastBuild.char.classID
  for _, c in ipairs(Capture.TalentBGCells(classID, lastBuild and lastBuild.talents and lastBuild.talents.trees)) do
    cells[#cells + 1] = c
  end
  for _, c in ipairs(Capture.IconCells(sortedIcons(), 56)) do cells[#cells + 1] = c end
  if withMap then
    local mapID = safe(C_Map.GetBestMapForUnit, "player")
    local mc = mapID and Capture.MapCell(mapID)
    if mc then
      cells[#cells + 1] = mc
      AscandirXEW_Settings.capturedMaps[mapID] = true
    end
  end
  say(("Übertrage %d Bilder ans Widget ... kurz stillhalten."):format(#cells))
  Capture.Run(cells)
end

local function captureMap(mapID, quiet)
  mapID = mapID or safe(C_Map.GetBestMapForUnit, "player")
  if not mapID then say("Hier gibt es keine Karte.") return end
  local cell = Capture.MapCell(mapID)
  if not cell then say("Für diese Zone liefert das Spiel kein Kartenbild.") return end
  AscandirXEW_Settings.capturedMaps[mapID] = true
  if not quiet then say("Übertrage Karte: " .. (Collect.MapName(mapID) or mapID)) end
  Capture.Run({ cell })
end

local function maybeAutoMap()
  if not AscandirXEW_Settings.autoMaps or Capture.IsRunning() or InCombatLockdown() then return end
  local mapID = safe(C_Map.GetBestMapForUnit, "player")
  if mapID and not AscandirXEW_Settings.capturedMaps[mapID] then
    captureMap(mapID, true)
  end
end

------------------------------------------------------------------------
-- Ereignisse
------------------------------------------------------------------------
local f = CreateFrame("Frame")

local REBUILD_EVENTS = {
  "BAG_UPDATE_DELAYED", "PLAYER_EQUIPMENT_CHANGED", "UNIT_INVENTORY_CHANGED",
  "QUEST_LOG_UPDATE", "QUEST_ACCEPTED", "QUEST_TURNED_IN", "QUEST_REMOVED",
  "CHARACTER_POINTS_CHANGED", "PLAYER_TALENT_UPDATE", "SPELLS_CHANGED",
  "PLAYER_LEVEL_UP", "PLAYER_GUILD_UPDATE",
}

local function register(ev)
  pcall(f.RegisterEvent, f, ev)
end

register("ADDON_LOADED")
register("PLAYER_LOGIN")
register("PLAYER_ENTERING_WORLD")
register("PLAYER_LOGOUT")
register("PLAYER_REGEN_ENABLED")
register("BANKFRAME_OPENED")
register("PLAYERBANKSLOTS_CHANGED")
register("DISPLAY_SIZE_CHANGED")
register("UI_SCALE_CHANGED")
for _, ev in ipairs(REBUILD_EVENTS) do register(ev) end

local function saveBank()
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
      if AscandirXEW_Settings[k] == nil then
        AscandirXEW_Settings[k] = type(v) == "table" and {} or v
      end
    end
    loaded = true
  elseif event == "PLAYER_LOGIN" then
    Pixel.Create()
  elseif event == "PLAYER_ENTERING_WORLD" then
    schedule(2)
    if AscandirXEW_Settings.pendingImages then
      AscandirXEW_Settings.pendingImages = nil
      C_Timer.After(4, function() captureImages(true) end)
    else
      C_Timer.After(6, maybeAutoMap)
    end
  elseif event == "PLAYER_LOGOUT" then
    if not InCombatLockdown() then buildSafe() end
  elseif event == "PLAYER_REGEN_ENABLED" then
    if ns.wantBuild then ns.wantBuild = false schedule(1) end
  elseif event == "BANKFRAME_OPENED" or event == "PLAYERBANKSLOTS_CHANGED" then
    C_Timer.After(0.5, function() saveBank() schedule(1) end)
  elseif event == "DISPLAY_SIZE_CHANGED" or event == "UI_SCALE_CHANGED" then
    Pixel.Layout()
  elseif event == "ZONE_CHANGED_NEW_AREA" then
    schedule(2)
    C_Timer.After(3, maybeAutoMap)
  elseif loaded then
    if event == "UNIT_INVENTORY_CHANGED" and arg1 ~= "player" then return end
    if initialBuildDone then ns.changedSinceLoad = true end
    schedule()
  end
end)

------------------------------------------------------------------------
-- Chatbefehle
------------------------------------------------------------------------
local function onOff(v) return v and "|cff40ff40an|r" or "|cffff4040aus|r" end

local function help()
  say("Befehle:")
  print("  |cffffd100/xew sync|r  - Daten fürs Widget speichern (lädt die UI neu) und Bilder übertragen")
  print("  |cffffd100/xew bilder|r  - Icons, Porträt, Talent-Hintergründe und Karte übertragen")
  print("  |cffffd100/xew karte|r  - Karte der aktuellen Zone übertragen")
  print("  |cffffd100/xew autokarte|r  - neue Zonen automatisch übertragen: " .. onOff(AscandirXEW_Settings.autoMaps))
  print("  |cffffd100/xew syncbilder|r  - nach /xew sync Bilder übertragen: " .. onOff(AscandirXEW_Settings.imagesAfterSync))
  print("  |cffffd100/xew pixel|r  - Live-Streifen oben links: " .. onOff(AscandirXEW_Settings.pixel ~= false))
  print("  |cffffd100/xew status|r  - Status anzeigen")
end

SLASH_ASCANDIRXEW1 = "/xew"
SLASH_ASCANDIRXEW2 = "/xeneon"
SlashCmdList.ASCANDIRXEW = function(msg)
  msg = (msg or ""):lower():gsub("^%s+", ""):gsub("%s+$", "")
  if msg == "sync" or msg == "reload" then
    if InCombatLockdown() then say("Nicht im Kampf.") return end
    buildSafe()
    if AscandirXEW_Settings.imagesAfterSync then AscandirXEW_Settings.pendingImages = true end
    ReloadUI()
  elseif msg == "bilder" or msg == "images" then
    captureImages(true)
  elseif msg == "karte" or msg == "map" then
    captureMap()
  elseif msg == "autokarte" or msg == "automap" then
    AscandirXEW_Settings.autoMaps = not AscandirXEW_Settings.autoMaps
    say("Neue Zonen automatisch übertragen: " .. onOff(AscandirXEW_Settings.autoMaps))
    if AscandirXEW_Settings.autoMaps then maybeAutoMap() end
  elseif msg == "syncbilder" then
    AscandirXEW_Settings.imagesAfterSync = not AscandirXEW_Settings.imagesAfterSync
    say("Bilder nach /xew sync: " .. onOff(AscandirXEW_Settings.imagesAfterSync))
  elseif msg == "pixel" then
    AscandirXEW_Settings.pixel = AscandirXEW_Settings.pixel == false
    Pixel.SetShown(AscandirXEW_Settings.pixel)
    say("Live-Streifen: " .. onOff(AscandirXEW_Settings.pixel))
  elseif msg == "status" then
    local n = 0
    for _ in pairs(Collect.wantedIcons) do n = n + 1 end
    say(("Live-Streifen %s, Daten %s, %d Icons bekannt."):format(
      onOff(AscandirXEW_Settings.pixel ~= false),
      ns.dirty and "|cffffa040geändert (/xew sync speichert)|r" or "|cff40ff40aktuell|r", n))
  elseif msg == "debug" then
    ns.debug = not ns.debug
    say("Debug: " .. onOff(ns.debug))
  else
    help()
  end
end
