-- Ascandir - Xeneon Edge: Live-Daten als winziger Farbstreifen oben links (256 x 8 Pixel, zwei Reihen).
-- Die Begleit-App liest diesen Streifen per Bildschirmaufnahme und dekodiert ihn.
-- HDR-fest: Jeder Farbkanal nutzt nur 4 Stufen, und der Streifen trägt diese 4 Stufen als Graukeil mit.
-- Die App misst den Graukeil in jedem Bild und liest die Daten relativ dazu – egal wie HDR,
-- Helligkeit oder Farbfilter die Farben verschieben.
-- Der Streifen hängt an keinem anderen Frame (auch nicht an UIParent), damit FlareUI,
-- OpenMap & Co. ihn nicht verschieben und Alt+Z ihn nicht ausblendet.
local ADDON, ns = ...

local Pixel = {}
ns.Pixel = Pixel

local floor, max, min = math.floor, math.max, math.min
local safe, plain = ns.safe, ns.plain

Pixel.BLOCK = 4           -- Kantenlänge eines Farbblocks in echten Bildschirmpixeln
local RECORDS = 8         -- Datensätze pro Streifen (je 15 Nibbles)
local NIBBLES = 177       -- 54 Kern + 8 x 15 Datensätze + 1 Füllung + 2 Prüfsumme
local DATA_BLOCKS = 118   -- 177 Nibbles = 354 Stufen (je 2 Bit) = 118 Blöcke à 3 Kanäle
local HEADER = 6          -- Erkennung (magenta, grün) + Graukeil (Stufe 0-3)
local TOTAL_BLOCKS = HEADER + DATA_BLOCKS
local ROW = 64            -- Blöcke pro Reihe
Pixel.ROW, Pixel.HEADER = ROW, HEADER

local frame, textures
local seq = 0
local elapsed = 0

-- Umrechnung: Bildschirmpixel -> UI-Einheiten eines Frames ohne Eltern (Skalierung 1)
function Pixel.Unit()
  local _, physH = GetPhysicalScreenSize()
  if not physH or physH <= 0 then physH = 1080 end
  return 768 / physH
end

-- Stufe 0-3 je Kanal. Nur der dunkle Bereich (0-36 %): HDR hellt die Aufnahme oft stark auf
-- und schneidet helle Werte ab. Die Erkennungsblöcke (magenta, grün) bleiben voll hell.
Pixel.LEVELS = { [0] = 0, 0.12, 0.24, 0.36 }
local L = Pixel.LEVELS
local function setBlock(i, r, g, b)
  textures[i]:SetColorTexture(L[r], L[g], L[b], 1)
end
local function setFull(i, r, g, b)
  textures[i]:SetColorTexture(r, g, b, 1)
end

local function layout()
  if not frame then return end
  local unit = Pixel.Unit()
  Pixel.BLOCK = (AscandirXEW_Settings and AscandirXEW_Settings.block) or 4
  local bs = Pixel.BLOCK * unit
  frame:ClearAllPoints()
  frame:SetPoint("TOPLEFT", nil, "TOPLEFT", 0, 0)
  local rows = math.ceil(TOTAL_BLOCKS / ROW)
  frame:SetSize(bs * ROW, bs * rows)
  for i = 1, TOTAL_BLOCKS do
    local t = textures[i]
    t:ClearAllPoints()
    t:SetPoint("TOPLEFT", frame, "TOPLEFT", ((i - 1) % ROW) * bs, -floor((i - 1) / ROW) * bs)
    t:SetSize(bs, bs)
  end
end
Pixel.Layout = layout

-- Nibble-Puffer
local nibbles = {}
local function push(value, count)
  value = floor(value or 0)
  local maxv = 16 ^ count - 1
  if value < 0 then value = 0 end
  if value > maxv then value = maxv end
  for i = count - 1, 0, -1 do
    local d = floor(value / (16 ^ i)) % 16
    nibbles[#nibbles + 1] = d
  end
end

local function percent(cur, mx)
  local ok, v = pcall(function()
    cur, mx = plain(cur), plain(mx)
    if not cur or not mx or mx <= 0 then return 255 end
    return floor(cur / mx * 100 + 0.5)
  end)
  if ok and v then return v end
  return 255
end

local function gather()
  local d = {}
  d.combat = InCombatLockdown() and 1 or 0
  d.dead = (UnitIsDeadOrGhost("player") and 1) or 0
  d.dirty = ns.dirty and 1 or 0
  local cap = ns.Capture and ns.Capture.signal
  d.capture = cap and 1 or 0

  local mapID = safe(C_Map.GetBestMapForUnit, "player")
  d.map, d.x, d.y = 65535, 65535, 65535
  if cap and cap.mapOverride then mapID = cap.mapOverride end
  mapID = plain(mapID)
  if type(mapID) == "number" then
    d.map = mapID
    local pos = safe(C_Map.GetPlayerMapPosition, mapID, "player")
    if pos then
      local x, y = safe(pos.GetXY, pos)
      x, y = plain(x), plain(y)
      if type(x) == "number" and type(y) == "number" then
        d.x = floor(max(0, min(1, x)) * 65534 + 0.5)
        d.y = floor(max(0, min(1, y)) * 65534 + 0.5)
      end
    end
  end
  local facing = plain(safe(GetPlayerFacing))
  if type(facing) == "number" then
    d.facing = floor((facing % (2 * math.pi)) / (2 * math.pi) * 4094 + 0.5)
  else
    d.facing = 4095
  end
  d.level = plain(UnitLevel("player")) or 0
  local xp, xpMax = plain(safe(UnitXP, "player")), plain(safe(UnitXPMax, "player"))
  if type(xp) == "number" and type(xpMax) == "number" and xpMax > 0 then
    d.xp = floor(xp / xpMax * 1000 + 0.5)
  else
    d.xp = 4095
  end
  d.hp = percent(safe(UnitHealth, "player"), safe(UnitHealthMax, "player"))
  d.power = percent(safe(UnitPower, "player"), safe(UnitPowerMax, "player"))
  d.money = plain(safe(GetMoney)) or 0
  if cap then
    d.capToken, d.capL, d.capT, d.capW, d.capH = cap.token, cap.l, cap.t, cap.w, cap.h
  end
  return d
end

local function encode()
  wipe(nibbles)
  local d = gather()
  seq = (seq + 1) % 256
  push(4, 1)                                                -- Formatversion
  push(seq, 2)
  push(d.combat + d.dead * 2 + d.dirty * 4 + d.capture * 8, 1)
  push(d.map, 4)
  push(d.x, 4)
  push(d.y, 4)
  push(d.facing, 3)
  push(d.level, 2)
  push(d.xp, 3)
  push(d.hp, 2)
  push(d.power, 2)
  push(d.money, 8)
  push(d.capToken or 0, 2)
  push(d.capL or 0, 4)
  push(d.capT or 0, 4)
  push(d.capW or 0, 4)
  push(d.capH or 0, 4)
  local recs = ns.Records and ns.Records.Next(RECORDS) or {}
  for i = 1, RECORDS do
    local r = recs[i]
    if r then
      push(r.k, 1) push(r.sub, 1) push(r.slot, 2) push(r.value, 8) push(r.extra, 3)
    else
      push(0, 15)
    end
  end
  push(0, 1)                                                -- Füllung
  local sum = 0
  for i = 1, #nibbles do sum = sum + nibbles[i] end
  push(sum % 256, 2)                                        -- Prüfsumme

  setFull(1, 1, 0, 1)                                       -- Erkennungsmuster
  setFull(2, 0, 1, 0)
  for l = 0, 3 do setBlock(3 + l, l, l, l) end              -- Graukeil zur Kalibrierung
  -- jedes Nibble in zwei 2-Bit-Stufen zerlegen
  local sym = {}
  for i = 1, NIBBLES do
    local v = nibbles[i] or 0
    sym[#sym + 1] = floor(v / 4)
    sym[#sym + 1] = v % 4
  end
  for b = 0, DATA_BLOCKS - 1 do
    local n = b * 3
    setBlock(HEADER + 1 + b, sym[n + 1] or 0, sym[n + 2] or 0, sym[n + 3] or 0)
  end
end

local function onUpdate(_, dt)
  elapsed = elapsed + dt
  local interval = (ns.Capture and ns.Capture.signal) and 0.1 or ((AscandirXEW_Settings and AscandirXEW_Settings.rate) or 0.2)
  if elapsed < interval then return end
  elapsed = 0
  local ok, err = pcall(encode)
  if not ok and ns.debug then print("|cffff6060XEW Pixel:|r", err) end
end

function Pixel.Create()
  if frame then return end
  frame = CreateFrame("Frame", "AscandirXEW_PixelStrip", nil)
  frame:SetFrameStrata("TOOLTIP")
  frame:SetFrameLevel(9999)
  frame:SetIgnoreParentScale(true)
  frame:SetIgnoreParentAlpha(true)
  frame:EnableMouse(false)
  textures = {}
  for i = 1, TOTAL_BLOCKS do
    local t = frame:CreateTexture(nil, "OVERLAY", nil, 7)
    if t.SetSnapToPixelGrid then t:SetSnapToPixelGrid(false) t:SetTexelSnappingBias(0) end
    textures[i] = t
  end
  layout()
  frame:SetScript("OnUpdate", onUpdate)
  frame:SetShown(AscandirXEW_Settings.pixel ~= false)
end

function Pixel.SetShown(shown)
  if frame then frame:SetShown(shown) end
end
