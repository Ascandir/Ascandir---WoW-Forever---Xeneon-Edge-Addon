-- Ascandir - Xeneon Edge: "Bilder"-Übertragung.
-- Zeichnet Icons, Talent-Hintergründe, Porträt und Zonenkarten aus den Spieldateien
-- kurz in die Bildschirmmitte. Über jedem Bild sitzt ein kleiner Farbcode mit ID und Größe.
-- Die Begleit-App fotografiert die Seite und schneidet die Bilder aus.
-- Eigenes Fenster ohne Eltern: OpenMap, Baganator, FlareUI usw. bleiben unberührt.
local ADDON, ns = ...

local Capture = {}
ns.Capture = Capture

local floor, ceil, max, min = math.floor, math.ceil, math.max, math.min
local safe = ns.safe

local B = 4             -- Blockgröße des Farbcodes (Bildschirmpixel), folgt der Streifengröße
local STRIP_BLOCKS = 13 -- 1 Erkennungsblock + 12 Datenblöcke (18 Nibbles = 36 Stufen à 2 Bit)
local LOAD_DELAY = 0.6  -- Zeit zum Laden der Texturen
local HOLD_TIME = 0.7   -- so lange bleibt eine Seite für die Aufnahme stehen

local ID_MAP = 0xE0000000
-- Karten werden für die Aufnahme abgedunkelt gezeichnet, damit HDR (das die Aufnahme oft stark aufhellt)
-- keine hellen Stellen auf Weiß abschneidet. Die Begleit-App hellt sie danach wieder auf.
local MAP_DIM = 0.4
local ID_PORTRAIT = 0xF1000000
local ID_TALENTBG = 0xF2000000
local ID_MODEL = 0xF3000000   -- Charakterbild, + Blickwinkel 0-7

Capture.ID_MAP, Capture.ID_PORTRAIT, Capture.ID_TALENTBG, Capture.ID_MODEL = ID_MAP, ID_PORTRAIT, ID_TALENTBG, ID_MODEL

local page, pool, used
local queue, running, tokenCounter = nil, false, 0
local loadDelay = LOAD_DELAY
local models, modelCount, dimFrame, dims = {}, 0, nil, {}

local function unit() return ns.Pixel.Unit() end

local function ensurePage()
  if page then return end
  page = CreateFrame("Frame", "AscandirXEW_CapturePage", nil)
  page:SetFrameStrata("FULLSCREEN_DIALOG")
  page:SetFrameLevel(9000)
  page:SetIgnoreParentScale(true)
  page:SetIgnoreParentAlpha(true)
  page:EnableMouse(false)
  page:SetClipsChildren(true)
  page.bg = page:CreateTexture(nil, "BACKGROUND")
  page.bg:SetAllPoints()
  page.bg:SetColorTexture(0, 0, 0, 1)
  page:Hide()
  pool, used = {}, 0
end

local function getTexture(parent)
  used = used + 1
  local t = pool[used]
  if not t then
    t = page:CreateTexture(nil, "ARTWORK")
    if t.SetSnapToPixelGrid then t:SetSnapToPixelGrid(false) t:SetTexelSnappingBias(0) end
    pool[used] = t
  end
  t:SetParent(parent or page)
  t:ClearAllPoints()
  t:SetTexCoord(0, 1, 0, 1)
  t:SetVertexColor(1, 1, 1, 1)
  t:SetDrawLayer("ARTWORK", 0)
  t:Show()
  return t
end

local function releaseModels()
  for i = 1, #models do models[i]:Hide() end
  for i = 1, #dims do dims[i]:Hide() end
  modelCount = 0
end

local function releaseAll()
  releaseModels()
  for i = 1, #pool do
    pool[i]:Hide()
    pool[i]:SetTexture(nil)
  end
  used = 0
  if page and page.clips then
    for _, c in ipairs(page.clips) do c:Hide() end
  end
end

-- Rechteck in Bildschirmpixeln (x, y von oben links), in UI-Einheiten umrechnen
local function place(t, x, y, w, h)
  local u = unit()
  t:SetPoint("TOPLEFT", page, "TOPLEFT", x * u, -y * u)
  t:SetSize(w * u, h * u)
end

local function drawCode(x, y, id, w, h)
  local nib = {}
  local function push(v, n)
    v = floor(v)
    for i = n - 1, 0, -1 do nib[#nib + 1] = floor(v / (16 ^ i)) % 16 end
  end
  push(id, 8) push(w, 4) push(h, 4)
  local sum = 0
  for i = 1, #nib do sum = sum + nib[i] end
  push(sum % 256, 2)
  local t = getTexture()
  t:SetColorTexture(1, 0, 1, 1)
  place(t, x, y, B, B)
  -- 18 Nibbles -> 36 Stufen (0-3) -> 12 Blöcke; Kalibrierung über den Graukeil des Live-Streifens
  local sym = {}
  for i = 1, #nib do sym[#sym + 1] = floor(nib[i] / 4); sym[#sym + 1] = nib[i] % 4 end
  for b = 0, 11 do
    local tt = getTexture()
    local L = ns.Pixel.LEVELS
    tt:SetColorTexture(L[sym[b * 3 + 1] or 0], L[sym[b * 3 + 2] or 0], L[sym[b * 3 + 3] or 0], 1)
    place(tt, x + (b + 1) * B, y, B, B)
  end
end

------------------------------------------------------------------------
-- Zeichner für die verschiedenen Bildarten
------------------------------------------------------------------------
local function drawIcon(cell, x, y)
  local t = getTexture()
  t:SetTexture(cell.file)
  place(t, x, y, cell.w, cell.h)
end

local function drawPortrait(cell, x, y)
  local t = getTexture()
  SetPortraitTexture(t, "player")
  place(t, x, y, cell.w, cell.h)
end

-- Klassischer Talent-Hintergrund aus vier Teilen (256+64 x 256+128)
local function drawTalentBG(cell, x, y)
  local s = cell.w / 320
  local base = cell.path
  local parts = {
    { "-TopLeft", 0, 0, 256, 256 },
    { "-TopRight", 256, 0, 64, 256 },
    { "-BottomLeft", 0, 256, 256, 128 },
    { "-BottomRight", 256, 256, 64, 128 },
  }
  for _, p in ipairs(parts) do
    local t = getTexture()
    t:SetTexture(base .. p[1])
    place(t, x + floor(p[2] * s), y + floor(p[3] * s), ceil(p[4] * s), ceil(p[5] * s))
  end
end

-- Zonenkarte aus den Kacheln der Kartenebene + erkundete Gebiete
local function drawMap(cell, x, y)
  local mapID = cell.mapID
  local layers = safe(C_Map.GetMapArtLayers, mapID)
  local layer = layers and layers[1]
  if not layer then return end
  local textures = safe(C_Map.GetMapArtLayerTextures, mapID, 1) or {}
  local s = cell.w / layer.layerWidth

  -- Clip-Rahmen, damit Randkacheln nicht über die Karte hinausragen
  page.clips = page.clips or {}
  local clip = page.clips[1]
  if not clip then
    clip = CreateFrame("Frame", nil, page)
    clip:SetClipsChildren(true)
    page.clips[1] = clip
  end
  clip:ClearAllPoints()
  local u = unit()
  clip:SetPoint("TOPLEFT", page, "TOPLEFT", x * u, -y * u)
  clip:SetSize(cell.w * u, cell.h * u)
  clip:Show()

  local cols = ceil(layer.layerWidth / layer.tileWidth)
  for i, file in ipairs(textures) do
    local col = (i - 1) % cols
    local row = floor((i - 1) / cols)
    local t = getTexture(clip)
    t:SetTexture(file)
    t:SetVertexColor(MAP_DIM, MAP_DIM, MAP_DIM, 1)
    t:SetPoint("TOPLEFT", clip, "TOPLEFT", col * layer.tileWidth * s * u, -row * layer.tileHeight * s * u)
    t:SetSize(layer.tileWidth * s * u, layer.tileHeight * s * u)
  end

  local explored = C_MapExplorationInfo and safe(C_MapExplorationInfo.GetExploredMapTextures, mapID)
  if type(explored) == "table" then
    local TILE = 256
    for _, info in ipairs(explored) do
      if not info.isShownByMouseOver and info.fileDataIDs and info.textureWidth and info.textureHeight then
        -- WoW liefert nur Breite/Höhe; die Kachelanzahl rechnet die Weltkarte selbst aus (je 256 px)
        info = {
          textureWidth = info.textureWidth, textureHeight = info.textureHeight,
          offsetX = info.offsetX or 0, offsetY = info.offsetY or 0, fileDataIDs = info.fileDataIDs,
          numTexturesWide = info.numTexturesWide or ceil(info.textureWidth / TILE),
          numTexturesTall = info.numTexturesTall or ceil(info.textureHeight / TILE),
        }
        local k = 1
        for j = 1, info.numTexturesTall do
          local th = (j < info.numTexturesTall) and TILE or (info.textureHeight - TILE * (info.numTexturesTall - 1))
          if th <= 0 then th = TILE end
          local fileH = 16
          while fileH < th do fileH = fileH * 2 end
          for i = 1, info.numTexturesWide do
            local tw = (i < info.numTexturesWide) and TILE or (info.textureWidth - TILE * (info.numTexturesWide - 1))
            if tw <= 0 then tw = TILE end
            local fileW = 16
            while fileW < tw do fileW = fileW * 2 end
            local file = info.fileDataIDs[k]
            k = k + 1
            if file then
              local t = getTexture(clip)
              t:SetTexture(file)
              t:SetVertexColor(MAP_DIM, MAP_DIM, MAP_DIM, 1)
              t:SetDrawLayer("ARTWORK", 1)
              t:SetTexCoord(0, tw / fileW, 0, th / fileH)
              t:SetPoint("TOPLEFT", clip, "TOPLEFT",
                (info.offsetX + TILE * (i - 1)) * s * u, -(info.offsetY + TILE * (j - 1)) * s * u)
              t:SetSize(tw * s * u, th * s * u)
            end
          end
        end
      end
    end
  end
end

------------------------------------------------------------------------
-- Seiten packen (Regal-Verfahren) und nacheinander anzeigen
------------------------------------------------------------------------
local function pageSize()
  local physW, physH = GetPhysicalScreenSize()
  return min(physW - 80, 1800), min(physH - 120, 1000), physW, physH
end

local function pack(cells)
  local pw, ph = pageSize()
  local pages, cur = {}, nil
  local x, y, rowH = 0, 0, 0
  local function newPage()
    cur = { cells = {} }
    pages[#pages + 1] = cur
    x, y, rowH = 8, 8, 0
  end
  newPage()
  for _, c in ipairs(cells) do
    local cw = max(c.w, STRIP_BLOCKS * B)
    local ch = c.h + B + 2
    if x + cw + 8 > pw then
      x, y, rowH = 8, y + rowH + 6, 0
    end
    if y + ch + 8 > ph then
      newPage()
    end
    cur.cells[#cur.cells + 1] = { cell = c, x = x, y = y }
    x = x + cw + 6
    if ch > rowH then rowH = ch end
  end
  return pages
end

local function showPage(p)
  ensurePage()
  releaseAll()
  local pw, ph, physW, physH = pageSize()
  local u = unit()
  -- Seite auf ganze Pixel ausrichten und mittig platzieren
  local left = floor((physW - pw) / 2)
  local top = floor((physH - ph) / 2)
  page:ClearAllPoints()
  page:SetPoint("TOPLEFT", nil, "TOPLEFT", left * u, -top * u)
  page:SetSize(pw * u, ph * u)
  page:Show()
  for _, e in ipairs(p.cells) do
    local c = e.cell
    local ok, err = pcall(function()
      c.draw(c, e.x, e.y + B)
      drawCode(e.x, e.y, c.id, c.w, c.h)   -- Code erst nach dem Bild: ohne Code ignoriert die App die Zelle
    end)
    if not ok then
      Capture.errors = (Capture.errors or 0) + 1
      if ns.debug then print("|cffd4af37Xeneon Edge:|r Bildfehler (" .. tostring(c.id) .. "): " .. tostring(err)) end
    end
  end
  return left, top, pw, ph
end

local function finish(msg)
  running = false
  queue = nil
  Capture.signal = nil
  if page then releaseAll() page:Hide() end
  if msg and AscandirXEW_Settings.chat ~= false then print("|cffd4af37Xeneon Edge:|r " .. msg) end
end

local function runNext(pages, index)
  if not running then return end
  if InCombatLockdown() then finish("Bildübertragung abgebrochen (Kampf).") return end
  local p = pages[index]
  if not p then
    local e = Capture.errors or 0
    finish(("Bilder übertragen (%d Seite%s)%s."):format(#pages, #pages == 1 and "" or "n", e > 0 and (", " .. e .. " übersprungen") or ""))
    return
  end
  Capture.signal = nil
  local ok, l, t, w, h = pcall(showPage, p)
  if not ok then
    if ns.debug then print("|cffd4af37Xeneon Edge:|r Seitenfehler: " .. tostring(l)) end
    C_Timer.After(0, function() runNext(pages, index + 1) end)
    return
  end
  C_Timer.After(loadDelay, function()
    if not running then return end
    tokenCounter = (tokenCounter % 255) + 1
    Capture.signal = { token = tokenCounter, l = l, t = t, w = w, h = h }
    C_Timer.After(HOLD_TIME, function()
      runNext(pages, index + 1)
    end)
  end)
end

function Capture.Run(cells, opts)
  B = ns.Pixel.BLOCK or 4
  if running then print("|cffd4af37Xeneon Edge:|r Übertragung läuft bereits.") return end
  if InCombatLockdown() then print("|cffd4af37Xeneon Edge:|r Nicht im Kampf.") return end
  if not cells or #cells == 0 then print("|cffd4af37Xeneon Edge:|r Nichts zu übertragen.") return end
  if AscandirXEW_Settings.pixel == false then
    print("|cffd4af37Xeneon Edge:|r Der Pixel-Streifen ist aus (/xew pixel). Ohne ihn sieht die App nichts.")
    return
  end
  loadDelay = (opts and opts.loadDelay) or LOAD_DELAY
  running = true
  Capture.errors = 0
  local pages = pack(cells)
  -- Sicherheitsnetz: nach spätestens (Seiten x 3 s + 10 s) ist Schluss, das Fenster verschwindet in jedem Fall
  local runId = {}
  Capture.runId = runId
  C_Timer.After(#pages * (loadDelay + HOLD_TIME + 1.5) + 10, function()
    if running and Capture.runId == runId then finish("Bildübertragung abgebrochen (Zeitüberschreitung).") end
  end)
  runNext(pages, 1)
end

------------------------------------------------------------------------
-- Zellen bauen
------------------------------------------------------------------------
function Capture.MapCell(mapID)
  local layers = safe(C_Map.GetMapArtLayers, mapID)
  local layer = layers and layers[1]
  if not layer then return nil end
  local pw, ph = pageSize()
  local scale = min((pw - 40) / layer.layerWidth, (ph - 40) / layer.layerHeight, 1.6)
  return {
    id = ID_MAP + mapID, mapID = mapID,
    w = floor(layer.layerWidth * scale), h = floor(layer.layerHeight * scale),
    draw = drawMap,
  }
end

function Capture.IconCells(fileIDs, size)
  size = size or 56
  local list = {}
  for _, f in ipairs(fileIDs) do
    list[#list + 1] = { id = f, file = f, w = size, h = size, draw = drawIcon }
  end
  return list
end

-- Charakterbild: WoWs eigenes 3D-Modell des Spielers (mit Gesicht, Frisur, Transmog) aus einem Blickwinkel.
-- Darüber liegt eine halbtransparente schwarze Fläche (wie bei den Karten), damit HDR nichts abschneidet.
local function drawModel(cell, x, y)
  modelCount = modelCount + 1
  local m = models[modelCount]
  if not m then
    local ok, frame = pcall(CreateFrame, "PlayerModel", nil, page)
    if not ok or not frame then return end
    m = frame
    models[modelCount] = m
  end
  local u = unit()
  m:SetParent(page)
  m:SetFrameLevel((page:GetFrameLevel() or 1) + 2)
  m:ClearAllPoints()
  m:SetPoint("TOPLEFT", page, "TOPLEFT", x * u, -y * u)
  m:SetSize(cell.w * u, cell.h * u)
  pcall(m.SetUnit, m, "player")
  pcall(m.SetFacing, m, cell.angle)
  pcall(m.SetPortraitZoom, m, 0)
  pcall(m.SetCamDistanceScale, m, 1.05)
  pcall(m.SetAnimation, m, 0)
  m:Show()
  if not dimFrame then
    dimFrame = CreateFrame("Frame", nil, page)
  end
  dimFrame:SetFrameLevel((page:GetFrameLevel() or 1) + 6)
  dimFrame:SetAllPoints(page)
  dimFrame:Show()
  local d = dims[modelCount]
  if not d then
    d = dimFrame:CreateTexture(nil, "OVERLAY")
    dims[modelCount] = d
  end
  d:ClearAllPoints()
  d:SetPoint("TOPLEFT", page, "TOPLEFT", x * u, -y * u)
  d:SetSize(cell.w * u, cell.h * u)
  d:SetColorTexture(0, 0, 0, 1 - MAP_DIM)
  d:Show()
end

function Capture.ModelCells()
  local list = {}
  for i = 0, 7 do
    list[#list + 1] = { id = ID_MODEL + i, angle = i * math.pi / 4, w = 260, h = 380, draw = drawModel }
  end
  return list
end

function Capture.PortraitCell()
  return { id = ID_PORTRAIT, w = 128, h = 128, draw = drawPortrait }
end

function Capture.TalentBGCells(classID, trees)
  local list = {}
  for i, tree in ipairs(trees or {}) do
    if type(tree.bg) == "string" and tree.bg ~= "" then
      local path = tree.bg
      if not path:find("\\") then path = "Interface\\TalentFrame\\" .. path end
      list[#list + 1] = {
        id = ID_TALENTBG + (classID or 0) * 16 + i, path = path,
        w = 320, h = 384, draw = drawTalentBG,
      }
    end
  end
  return list
end

function Capture.IsRunning() return running end
function Capture.Stop() if running then finish("Bildübertragung abgebrochen.") end end
