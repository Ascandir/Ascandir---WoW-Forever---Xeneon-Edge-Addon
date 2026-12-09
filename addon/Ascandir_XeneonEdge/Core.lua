-- Ascandir - Xeneon Edge: Ereignisse, Schnappschuss, Kampflog und Chatbefehle.
-- Das Widget liest zwei Dateien direkt: diese SavedVariables (Werte, Talente, Taschen)
-- und das WoW-Kampflog (Live-Damage-Meter). Es braucht kein Zusatzprogramm.
local ADDON, ns = ...

local Collect, Json = ns.Collect, ns.Json

local VERSION = "2.0.0"
local PREFIX = "|cffd4af37Xeneon Edge:|r "
local function say(msg) print(PREFIX .. msg) end

local DEFAULTS = {
  combatLog = true,   -- Kampflog fürs Damage-Meter automatisch einschalten
  bank = {},
}

ns.dirty = false
local loaded, initialBuildDone, pending = false, false, false

local function charKey()
  return (UnitName("player") or "?") .. "-" .. (GetRealmName() or "?")
end

------------------------------------------------------------------------
-- Schnappschuss (landet beim /reload oder Ausloggen in der Datei)
------------------------------------------------------------------------
local function build()
  local data = { v = 2, addonVersion = VERSION, time = time(), locale = GetLocale() }
  data.char = Collect.Character()
  data.equipment = Collect.Equipment()
  data.bags = Collect.Bags()
  data.talents = Collect.Talents()
  data.bank = AscandirXEW_Settings.bank[charKey()]
  data.combatLog = { on = (LoggingCombat and LoggingCombat()) and true or false, started = ns.logStarted }
  AscandirXEW_JSON = Json.Encode(data)
  if initialBuildDone and ns.changedSinceLoad then ns.dirty = true end
  initialBuildDone = true
end

local function buildSafe()
  local ok, err = pcall(build)
  if not ok and ns.debug then say("Fehler beim Sammeln: " .. tostring(err)) end
end

local function schedule(delay)
  if pending then return end
  pending = true
  C_Timer.After(delay or 1.5, function()
    pending = false
    if InCombatLockdown() then ns.wantBuild = true return end
    buildSafe()
  end)
end

------------------------------------------------------------------------
-- Kampflog: bei jedem Login/Reload eine frische Datei beginnen,
-- damit das Widget sie sofort bemerkt.
------------------------------------------------------------------------
local function startCombatLog()
  if not AscandirXEW_Settings.combatLog or not LoggingCombat then return end
  pcall(SetCVar, "advancedCombatLogging", 1)
  if LoggingCombat() then pcall(LoggingCombat, false) end
  local ok = pcall(LoggingCombat, true)
  if ok then ns.logStarted = date("%m%d%y_%H%M%S") end
end

------------------------------------------------------------------------
-- Ereignisse
------------------------------------------------------------------------
local f = CreateFrame("Frame")
local function register(ev) pcall(f.RegisterEvent, f, ev) end

local REBUILD_EVENTS = {
  "BAG_UPDATE_DELAYED", "PLAYER_EQUIPMENT_CHANGED", "UNIT_INVENTORY_CHANGED",
  "CHARACTER_POINTS_CHANGED", "PLAYER_TALENT_UPDATE", "SPELLS_CHANGED",
  "PLAYER_LEVEL_UP", "PLAYER_MONEY", "UNIT_STATS", "PLAYER_GUILD_UPDATE",
}
for _, ev in ipairs({ "ADDON_LOADED", "PLAYER_ENTERING_WORLD", "PLAYER_LOGOUT", "PLAYER_REGEN_ENABLED",
  "BANKFRAME_OPENED", "PLAYERBANKSLOTS_CHANGED" }) do register(ev) end
for _, ev in ipairs(REBUILD_EVENTS) do register(ev) end

local function saveBank()
  local ok, bank = pcall(Collect.Bank)
  if ok and bank and #bank > 0 then
    AscandirXEW_Settings.bank[charKey()] = { time = time(), bags = bank }
  end
end

f:SetScript("OnEvent", function(_, event, arg1, arg2)
  if event == "ADDON_LOADED" then
    if arg1 ~= ADDON then return end
    AscandirXEW_Settings = AscandirXEW_Settings or {}
    for k, v in pairs(DEFAULTS) do
      if AscandirXEW_Settings[k] == nil then AscandirXEW_Settings[k] = type(v) == "table" and {} or v end
    end
    loaded = true
  elseif event == "PLAYER_ENTERING_WORLD" then
    local isLogin, isReload = arg1, arg2
    if isLogin or isReload then startCombatLog() end
    schedule(2)
  elseif event == "PLAYER_LOGOUT" then
    if not InCombatLockdown() then buildSafe() end
  elseif event == "PLAYER_REGEN_ENABLED" then
    if ns.wantBuild then ns.wantBuild = false schedule(1) end
  elseif event == "BANKFRAME_OPENED" or event == "PLAYERBANKSLOTS_CHANGED" then
    C_Timer.After(0.5, function() saveBank() schedule(1) end)
  elseif loaded then
    if event == "UNIT_INVENTORY_CHANGED" and arg1 ~= "player" then return end
    if event == "UNIT_STATS" and arg1 ~= "player" then return end
    if initialBuildDone and event ~= "UNIT_STATS" then ns.changedSinceLoad = true end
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
  if msg == "" or msg == "sync" or msg == "reload" then
    if InCombatLockdown() then say("Nicht im Kampf.") return end
    buildSafe()
    ReloadUI()
  elseif msg == "log" then
    AscandirXEW_Settings.combatLog = not AscandirXEW_Settings.combatLog
    say("Kampflog automatisch einschalten: " .. onOff(AscandirXEW_Settings.combatLog))
    if AscandirXEW_Settings.combatLog then startCombatLog() end
  elseif msg == "status" then
    say(("Kampflog %s, Daten %s."):format(onOff(LoggingCombat and LoggingCombat()),
      ns.dirty and "|cffffa040geändert (/xew speichert)|r" or "|cff40ff40aktuell|r"))
  elseif msg == "debug" then
    ns.debug = not ns.debug
    say("Debug: " .. onOff(ns.debug))
  else
    say("Befehle:")
    print("  |cffffd100/xew|r  - Daten fürs Widget speichern (lädt die UI neu)")
    print("  |cffffd100/xew log|r  - Kampflog fürs Damage-Meter automatisch an/aus: " .. onOff(AscandirXEW_Settings.combatLog))
    print("  |cffffd100/xew status|r  - Status anzeigen")
  end
end
