-- Ascandir - Xeneon Edge: Live-Datensätze für Taschen, Ausrüstung und Werte.
-- Jeder Datensatz ist klein (Art, Gruppe, Platz, Wert, Zusatz). Der Pixel-Streifen schickt
-- geänderte Datensätze sofort (dreimal zur Sicherheit) und alle übrigen reihum.
local ADDON, ns = ...

local Records = {}
ns.Records = Records

local safe, plain = ns.safe, ns.plain
local floor, max, min = math.floor, math.max, math.min

Records.KIND_BAGSLOT, Records.KIND_BAGSIZE, Records.KIND_EQUIP, Records.KIND_STAT, Records.KIND_IDENT = 1, 2, 3, 4, 5
Records.KIND_REP, Records.KIND_SKILL, Records.KIND_QUEST = 6, 7, 8

local data = {}      -- key -> { k, sub, slot, value, extra }
local order = {}     -- Schlüssel in fester Reihenfolge (Rundlauf)
local priority = {}  -- Schlüssel -> verbleibende Sendungen
local rr = 1

local function num(v)
  v = plain(v)
  return type(v) == "number" and v or nil
end

local function set(k, sub, slot, value, extra)
  value = floor(max(0, min(4294967295, value or 0)))
  extra = floor(max(0, min(4095, extra or 0)))
  local key = k * 1000000 + sub * 1000 + slot
  local r = data[key]
  if not r then
    r = { k = k, sub = sub, slot = slot }
    data[key] = r
    order[#order + 1] = key
  elseif r.value == value and r.extra == extra then
    return
  end
  r.value, r.extra = value, extra
  priority[key] = 3
end

local function itemValue(id, q)
  if not id or id <= 0 then return 0 end
  return (id % 1048576) + (q or 1) * 1048576
end

------------------------------------------------------------------------
-- Taschen: 0 = Rucksack, 1-4 Taschen, 5 = Reagenzientasche, 6 = Schlüsselbund
------------------------------------------------------------------------
local function slots(bag)
  if C_Container and C_Container.GetContainerNumSlots then return num(safe(C_Container.GetContainerNumSlots, bag)) or 0 end
  return num(safe(GetContainerNumSlots, bag)) or 0
end

local function itemAt(bag, slot)
  if C_Container and C_Container.GetContainerItemInfo then
    local info = safe(C_Container.GetContainerItemInfo, bag, slot)
    if type(info) == "table" then return num(info.itemID), num(info.quality), num(info.stackCount) end
    return nil
  end
  local _, count, _, quality, _, _, link, _, _, itemID = safe(GetContainerItemInfo, bag, slot)
  if not link then return nil end
  return num(itemID) or tonumber(link:match("item:(%d+)")), num(quality), num(count)
end

local function bagItemID(bag)
  if bag <= 0 then return 0 end
  local invSlot = safe(C_Container and C_Container.ContainerIDToInventoryID or ContainerIDToInventoryID, bag)
  return invSlot and num(safe(GetInventoryItemID, "player", invSlot)) or 0
end

function Records.ScanBags()
  local last = (NUM_BAG_SLOTS or 4)
  if NUM_REAGENTBAG_SLOTS and NUM_REAGENTBAG_SLOTS > 0 then last = last + 1 end
  local list = {}
  for bag = 0, last do list[#list + 1] = { bag, bag } end
  list[#list + 1] = { KEYRING_CONTAINER or -2, 6 }
  for _, b in ipairs(list) do
    local bag, code = b[1], b[2]
    local n = slots(bag)
    set(Records.KIND_BAGSIZE, code, 0, n + 64 * bagItemID(bag), 0)
    for s = 1, n do
      local id, q, count = itemAt(bag, s)
      set(Records.KIND_BAGSLOT, code, s, itemValue(id, q), id and (count or 1) or 0)
    end
  end
end

------------------------------------------------------------------------
-- Ausrüstung (Plätze 1-19), Zusatz = Haltbarkeit in Prozent
------------------------------------------------------------------------
function Records.ScanEquipment()
  for slot = 1, 19 do
    local id = num(safe(GetInventoryItemID, "player", slot))
    local q = num(safe(GetInventoryItemQuality, "player", slot))
    local dur = 4095
    local cur, mx = safe(GetInventoryItemDurability, slot)
    cur, mx = num(cur), num(mx)
    if cur and mx and mx > 0 then dur = floor(cur / mx * 100 + 0.5) end
    set(Records.KIND_EQUIP, 0, slot, itemValue(id, q), dur)
  end
end

------------------------------------------------------------------------
-- Werte. Prozentwerte x100. Die Nummern kennt auch die Begleit-App.
------------------------------------------------------------------------
local function stat(i, v) if v then set(Records.KIND_STAT, 0, i, v, 0) end end
local function pct(v) v = num(v) return v and floor(v * 100 + 0.5) or nil end

function Records.ScanStats()
  for i = 1, 5 do
    local _, value, pos, neg = safe(UnitStat, "player", i)
    stat(i, num(value))
    stat(28 + i, num(pos) or 0)
    stat(33 + i, math.abs(num(neg) or 0))
  end
  local _, armor = safe(UnitArmor, "player")
  stat(6, num(armor))
  local ap, pAP, nAP = safe(UnitAttackPower, "player")
  if num(ap) then stat(7, num(ap) + (num(pAP) or 0) + (num(nAP) or 0)) end
  local rap, pR, nR = safe(UnitRangedAttackPower, "player")
  if num(rap) then stat(8, num(rap) + (num(pR) or 0) + (num(nR) or 0)) end
  stat(9, pct(safe(GetCritChance)))
  stat(10, pct(safe(GetSpellCritChance, 2)))
  stat(11, pct(safe(GetRangedCritChance)))
  stat(12, pct(safe(GetDodgeChance)))
  stat(13, pct(safe(GetParryChance)))
  stat(14, pct(safe(GetBlockChance)))
  stat(15, num(safe(GetSpellBonusDamage, 2)))
  stat(16, num(safe(GetSpellBonusHealing)))
  stat(17, num(safe(UnitHealthMax, "player")))
  stat(18, num(safe(UnitPowerMax, "player")))
  for i = 2, 6 do
    local _, total = safe(UnitResistance, "player", i)
    stat(17 + i, num(total) or 0)
  end
  local avg = num((safe(GetAverageItemLevel)))
  if avg then stat(24, floor(avg * 10 + 0.5)) end
  local lo, hi = safe(UnitDamage, "player")
  stat(25, num(lo) and floor(lo + 0.5))
  stat(26, num(hi) and floor(hi + 0.5))
  stat(27, pct(safe(UnitAttackSpeed, "player")))
  stat(28, num((safe(UnitPowerType, "player"))))
end

function Records.ScanIdentity()
  local _, _, raceID = UnitRace("player")
  local _, _, classID = UnitClass("player")
  set(Records.KIND_IDENT, 0, 1, (raceID or 0) + 256 * (classID or 0) + 65536 * (UnitSex("player") or 0), 0)
end

------------------------------------------------------------------------
-- Ruf (Platz = Listenposition, Wert = Fraktions-ID * 2^17 + Stand + 42000, Zusatz = Rufstufe)
-- Fertigkeiten (Platz = Listenposition, Wert = Rang + 4096 * Maximum, Zusatz = Bonus)
------------------------------------------------------------------------
function Records.ScanReputation()
  local list = ns.Collect.Reputation()
  for _, r in ipairs(list) do
    if r.i <= 255 and r.id and r.value and (not r.header or r.hasRep) then
      set(Records.KIND_REP, 0, r.i, (r.id % 32768) * 131072 + max(0, min(131071, r.value + 42000)), r.standing or 0)
    end
  end
end

function Records.ScanSkills()
  local list = ns.Collect.Skills()
  for _, r in ipairs(list) do
    if r.i <= 255 and r.rank and not r.header then
      set(Records.KIND_SKILL, 0, r.i, (r.rank % 4096) + 4096 * ((r.max or 0) % 4096), r.bonus or 0)
    end
  end
end

------------------------------------------------------------------------
-- Quests: Platz = Position im Questlog (1-35)
--   Gruppe 0: Wert = Quest-ID, Zusatz = 1 abgeschlossen + 2 verfolgt + 4 fehlgeschlagen + 16 * Anzahl Ziele
--   Gruppe 1-15: Ziel n, Wert = erreicht + 65536 * benötigt, Zusatz = 1 wenn erledigt
-- Nicht mehr vorhandene Plätze werden mit Quest-ID 0 geleert.
------------------------------------------------------------------------
local questSlots = 0
function Records.ScanQuests()
  local list = ns.Collect.Quests()
  local n = 0
  for i, q in ipairs(list) do
    if i > 35 then break end
    n = i
    local objs = q.objectives or {}
    local flags = (q.complete and 1 or 0) + (q.tracked and 2 or 0) + (q.failed and 4 or 0) + 16 * math.min(#objs, 15)
    set(Records.KIND_QUEST, 0, i, q.id or 0, flags)
    for j = 1, math.min(#objs, 15) do
      local o = objs[j]
      set(Records.KIND_QUEST, j, i, (o.have or 0) % 65536 + 65536 * ((o.need or 0) % 65536), o.done and 1 or 0)
    end
  end
  for i = n + 1, questSlots do set(Records.KIND_QUEST, 0, i, 0, 0) end
  questSlots = n
end

function Records.ScanAll()
  pcall(Records.ScanIdentity)
  pcall(Records.ScanBags)
  pcall(Records.ScanEquipment)
  pcall(Records.ScanStats)
  pcall(Records.ScanReputation)
  pcall(Records.ScanSkills)
  pcall(Records.ScanQuests)
end

------------------------------------------------------------------------
-- Auswahl für den nächsten Streifen: erst Geändertes, dann reihum
------------------------------------------------------------------------
function Records.Next(count)
  local out = {}
  local used = {}
  for key, left in pairs(priority) do
    if #out >= count then break end
    out[#out + 1] = data[key]
    used[key] = true
    if left <= 1 then priority[key] = nil else priority[key] = left - 1 end
  end
  local n = #order
  local guard = 0
  while #out < count and n > 0 and guard < n do
    guard = guard + 1
    if rr > n then rr = 1 end
    local key = order[rr]
    rr = rr + 1
    if not used[key] then
      out[#out + 1] = data[key]
      used[key] = true
    end
  end
  return out
end

function Records.Count() return #order end
