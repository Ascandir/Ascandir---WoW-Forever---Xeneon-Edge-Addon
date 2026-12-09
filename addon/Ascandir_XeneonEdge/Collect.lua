-- Ascandir - Xeneon Edge: sammelt Werte, Ausrüstung, Taschen und Talente.
-- Liest nur Spiel-APIs. Verändert keine Frames anderer Addons (OpenMap, Questie, Baganator, FlareUI ...).
local ADDON, ns = ...

local Collect = {}
ns.Collect = Collect

local pcall, type, select, tonumber, tostring = pcall, type, select, tonumber, tostring
local floor = math.floor

-- Ruft eine Funktion geschützt auf. Gibt nil zurück, wenn sie fehlt oder einen Fehler wirft.
local function pack(...) return { n = select("#", ...), ... } end
local function safe(fn, ...)
  if type(fn) ~= "function" then return nil end
  local res = pack(pcall(fn, ...))
  if not res[1] then return nil end
  return unpack(res, 2, res.n)
end
ns.safe = safe

-- Midnight-Client: manche Werte sind im Kampf "geheim". Die rühren wir nicht an.
local function plain(v)
  if v == nil then return nil end
  if issecretvalue and issecretvalue(v) then return nil end
  return v
end
ns.plain = plain

local function num(v)
  v = plain(v)
  if type(v) == "number" then return v end
  return nil
end

local function round(v, d)
  if type(v) ~= "number" then return nil end
  local m = 10 ^ (d or 0)
  return floor(v * m + 0.5) / m
end

-- Icons, die wir per /xew bilder ins Widget übertragen wollen
local wantedIcons = {}
Collect.wantedIcons = wantedIcons
local function wantIcon(fileID)
  fileID = num(fileID)
  if fileID and fileID > 0 then wantedIcons[fileID] = true end
  return fileID
end

local function nameFromLink(link)
  if type(link) ~= "string" then return nil end
  return link:match("%[(.-)%]")
end

local function idFromLink(link)
  if type(link) ~= "string" then return nil end
  return tonumber(link:match("item:(%d+)"))
end

local function itemLevel(link, id)
  local lvl
  if C_Item and C_Item.GetDetailedItemLevelInfo and link then
    lvl = safe(C_Item.GetDetailedItemLevelInfo, link)
  end
  if not lvl and GetDetailedItemLevelInfo and link then
    lvl = safe(GetDetailedItemLevelInfo, link)
  end
  if not lvl then
    local info = { safe(C_Item and C_Item.GetItemInfo or GetItemInfo, link or id) }
    lvl = info[4]
  end
  return num(lvl)
end

local function invType(id)
  if not id then return nil end
  if C_Item and C_Item.GetItemInventoryTypeByID then
    return num(safe(C_Item.GetItemInventoryTypeByID, id))
  end
  return nil
end

local function itemBasics(link, id)
  local info = { safe(C_Item and C_Item.GetItemInfo or GetItemInfo, link or id) }
  return {
    subType = info[7],
    type = info[6],
    equipLoc = info[9],
    reqLevel = num(info[5]),
  }
end

------------------------------------------------------------------------
-- Charakter
------------------------------------------------------------------------
local STAT_KEYS = { "str", "agi", "sta", "int", "spi" }

function Collect.Character()
  local c = {}
  c.name = UnitName("player")
  c.realm = GetRealmName and GetRealmName() or nil
  local className, classFile, classID = UnitClass("player")
  c.class, c.classFile, c.classID = className, classFile, classID
  local raceName, raceFile, raceID = UnitRace("player")
  c.race, c.raceFile, c.raceID = raceName, raceFile, raceID
  c.sex = UnitSex("player") -- 2 = männlich, 3 = weiblich
  c.level = UnitLevel("player")
  local guild, rank = safe(GetGuildInfo, "player")
  c.guild, c.guildRank = guild, rank
  c.money = safe(GetMoney)
  c.xp = num(safe(UnitXP, "player"))
  c.xpMax = num(safe(UnitXPMax, "player"))
  c.rested = num(safe(GetXPExhaustion))
  c.maxLevel = num(safe(GetMaxPlayerLevel)) or 60
  c.hpMax = num(safe(UnitHealthMax, "player"))
  c.powerMax = num(safe(UnitPowerMax, "player"))
  local pType, pToken = safe(UnitPowerType, "player")
  c.powerType, c.powerToken = num(pType), pToken
  c.zone = safe(GetZoneText)
  c.subZone = safe(GetSubZoneText)
  c.avgItemLevel = round(num((safe(GetAverageItemLevel))), 1)

  -- Werte wie im Charakterfenster
  local stats = {}
  for i = 1, 5 do
    local base, stat, pos, neg = safe(UnitStat, "player", i)
    stats[STAT_KEYS[i]] = {
      value = num(stat), base = num(base), plus = num(pos), minus = num(neg),
      label = _G["SPELL_STAT" .. i .. "_NAME"],
    }
  end
  c.stats = stats
  local baseArmor, effArmor = safe(UnitArmor, "player")
  c.armor = num(effArmor) or num(baseArmor)

  local ap, posAP, negAP = safe(UnitAttackPower, "player")
  if ap then c.attackPower = (num(ap) or 0) + (num(posAP) or 0) + (num(negAP) or 0) end
  local rap, posRAP, negRAP = safe(UnitRangedAttackPower, "player")
  if rap then c.rangedAttackPower = (num(rap) or 0) + (num(posRAP) or 0) + (num(negRAP) or 0) end
  c.crit = round(num(safe(GetCritChance)), 2)
  c.rangedCrit = round(num(safe(GetRangedCritChance)), 2)
  c.spellCrit = round(num(safe(GetSpellCritChance, 2)), 2)
  c.dodge = round(num(safe(GetDodgeChance)), 2)
  c.parry = round(num(safe(GetParryChance)), 2)
  c.block = round(num(safe(GetBlockChance)), 2)
  c.spellPower = num(safe(GetSpellBonusDamage, 2))
  c.healing = num(safe(GetSpellBonusHealing))
  local minD, maxD = safe(UnitDamage, "player")
  if minD then c.damage = { round(num(minD), 0), round(num(maxD), 0) } end
  local mhSpeed = safe(UnitAttackSpeed, "player")
  c.attackSpeed = round(num(mhSpeed), 2)

  -- Widerstände (Arkan, Feuer, Natur, Frost, Schatten)
  local res = {}
  for i = 2, 6 do
    local _, total = safe(UnitResistance, "player", i)
    res[#res + 1] = num(total) or 0
  end
  c.resist = res
  return c
end

------------------------------------------------------------------------
-- Ausrüstung
------------------------------------------------------------------------
local SLOTS = {
  { 1, "HeadSlot" }, { 2, "NeckSlot" }, { 3, "ShoulderSlot" }, { 4, "ShirtSlot" },
  { 5, "ChestSlot" }, { 6, "WaistSlot" }, { 7, "LegsSlot" }, { 8, "FeetSlot" },
  { 9, "WristSlot" }, { 10, "HandsSlot" }, { 11, "Finger0Slot" }, { 12, "Finger1Slot" },
  { 13, "Trinket0Slot" }, { 14, "Trinket1Slot" }, { 15, "BackSlot" }, { 16, "MainHandSlot" },
  { 17, "SecondaryHandSlot" }, { 18, "RangedSlot" }, { 19, "TabardSlot" },
}

function Collect.Equipment()
  local list = {}
  for _, s in ipairs(SLOTS) do
    local slotID, token = s[1], s[2]
    local link = safe(GetInventoryItemLink, "player", slotID)
    local entry = { slot = slotID, token = token }
    local _, emptyTex = safe(GetInventorySlotInfo, token)
    entry.emptyIcon = wantIcon(emptyTex)
    if link then
      local id = num(safe(GetInventoryItemID, "player", slotID)) or idFromLink(link)
      entry.id = id
      entry.name = nameFromLink(link)
      entry.q = num(safe(GetInventoryItemQuality, "player", slotID))
      entry.icon = wantIcon(safe(GetInventoryItemTexture, "player", slotID))
      entry.ilvl = itemLevel(link, id)
      entry.invType = invType(id)
      local cur, max = safe(GetInventoryItemDurability, slotID)
      if cur and max and max > 0 then entry.dur = { num(cur), num(max) } end
      local b = itemBasics(link, id)
      entry.itemType, entry.subType = b.type, b.subType
      local enchant = link:match("item:%d+:(%d*)")
      entry.enchant = tonumber(enchant)
    end
    list[#list + 1] = entry
  end
  return list
end

------------------------------------------------------------------------
-- Taschen (und Bank, wenn sie offen war)
------------------------------------------------------------------------
local function containerSlots(bag)
  if C_Container and C_Container.GetContainerNumSlots then
    return num(safe(C_Container.GetContainerNumSlots, bag)) or 0
  end
  return num(safe(GetContainerNumSlots, bag)) or 0
end

local function containerItem(bag, slot)
  if C_Container and C_Container.GetContainerItemInfo then
    local info = safe(C_Container.GetContainerItemInfo, bag, slot)
    if type(info) == "table" then
      return {
        id = num(info.itemID), icon = wantIcon(info.iconFileID), count = num(info.stackCount),
        q = num(info.quality), link = info.hyperlink, bound = info.isBound and true or nil,
      }
    end
    return nil
  end
  local tex, count, _, quality, _, _, link, _, _, itemID = safe(GetContainerItemInfo, bag, slot)
  if not tex then return nil end
  return { id = num(itemID) or idFromLink(link), icon = wantIcon(tex), count = num(count), q = num(quality), link = link }
end

local function bagName(bag)
  if bag == 0 then return BACKPACK_TOOLTIP or "Rucksack" end
  if C_Container and C_Container.GetBagName then
    local n = safe(C_Container.GetBagName, bag)
    if n then return n end
  end
  return safe(GetBagName, bag)
end

local function bagIcon(bag)
  if bag == 0 then return wantIcon(133633) end -- Rucksack-Icon
  local invSlot = safe(C_Container and C_Container.ContainerIDToInventoryID or ContainerIDToInventoryID, bag)
  if invSlot then return wantIcon(safe(GetInventoryItemTexture, "player", invSlot)) end
  return nil
end

local function readBag(bag)
  local n = containerSlots(bag)
  if n <= 0 then return nil end
  local b = { id = bag, name = bagName(bag), icon = bagIcon(bag), size = n, items = {} }
  local free = 0
  for slot = 1, n do
    local it = containerItem(bag, slot)
    if it then
      it.name = nameFromLink(it.link)
      it.ilvl = itemLevel(it.link, it.id)
      it.link = nil
      it.slot = slot
      b.items[#b.items + 1] = it
    else
      free = free + 1
    end
  end
  b.free = free
  return b
end

function Collect.Bags()
  local bags = {}
  local last = NUM_BAG_SLOTS or 4
  if NUM_REAGENTBAG_SLOTS and NUM_REAGENTBAG_SLOTS > 0 then last = last + NUM_REAGENTBAG_SLOTS end
  for bag = 0, last do
    local b = readBag(bag)
    if b then bags[#bags + 1] = b end
  end
  local keyring = KEYRING_CONTAINER or -2
  local kr = readBag(keyring)
  if kr then kr.keyring = true bags[#bags + 1] = kr end
  return bags
end

function Collect.Bank()
  local bank = {}
  local main = (Enum and Enum.BagIndex and Enum.BagIndex.Bank) or BANK_CONTAINER or -1
  local b = readBag(main)
  if b then b.name = BANK or "Bank" bank[#bank + 1] = b end
  local first = (NUM_BAG_SLOTS or 4) + 1
  for bag = first, first + (NUM_BANKBAGSLOTS or 7) - 1 do
    local bb = readBag(bag)
    if bb then bank[#bank + 1] = bb end
  end
  return bank
end

------------------------------------------------------------------------
-- Talente (Forever: drei klassische Bäume)
------------------------------------------------------------------------
local function talentSpellID(tab, index, name)
  if C_SpecializationInfo and C_SpecializationInfo.GetTalentInfo then
    local info = safe(C_SpecializationInfo.GetTalentInfo, { specializationIndex = tab, talentIndex = index })
    if type(info) == "table" and num(info.spellID) then return info.spellID end
  end
  if name and C_Spell and C_Spell.GetSpellInfo then
    local info = safe(C_Spell.GetSpellInfo, name)
    if type(info) == "table" and num(info.spellID) then return info.spellID end
  end
  return nil
end

function Collect.Talents()
  local result = { trees = {} }
  local numTabs = num(safe(GetNumTalentTabs)) or 0
  for tab = 1, numTabs do
    local r = { safe(GetTalentTabInfo, tab) }
    local tree = { index = tab, talents = {} }
    if type(r[1]) == "string" then
      tree.name, tree.icon, tree.bg = r[1], wantIcon(r[2]), r[4]
    else
      tree.id, tree.name, tree.icon, tree.bg = r[1], r[2], wantIcon(r[4]), r[6]
    end
    local spent, maxTier = 0, 0
    local n = num(safe(GetNumTalents, tab)) or 0
    for i = 1, n do
      local name, icon, tier, column, rank, maxRank = safe(GetTalentInfo, tab, i)
      if name then
        local t = {
          i = i, name = name, icon = wantIcon(icon), tier = num(tier), col = num(column),
          rank = num(rank) or 0, max = num(maxRank) or 1,
        }
        local pTier, pCol = safe(GetTalentPrereqs, tab, i)
        if num(pTier) and num(pCol) then t.req = { pTier, pCol } end
        t.spell = talentSpellID(tab, i, name)
        spent = spent + t.rank
        if t.tier and t.tier > maxTier then maxTier = t.tier end
        tree.talents[#tree.talents + 1] = t
      end
    end
    tree.spent = spent
    tree.tiers = maxTier
    result.trees[#result.trees + 1] = tree
  end
  result.unspent = num(safe(UnitCharacterPoints, "player"))
  return result
end

function Collect.MapName(mapID)
  local info = mapID and safe(C_Map.GetMapInfo, mapID)
  if type(info) == "table" then return info.name end
  return nil
end

------------------------------------------------------------------------
-- Ruf, Fertigkeiten, Währungen (für die Reiter im Charakter-Teil)
------------------------------------------------------------------------
function Collect.Reputation()
  local list = {}
  if C_Reputation and C_Reputation.GetNumFactions and C_Reputation.GetFactionDataByIndex then
    local n = num(safe(C_Reputation.GetNumFactions)) or 0
    for i = 1, n do
      local d = safe(C_Reputation.GetFactionDataByIndex, i)
      if type(d) == "table" and d.name then
        list[#list + 1] = {
          i = i, id = num(d.factionID), name = d.name, desc = d.description, header = d.isHeader and true or nil,
          child = d.isChild and true or nil, hasRep = d.isHeaderWithRep and true or nil, standing = num(d.reaction),
          min = num(d.currentReactionThreshold), max = num(d.nextReactionThreshold), value = num(d.currentStanding),
          war = d.atWarWith and true or nil,
        }
      end
    end
    return list
  end
  local n = num(safe(GetNumFactions)) or 0
  for i = 1, n do
    local name, desc, standing, bMin, bMax, bValue, atWar, _, isHeader, _, hasRep, _, isChild, factionID = safe(GetFactionInfo, i)
    if name then
      list[#list + 1] = {
        i = i, id = num(factionID), name = name, desc = desc, header = isHeader and true or nil, child = isChild and true or nil,
        hasRep = hasRep and true or nil, standing = num(standing), min = num(bMin), max = num(bMax), value = num(bValue),
        war = atWar and true or nil,
      }
    end
  end
  return list
end

function Collect.Skills()
  local list = {}
  local n = num(safe(GetNumSkillLines)) or 0
  for i = 1, n do
    local name, isHeader, _, rank, temp, mod, maxRank = safe(GetSkillLineInfo, i)
    if name then
      list[#list + 1] = { i = i, name = name, header = isHeader and true or nil, rank = num(rank), max = num(maxRank),
        bonus = (num(temp) or 0) + (num(mod) or 0) }
    end
  end
  if n == 0 and GetProfessions then
    for _, idx in ipairs({ safe(GetProfessions) }) do
      if idx then
        local name, icon, rank, maxRank = safe(GetProfessionInfo, idx)
        if name then list[#list + 1] = { i = #list + 1, name = name, rank = num(rank), max = num(maxRank), icon = icon } end
      end
    end
  end
  return list
end

function Collect.Currencies()
  local list = {}
  if not (C_CurrencyInfo and C_CurrencyInfo.GetCurrencyListSize) then return list end
  local n = num(safe(C_CurrencyInfo.GetCurrencyListSize)) or 0
  for i = 1, n do
    local d = safe(C_CurrencyInfo.GetCurrencyListInfo, i)
    if type(d) == "table" and d.name then
      list[#list + 1] = { name = d.name, header = d.isHeader and true or nil, count = num(d.quantity), max = num(d.maxQuantity),
        icon = num(d.iconFileID) }
    end
  end
  return list
end

------------------------------------------------------------------------
-- Quests (Blizzard-Questlog, egal ob Questie die Anzeige übernimmt)
------------------------------------------------------------------------
local function objectivesFor(questID, logIndex)
  local list = {}
  if C_QuestLog and C_QuestLog.GetQuestObjectives and questID then
    local objs = safe(C_QuestLog.GetQuestObjectives, questID)
    if type(objs) == "table" then
      for _, o in ipairs(objs) do
        list[#list + 1] = {
          text = o.text, done = o.finished and true or false,
          have = num(o.numFulfilled), need = num(o.numRequired), type = o.type,
        }
      end
      return list
    end
  end
  if GetNumQuestLeaderBoards and logIndex then
    local n = num(safe(GetNumQuestLeaderBoards, logIndex)) or 0
    for j = 1, n do
      local text, oType, finished = safe(GetQuestLogLeaderBoard, j, logIndex)
      local have, need = (text or ""):match("(%d+)%s*/%s*(%d+)")
      list[#list + 1] = { text = text, type = oType, done = finished and true or false, have = tonumber(have), need = tonumber(need) }
    end
  end
  return list
end

local function questWaypoint(questID)
  if not (C_QuestLog and questID) then return nil end
  if C_QuestLog.GetNextWaypoint then
    local mapID, x, y = safe(C_QuestLog.GetNextWaypoint, questID)
    if num(mapID) and num(x) then return { map = mapID, x = round(x, 4), y = round(y, 4) } end
  end
  return nil
end

function Collect.Quests()
  local quests = {}
  local header
  if C_QuestLog and C_QuestLog.GetNumQuestLogEntries and C_QuestLog.GetInfo then
    local n = num(safe(C_QuestLog.GetNumQuestLogEntries)) or 0
    for i = 1, n do
      local info = safe(C_QuestLog.GetInfo, i)
      if type(info) == "table" then
        if info.isHeader then
          header = info.title
        elseif not info.isHidden then
          local qid = info.questID
          local q = {
            id = qid, title = info.title, level = num(info.level), header = header,
            group = num(info.suggestedGroup), daily = (info.frequency or 0) > 0 or nil,
          }
          q.complete = safe(C_QuestLog.IsComplete, qid) and true or false
          q.failed = safe(C_QuestLog.IsFailed, qid) and true or nil
          local watch = safe(C_QuestLog.GetQuestWatchType, qid)
          if watch ~= nil then q.tracked = true end
          q.objectives = objectivesFor(qid, i)
          q.wp = questWaypoint(qid)
          quests[#quests + 1] = q
        end
      end
    end
  elseif GetNumQuestLogEntries then
    local n = num((safe(GetNumQuestLogEntries))) or 0
    for i = 1, n do
      local title, level, group, isHeader, _, isComplete, frequency, questID = safe(GetQuestLogTitle, i)
      if isHeader then
        header = title
      elseif title then
        quests[#quests + 1] = {
          id = questID, title = title, level = num(level), header = header, group = num(group),
          complete = isComplete == 1 or isComplete == true, failed = isComplete == -1 or nil,
          daily = (frequency or 1) > 1 or nil,
          tracked = (IsQuestWatched and safe(IsQuestWatched, i)) and true or nil,
          objectives = objectivesFor(questID, i),
        }
      end
    end
  end
  return quests
end

-- Quest-Markierungen auf der aktuellen Karte (sofern der Client sie liefert)
function Collect.QuestPOIs(mapID)
  local pois = {}
  if not (mapID and C_QuestLog and C_QuestLog.GetQuestsOnMap) then return pois end
  local list = safe(C_QuestLog.GetQuestsOnMap, mapID)
  if type(list) ~= "table" then return pois end
  for _, q in ipairs(list) do
    if num(q.x) and num(q.y) then
      pois[#pois + 1] = { id = q.questID, x = round(q.x, 4), y = round(q.y, 4) }
    end
  end
  return pois
end
