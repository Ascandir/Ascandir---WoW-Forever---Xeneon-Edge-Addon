-- Minimale Nachbildung der WoW-API, um das Addon außerhalb des Spiels zu testen.
unpack = unpack or table.unpack
function wipe(t) for k in pairs(t) do t[k] = nil end return t end
issecretvalue = function() return false end
PHYS_W, PHYS_H = 2560, 1440
function GetPhysicalScreenSize() return PHYS_W, PHYS_H end
function InCombatLockdown() return false end
function time() return 1765300000 end
function GetLocale() return "deDE" end

-- Zeitgesteuerte Warteschlange mit virtueller Uhr (frühester Zeitpunkt zuerst, bei Gleichstand in Reihenfolge)
local timers, NOW, SEQ = {}, 0, 0
local function addTimer(d, fn)
  SEQ = SEQ + 1
  timers[#timers + 1] = { t = NOW + (d or 0), s = SEQ, fn = fn }
end
local function popTimer()
  local bi = nil
  for i, e in ipairs(timers) do
    if not bi or e.t < timers[bi].t or (e.t == timers[bi].t and e.s < timers[bi].s) then bi = i end
  end
  if not bi then return nil end
  local e = table.remove(timers, bi)
  if e.t > NOW then NOW = e.t end
  return e.fn
end
function GetTime() return NOW end
C_Timer = { After = function(d, fn) addTimer(d, fn) end, NewTicker = function() return {} end,
  NewTimer = function(d, fn)
    local t = { cancelled = false }
    function t:Cancel() self.cancelled = true end
    addTimer(d, function() if not t.cancelled then fn() end end)
    return t
  end }
function RunTimers()
  local n = 0
  while n < 500 do
    local fn = popTimer()
    if not fn then break end
    fn(); n = n + 1
  end
end

PRINTS = {}
function print(...) local t = {} for i = 1, select("#", ...) do t[#t + 1] = tostring(select(i, ...)) end PRINTS[#PRINTS + 1] = table.concat(t, " ") end

-- Frames/Texturen, die ihre Lage merken
ALL_FRAMES = {}
local function region(kind, parent)
  local r = { kind = kind, parent = parent, points = {}, w = 0, h = 0, shown = true, children = {} }
  function r:SetPoint(p, rel, rp, x, y)
    if type(rel) == "number" then rel, rp, x, y = nil, p, rel, rp end  -- Kurzform SetPoint(punkt, x, y)
    self.point = { p, rel, rp, x or 0, y or 0 }
  end
  function r:ClearAllPoints() self.point = nil end
  function r:SetSize(w, h) self.w, self.h = w, h end
  function r:SetAllPoints() self.all = true end
  function r:Show() self.shown = true end
  function r:Hide() self.shown = false end
  function r:SetShown(s) self.shown = s and true or false end
  function r:IsShown() return self.shown end
  function r:SetParent(p) self.parent = p end
  function r:GetEffectiveScale() return 1 end
  function r:SetColorTexture(cr, cg, cb, ca) self.color = { cr, cg, cb } self.alpha = ca or 1 self.tex = nil end
  function r:SetTexture(t) self.tex = t self.color = nil self.vc = nil end
  function r:SetTexCoord() end
  function r:SetVertexColor(cr, cg, cb) self.vc = { cr, cg, cb } end
  function r:SetDrawLayer() end
  function r:SetSnapToPixelGrid() end
  function r:SetTexelSnappingBias() end
  function r:SetFrameStrata(st) self.strata = st end
  function r:SetFrameLevel() end
  function r:SetIgnoreParentScale() end
  function r:SetIgnoreParentAlpha() end
  function r:EnableMouse() end
  function r:SetClipsChildren() end
  function r:SetScript(ev, fn) self.scripts = self.scripts or {} self.scripts[ev] = fn end
  function r:RegisterEvent(ev) self.events = self.events or {} self.events[ev] = true end
  function r:CreateTexture() local t = region("tex", self) ALL_FRAMES[#ALL_FRAMES + 1] = t return t end
  function r:CreateFontString() return region("font", self) end
  -- alle übrigen Methoden (SetText, SetChecked, SetScrollChild …) tun nichts
  return setmetatable(r, { __index = function(_, k)
    if type(k) == "string" and k:match("^%u") then return function() end end
  end })
end
function CreateFrame(ftype, name, parent)
  local f = region("frame", parent)
  if name then _G[name] = f end
  ALL_FRAMES[#ALL_FRAMES + 1] = f
  if ftype == "PlayerModel" then
    -- Platzhalter-Figur, damit der Test ein "Charakterbild" sieht (Farbe hängt vom Blickwinkel ab)
    local body = f:CreateTexture()
    f.body = body
    function f:SetSize(w, h) self.w, self.h = w, h body:SetPoint("TOPLEFT", self, "TOPLEFT", w * 0.3, -h * 0.15) body:SetSize(w * 0.4, h * 0.7) end
    function f:SetFacing(a) self.facing = a body:SetColorTexture(0.5 + 0.06 * a, 0.35, 0.25, 1) end
  end
  return f
end
function CreateVector2D(x, y) return { x = x, y = y } end
Enum = Enum or {}
Enum.UIMapType = { Cosmic = 0, World = 1, Continent = 2, Zone = 3, Dungeon = 4 }

-- Absolute Lage in UI-Einheiten (oben links = 0,0; y nach unten positiv)
function AbsPos(r)
  if not r.point then return 0, 0 end
  local rel = r.point[2] or r.parent
  local bx, by = 0, 0
  if rel then bx, by = AbsPos(rel) end
  return bx + r.point[4], by - r.point[5]
end
function IsVisible(r)
  while r do
    if not r.shown then return false end
    r = r.parent
  end
  return true
end

-- Spieler
function UnitName() return "Magnus" end
function GetRealmName() return "Everlook" end
function UnitClass() return "Krieger", "WARRIOR", 1 end
function UnitRace() return "Mensch", "Human", 1 end
function UnitSex() return 2 end
function UnitLevel() return 42 end
function GetGuildInfo() return "Ascandir", "Offizier" end
function GetMoney() return 1234567 end
function UnitXP() return 30000 end
function UnitXPMax() return 100000 end
function GetXPExhaustion() return 12000 end
function GetMaxPlayerLevel() return 60 end
function UnitHealth() return 1700 end
function UnitHealthMax() return 2000 end
function UnitPower() return 30 end
function UnitPowerMax() return 100 end
function UnitPowerType() return 1, "RAGE" end
function UnitIsDeadOrGhost() return false end
function GetZoneText() return "Dämmerwald" end
function GetSubZoneText() return "Dunkelhain" end
function GetAverageItemLevel() return 38.4 end
SPELL_STAT1_NAME, SPELL_STAT2_NAME, SPELL_STAT3_NAME, SPELL_STAT4_NAME, SPELL_STAT5_NAME = "Stärke", "Beweglichkeit", "Ausdauer", "Intelligenz", "Willenskraft"
function UnitStat(_, i) return 50 + i, 60 + i * 3, i == 1 and 10 or 0, 0 end
function UnitArmor() return 2100, 2345 end
function UnitAttackPower() return 300, 20, 0 end
function UnitRangedAttackPower() return 80, 0, 0 end
function GetCritChance() return 7.25 end
function GetRangedCritChance() return 5.1 end
function GetSpellCritChance() return 1.2 end
function GetDodgeChance() return 6.5 end
function GetParryChance() return 5.0 end
function GetBlockChance() return 0 end
function GetSpellBonusDamage() return 0 end
function GetSpellBonusHealing() return 0 end
function UnitDamage() return 88.4, 120.2 end
function UnitAttackSpeed() return 3.4 end
function UnitResistance(_, i) return 0, i * 3 end
function GetPlayerFacing() return 1.2 end
function UnitCharacterPoints() return 2 end

local equip = {
  [1] = { 10001, "[Helm der Wacht]", 3, 135000 }, [3] = { 10003, "[Schulterplatten]", 2, 135001 },
  [5] = { 10005, "[Brustplatte des Löwen]", 4, 135002 }, [16] = { 10016, "[Großschwert \"Zorn\"]", 3, 135003 },
}
function GetInventoryItemLink(_, s) local e = equip[s] if e then return "|cff0070dd|Hitem:" .. e[1] .. "::::::::42:::::|h" .. e[2] .. "|h|r" end end
function GetInventoryItemID(_, s) return equip[s] and equip[s][1] end
function GetInventoryItemQuality(_, s) return equip[s] and equip[s][3] end
function GetInventoryItemTexture(_, s) return equip[s] and equip[s][4] or (s >= 20 and 133000 + s) end
function GetInventorySlotInfo(token) return 1, 136500 + #token end
function GetInventoryItemDurability(s) if equip[s] then return 40, 100 end end
C_Item = {
  GetDetailedItemLevelInfo = function() return 40 end,
  GetItemInventoryTypeByID = function(id) return id == 10016 and 17 or (id == 10005 and 20 or 1) end,
  GetItemInfo = function() return "x", "y", 3, 40, 35, "Rüstung", "Platte", 1, "INVTYPE_HEAD" end,
}

C_Container = {
  GetContainerNumSlots = function(b) if b == 0 then return 16 elseif b == 1 then return 10 elseif b == -1 then return 24 end return 0 end,
  GetContainerItemInfo = function(b, s)
    if b == 0 and s <= 5 then
      return { itemID = 20000 + s, iconFileID = 134000 + s, stackCount = s, quality = s % 5,
        hyperlink = "|cffffffff|Hitem:" .. (20000 + s) .. "|h[Gegenstand " .. s .. "]|h|r" }
    end
  end,
  GetBagName = function(b) return "Tasche " .. b end,
  ContainerIDToInventoryID = function(b) return 19 + b end,
}
NUM_BAG_SLOTS = 4

function GetNumTalentTabs() return 3 end
function GetTalentTabInfo(t) return ({ "Waffen", "Furor", "Schutz" })[t], 132000 + t, 0, ({ "WarriorArms", "WarriorFury", "WarriorProtection" })[t] end
function GetNumTalents() return 6 end
function GetTalentInfo(t, i) return "Talent " .. t .. "-" .. i, 132100 + t * 10 + i, math.ceil(i / 2), ((i - 1) % 2) + 1, (i <= 3) and 1 or 0, (i == 1) and 1 or 5 end
function GetTalentPrereqs(t, i) if i == 3 then return 1, 1 end end

C_QuestLog = {
  GetNumQuestLogEntries = function() return 3 end,
  GetInfo = function(i)
    if i == 1 then return { isHeader = true, title = "Dämmerwald" } end
    return { questID = 100 + i, title = "Die Toten von Rabenflucht " .. i, level = 40 + i, frequency = 0 }
  end,
  IsComplete = function(q) return q == 103 end,
  IsFailed = function() return false end,
  GetQuestWatchType = function(q) if q == 102 then return 0 end end,
  GetQuestObjectives = function() return { { text = "Ghule getötet: 3/8", finished = false, numFulfilled = 3, numRequired = 8, type = "monster" } } end,
  GetNextWaypoint = function(q) return 1431, 0.4 + (q - 100) * 0.05, 0.5 end,
  GetQuestsOnMap = function() return { { questID = 102, x = 0.45, y = 0.5 } } end,
}

C_Map = {
  GetBestMapForUnit = function() return 1431 end,
  GetPlayerMapPosition = function() return { GetXY = function() return 0.4321, 0.6789 end } end,
  GetMapInfo = function(id)
    if id == 1415 then return { mapID = 1415, name = "Östliche Königreiche", parentMapID = 947, mapType = 2 } end
    if id == 947 then return { mapID = 947, name = "Azeroth", parentMapID = 0, mapType = 1 } end
    if id == 1429 then return { mapID = 1429, name = "Wald von Elwynn", parentMapID = 1415, mapType = 3 } end
    return { mapID = id, name = "Dämmerwald", parentMapID = 1415, mapType = 3 }
  end,
  GetMapChildrenInfo = function(id) if id == 1415 then return { { mapID = 1431, mapType = 3 }, { mapID = 1429, mapType = 3 } } end return {} end,
  GetWorldPosFromMapPos = function(id, v)
    local b = ({ [1415] = { 4000, 4000, -4000, -8000 }, [1431] = { -1000, -1000, -2000, -2500 }, [1429] = { 0, 0, -1500, -2000 } })[id]
    if not b then return nil end
    return 1415 == id and 0 or 0, { x = b[1] + (b[3] - b[1]) * v.y, y = b[2] + (b[4] - b[2]) * v.x }
  end,
  GetMapArtLayers = function() return { { layerWidth = 1002, layerHeight = 668, tileWidth = 256, tileHeight = 256 } } end,
  GetMapArtLayerTextures = function() local t = {} for i = 1, 12 do t[i] = 700000 + i end return t end,
}
-- wie im echten Spiel: nur Breite/Höhe, keine Kachelanzahl
C_MapExplorationInfo = { GetExploredMapTextures = function(id)
  if id ~= 1431 then return {} end
  return { { textureWidth = 300, textureHeight = 200, offsetX = 100, offsetY = 150, isShownByMouseOver = false,
             fileDataIDs = { 800001, 800002, 800003, 800004 } } }
end }
function SetPortraitTexture(tex) tex:SetColorTexture(0.5, 0.4, 0.3, 1) end
function ReloadUI() RELOADED = true end
LOGGING = false
function LoggingCombat(v) if v ~= nil then LOGGING = v end return LOGGING end
function SetCVar() end
function date() return "120926_201500" end
SlashCmdList = {}
function StepTimer()
  local fn = popTimer()
  if fn then fn() return true end
  return false
end

local factions = {
  { "Horde", nil, 4, 0, 0, 0, false, false, true, false, false, false, false, 67 },
  { "Dunkelspeertrolle", "Dieser Stamm verbannter Trolle hat sich Thrall angeschlossen.", 5, 3000, 9000, 4115, false, false, false, false, true, false, true, 530 },
  { "Orgrimmar", "Hauptstadt der Horde.", 5, 3000, 9000, 6000, false, false, false, false, true, false, true, 76 },
  { "Unterstadt", "", 4, 0, 3000, 2800, false, false, false, false, true, false, true, 68 },
}
function GetNumFactions() return #factions end
function GetFactionInfo(i) return unpack(factions[i]) end
local skills = { { "Berufe", true }, { "Bergbau", false, false, 75, 0, 0, 150 }, { "Schmiedekunst", false, false, 60, 0, 5, 75 },
  { "Waffenfertigkeiten", true }, { "Äxte", false, false, 98, 0, 0, 100 } }
function GetNumSkillLines() return #skills end
function GetSkillLineInfo(i) return unpack(skills[i]) end
KEYRING_CONTAINER = -2

Settings = { RegisterCanvasLayoutCategory = function(p, n) return { GetID = function() return 1 end } end,
  RegisterAddOnCategory = function() end, OpenToCategory = function(id) SETTINGS_OPENED = id end }
IsInInstance = function() return false end
