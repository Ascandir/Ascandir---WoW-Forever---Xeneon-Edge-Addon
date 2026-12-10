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
local ID_OMTILE = 0xF4000000  -- OpenMap-Kachel, + Platz 1-250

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


------------------------------------------------------------------------
-- OpenMap: die nahtlose Karte von OpenMap kachelweise abfotografieren.
-- Nutzt nur OpenMaps offizielle Schnittstelle (OpenMapAPI): Fenster festhalten (HoldWindow),
-- Ansicht verschieben (ShowWorld), Ansicht lesen (GetView), Weltkoordinaten (WorldFromMap).
-- Über dem Kartenbereich liegt dabei kurz eine dunkle Fläche (HDR-Schutz) und darüber der Farbcode.
------------------------------------------------------------------------
local omDim, omState

function Capture.OpenMapReady()
  local OM = OpenMapAPI
  return OM and OM.major == 1 and OM.ShowWorld and OM.GetView and OM.WorldFromMap and OM.HoldWindow and true or false
end

local function scRect()
  local sc = WorldMapFrame and WorldMapFrame.ScrollContainer
  if not sc or not sc:GetLeft() then return nil end
  local es, u = sc:GetEffectiveScale(), unit()
  local _, physH = GetPhysicalScreenSize()
  local l = ceil(sc:GetLeft() * es / u)
  local r = floor(sc:GetRight() * es / u)
  local t = ceil(physH - sc:GetTop() * es / u)
  local b = floor(physH - sc:GetBottom() * es / u)
  return l, t, r - l, b - t
end

local function omRestore()
  local st = omState
  omState = nil
  if omDim then omDim:Hide() end
  if not st then return end
  for pin, a in pairs(st.pins or {}) do pcall(pin.SetAlpha, pin, a) end
  local OM = OpenMapAPI
  if OM then
    if st.view then pcall(OM.ShowWorld, st.view[1], st.view[2], st.view[3]) end
    pcall(OM.HoldWindow, ADDON, false)
  end
  if not st.wasShown and WorldMapFrame and WorldMapFrame:IsShown() and not InCombatLockdown() then
    pcall(HideUIPanel, WorldMapFrame)
  end
end

local function omFinish(msg)
  omRestore()
  finish(msg)
end
Capture.OpenMapFinish = omFinish

-- Zone -> Ausschnitt auf OpenMaps Welt; Welt-Seitenverhältnis aus dem Kartenbild einer Zone
local function omZoneRect(OM, id)
  local u0, v0 = OM.WorldFromMap(id, 0, 0)
  local u1, v1 = OM.WorldFromMap(id, 1, 1)
  if type(u0) ~= "number" or type(u1) ~= "number" or type(v0) ~= "number" or type(v1) ~= "number" then return nil end
  if u1 == u0 or v1 == v0 then return nil end
  return u0, v0, u1, v1
end

local function omShoot(tiles, index)
  local st = omState
  if not running or not st then return end
  if InCombatLockdown() then omFinish("OpenMap-Übertragung abgebrochen (Kampf).") return end
  local tile = tiles[index]
  if not tile then
    local n = #tiles
    omFinish(("OpenMap-Karte übertragen (%d Kachel%s)."):format(n, n == 1 and "" or "n"))
    return
  end
  local OM = OpenMapAPI
  OM.ShowWorld(tile.u, tile.v, st.zoom)
  local waited = 0
  local function check()
    if not running or omState ~= st then return end
    local u, v, z = OM.GetView()
    local close = u and math.abs(u - tile.u) < 0.0005 and math.abs(v - tile.v) < 0.0005 and math.abs(z - st.zoom) / st.zoom < 0.01
    if not close and waited < 3 then
      waited = waited + 0.1
      C_Timer.After(0.1, check)
      return
    end
    -- Texturen nachladen lassen, dann tatsächliche Ansicht lesen und Kachel zeigen
    C_Timer.After(0.7, function()
      if not running or omState ~= st then return end
      local cu, cv, cz = OM.GetView()
      if not cu then omFinish("OpenMap zeigt seine Karte nicht mehr.") return end
      local fit = min(st.w, st.h * st.ratio)
      local eu = st.w / (cz * fit)
      local ev = st.h / (cz * fit) * st.ratio
      ns.Records.SetOMTile(tile.slot, cu - eu / 2, cv - ev / 2, cu + eu / 2, cv + ev / 2)
      -- Farbcode direkt über dem Kartenbereich
      ensurePage()
      releaseAll()
      local u = unit()
      page:ClearAllPoints()
      page:SetPoint("TOPLEFT", nil, "TOPLEFT", st.l * u, -(st.t - B) * u)
      page:SetSize(st.w * u, B * u)
      drawCode(0, 0, ID_OMTILE + tile.slot, st.w, st.h)
      page:Show()
      tokenCounter = (tokenCounter % 255) + 1
      local _, physH = GetPhysicalScreenSize()
      -- etwas Rand um Code und Bild: die App sucht den Erkennungsblock mit freiem Pixel links und oben
      Capture.signal = { token = tokenCounter, l = st.l - 2, t = st.t - B - 1, w = st.w + 4, h = min(st.h + B + 4, physH - (st.t - B - 1)) }
      C_Timer.After(HOLD_TIME, function()
        Capture.signal = nil
        omShoot(tiles, index + 1)
      end)
    end)
  end
  C_Timer.After(0.2, check)
end

function Capture.RunOpenMap(mapID, cont, zones)
  B = ns.Pixel.BLOCK or 4
  local OM = OpenMapAPI
  if not Capture.OpenMapReady() then print("|cffd4af37Xeneon Edge:|r OpenMap ist nicht geladen (oder zu alt).") return end
  if running then print("|cffd4af37Xeneon Edge:|r Übertragung läuft bereits.") return end
  if InCombatLockdown() then print("|cffd4af37Xeneon Edge:|r Nicht im Kampf.") return end
  if AscandirXEW_Settings.pixel == false then
    print("|cffd4af37Xeneon Edge:|r Der Pixel-Streifen ist aus (/xew pixel). Ohne ihn sieht die App nichts.")
    return
  end
  running = true
  Capture.errors = 0
  local wasShown = Capture.omWasShown
  if wasShown == nil then wasShown = WorldMapFrame:IsShown() end
  Capture.omWasShown = nil
  omState = { wasShown = wasShown, pins = {} }
  local st = omState
  if not WorldMapFrame:IsShown() then ShowUIPanel(WorldMapFrame) end
  -- Fenster bleibt, wo du es hingelegt hast; festhalten, damit OpenMap es während der Aufnahme nicht verschiebt
  pcall(OM.HoldWindow, ADDON, true)

  C_Timer.After(0.3, function()
    if not running or omState ~= st then return end
    if not (OM.IsStitched and OM.IsStitched()) then
      omFinish("OpenMap zeigt gerade nicht seine nahtlose Karte – Weltkarte einmal öffnen und OpenMap einschalten.")
      return
    end
    local u0, v0, z0 = OM.GetView()
    st.view = { u0, v0, z0 }
    local l, t, w, h = scRect()
    if not l or w < 200 or h < 150 or t - B - 1 < 0 or l < 2 then omFinish("Das Kartenfenster passt nicht auf den Bildschirm.") return end
    st.l, st.t, st.w, st.h = l, t, w, h

    -- Seitenverhältnis der Welt aus einer Zone (ihr Kartenbild hat das echte Seitenverhältnis)
    local ratio
    for _, id in ipairs({ mapID, unpack(zones) }) do
      local a0, b0, a1, b1 = omZoneRect(OM, id)
      local layers = safe(C_Map.GetMapArtLayers, id)
      local layer = layers and layers[1]
      if a0 and layer and layer.layerHeight > 0 then
        ratio = (layer.layerWidth / layer.layerHeight) * math.abs(b1 - b0) / math.abs(a1 - a0)
        st.zoneW = math.abs(a1 - a0)
        break
      end
    end
    if not ratio then omFinish("OpenMap kennt diese Zone nicht.") return end
    st.ratio = ratio
    ns.Records.SetOMRatio(ratio)

    -- Bereich: der Kontinent (sonst alle seine Zonen zusammen)
    local cu0, cv0, cu1, cv1 = omZoneRect(OM, cont)
    if not cu0 then
      for _, id in ipairs(zones) do
        local a0, b0, a1, b1 = omZoneRect(OM, id)
        if a0 then
          cu0 = min(cu0 or 9, a0, a1); cu1 = max(cu1 or -9, a0, a1)
          cv0 = min(cv0 or 9, b0, b1); cv1 = max(cv1 or -9, b0, b1)
        end
      end
    end
    if not cu0 then omFinish("Kein Kontinent gefunden.") return end
    if cu0 > cu1 then cu0, cu1 = cu1, cu0 end
    if cv0 > cv1 then cv0, cv1 = cv1, cv0 end
    for _, id in ipairs(zones) do
      local a0, b0, a1, b1 = omZoneRect(OM, id)
      if a0 then ns.Records.SetOMZone(id, a0, b0, a1, b1) end
    end
    ns.Records.SetOMZone(cont, cu0, cv0, cu1, cv1)

    -- Zoom: eine Zone füllt etwa eine Kachel; höchstens 48 Kacheln
    local fit = min(w, h * ratio)
    local zoom = w / (st.zoneW * 1.1 * fit)
    local function grid(z)
      local eu, ev = w / (z * fit), h / (z * fit) * ratio
      return math.max(1, ceil((cu1 - cu0) / (eu * 0.96))), math.max(1, ceil((cv1 - cv0) / (ev * 0.96))), eu, ev
    end
    local nx, ny, eu, ev = grid(zoom)
    if nx * ny > 48 then zoom = zoom / math.sqrt(nx * ny / 48) nx, ny, eu, ev = grid(zoom) end
    st.zoom = zoom

    -- Plätze je Kontinent fest vergeben, damit eine neue Aufnahme die alte ersetzt
    local S = AscandirXEW_Settings
    S.omSlots = S.omSlots or {}
    S.omNext = S.omNext or 1
    local need = nx * ny
    local base = S.omSlots[cont]
    if not base or base.n < need then
      if S.omNext + need - 1 > 250 then S.omNext = 1 end
      base = { first = S.omNext, n = need }
      S.omSlots[cont] = base
      S.omNext = S.omNext + need
    end

    local tiles = {}
    local stepU = nx > 1 and ((cu1 - cu0) - eu) / (nx - 1) or 0
    local stepV = ny > 1 and ((cv1 - cv0) - ev) / (ny - 1) or 0
    for j = 0, ny - 1 do
      for i = 0, nx - 1 do
        local cu = nx > 1 and (cu0 + eu / 2 + i * stepU) or (cu0 + cu1) / 2
        local cv = ny > 1 and (cv0 + ev / 2 + j * stepV) or (cv0 + cv1) / 2
        tiles[#tiles + 1] = { u = cu, v = cv, slot = base.first + #tiles }
      end
    end

    -- dunkle Fläche über dem Kartenbereich (HDR), eigenen Pfeil der Karte ausblenden
    if not omDim then
      omDim = CreateFrame("Frame", nil, nil)
      omDim:SetFrameStrata("FULLSCREEN_DIALOG")
      omDim:SetIgnoreParentScale(true)
      omDim:EnableMouse(false)
      omDim.t = omDim:CreateTexture(nil, "OVERLAY")
      omDim.t:SetAllPoints()
      omDim.t:SetColorTexture(0, 0, 0, 1 - MAP_DIM)
    end
    local u = unit()
    omDim:ClearAllPoints()
    omDim:SetPoint("TOPLEFT", nil, "TOPLEFT", l * u, -t * u)
    omDim:SetSize(w * u, h * u)
    omDim:Show()
    if WorldMapFrame.EnumeratePinsByTemplate then
      for pin in WorldMapFrame:EnumeratePinsByTemplate("GroupMembersPinTemplate") do
        st.pins[pin] = pin:GetAlpha()
        pin:SetAlpha(0)
      end
    end

    local secs = math.ceil(#tiles * 1.8)
    print(("|cffd4af37Xeneon Edge:|r Übertrage OpenMap-Karte: %d Kacheln (ca. %d Sekunden) …"):format(#tiles, secs))
    local runId = {}
    Capture.runId = runId
    C_Timer.After(#tiles * 5 + 15, function()
      if running and Capture.runId == runId then omFinish("OpenMap-Übertragung abgebrochen (Zeitüberschreitung).") end
    end)
    omShoot(tiles, 1)
  end)
end

------------------------------------------------------------------------
-- Vorbereitung: Karte öffnen, Aufnahmebereich golden umrahmen, erst auf Knopfdruck starten
------------------------------------------------------------------------
local prep
local function prepCheck()
  local l, t, w, h = scRect()
  local _, physH = GetPhysicalScreenSize()
  local physW = GetPhysicalScreenSize()
  if not l then return false, "Weltkarte ist nicht offen." end
  if not (OpenMapAPI.IsStitched and OpenMapAPI.IsStitched()) then return false, "OpenMap zeigt gerade nicht seine nahtlose Karte." end
  if w < 200 or h < 150 then return false, "Kartenfenster ist zu klein – bitte größer ziehen." end
  if t - (ns.Pixel.BLOCK or 4) - 1 < 0 then return false, "Karte etwas nach unten schieben (oberer Rand fehlt)." end
  if l < 2 or l + w > physW - 2 then return false, "Karte ganz auf den Bildschirm schieben (links/rechts)." end
  if t + h > physH then return false, "Karte ganz auf den Bildschirm schieben (unten)." end
  return true, ("Bereit: %d x %d Pixel. Alles im goldenen Rahmen wird aufgenommen."):format(w, h), l, t, w, h
end

local function prepClose(closeMap)
  if not prep then return end
  prep:Hide()
  prep.box:Hide()
  if closeMap and not prep.wasShown and WorldMapFrame:IsShown() and not InCombatLockdown() then pcall(HideUIPanel, WorldMapFrame) end
end

local function prepUpdate()
  local ok, msg, l, t, w, h = prepCheck()
  prep.text:SetText(msg)
  prep.text:SetTextColor(ok and 0.4 or 1, ok and 1 or 0.35, ok and 0.4 or 0.3)
  prep.start:SetEnabled(ok and not prep.counting)
  local box = prep.box
  if l then
    local u = unit()
    box:ClearAllPoints()
    box:SetPoint("TOPLEFT", nil, "TOPLEFT", (l - 3) * u, -(t - 3) * u)
    box:SetSize((w + 6) * u, (h + 6) * u)
    for _, e in ipairs(box.edges) do e:SetColorTexture(ok and 1 or 1, ok and 0.82 or 0.25, ok and 0 or 0.2, 0.9) end
    box:Show()
  else
    box:Hide()
  end
end

local function buildPrep()
  local f = CreateFrame("Frame", "AscandirXEW_OMPrep", UIParent, "BackdropTemplate")
  f:SetFrameStrata("FULLSCREEN_DIALOG")
  f:SetSize(460, 118)
  f:SetPoint("TOP", UIParent, "TOP", 0, -12)
  if f.SetBackdrop then
    f:SetBackdrop({ bgFile = "Interface\\DialogFrame\\UI-DialogBox-Background-Dark", edgeFile = "Interface\\DialogFrame\\UI-DialogBox-Border",
      tile = true, tileSize = 32, edgeSize = 24, insets = { left = 6, right = 6, top = 6, bottom = 6 } })
  end
  f:EnableMouse(true)
  f:SetMovable(true)
  f:RegisterForDrag("LeftButton")
  f:SetScript("OnDragStart", f.StartMoving)
  f:SetScript("OnDragStop", f.StopMovingOrSizing)
  local title = f:CreateFontString(nil, "ARTWORK", "GameFontNormalLarge")
  title:SetPoint("TOP", 0, -14)
  title:SetText("Xeneon Edge – OpenMap-Karte übertragen")
  local hint = f:CreateFontString(nil, "ARTWORK", "GameFontHighlightSmall")
  hint:SetPoint("TOP", 0, -36)
  hint:SetWidth(430)
  hint:SetText("Weltkarte hinlegen und groß ziehen, dann starten. Währenddessen nicht bewegen.")
  f.text = f:CreateFontString(nil, "ARTWORK", "GameFontNormal")
  f.text:SetPoint("TOP", 0, -56)
  f.text:SetWidth(430)
  f.start = CreateFrame("Button", "AscandirXEW_OMPrepStart", f, "UIPanelButtonTemplate")
  f.start:SetSize(180, 26)
  f.start:SetPoint("BOTTOMLEFT", 40, 14)
  f.start:SetText("Aufnahme starten")
  f.cancel = CreateFrame("Button", "AscandirXEW_OMPrepCancel", f, "UIPanelButtonTemplate")
  f.cancel:SetSize(180, 26)
  f.cancel:SetPoint("BOTTOMRIGHT", -40, 14)
  f.cancel:SetText("Abbrechen")
  -- goldener Rahmen um den Aufnahmebereich (klickt nicht mit, die Karte bleibt bedienbar)
  local box = CreateFrame("Frame", nil, nil)
  box:SetFrameStrata("FULLSCREEN_DIALOG")
  box:SetIgnoreParentScale(true)
  box:EnableMouse(false)
  box.edges = {}
  local T = 3 * unit()
  for i, pts in ipairs({ { "TOPLEFT", "TOPRIGHT" }, { "BOTTOMLEFT", "BOTTOMRIGHT" }, { "TOPLEFT", "BOTTOMLEFT" }, { "TOPRIGHT", "BOTTOMRIGHT" } }) do
    local e = box:CreateTexture(nil, "OVERLAY")
    e:SetPoint(pts[1], box, pts[1], 0, 0)
    e:SetPoint(pts[2], box, pts[2], 0, 0)
    if i <= 2 then e:SetHeight(T) else e:SetWidth(T) end
    box.edges[i] = e
  end
  f.box = box
  local acc = 0
  f:SetScript("OnUpdate", function(_, dt) acc = acc + (dt or 0) if acc >= 0.2 then acc = 0 prepUpdate() end end)
  f:Hide()
  return f
end

function Capture.PrepareOpenMap(mapID, cont, zones)
  if not Capture.OpenMapReady() then print("|cffd4af37Xeneon Edge:|r OpenMap ist nicht geladen (oder zu alt).") return end
  if running then print("|cffd4af37Xeneon Edge:|r Übertragung läuft bereits.") return end
  if InCombatLockdown() then print("|cffd4af37Xeneon Edge:|r Nicht im Kampf.") return end
  prep = prep or buildPrep()
  prep.wasShown = WorldMapFrame:IsShown()
  prep.counting = false
  if not prep.wasShown then ShowUIPanel(WorldMapFrame) end
  prep.cancel:SetScript("OnClick", function() prep.counting = false prepClose(true) end)
  prep.start:SetScript("OnClick", function()
    local ok = prepCheck()
    if not ok or prep.counting then return end
    prep.counting = true
    local n = 3
    local function tick()
      if not prep.counting or not prep:IsShown() then return end
      if InCombatLockdown() then prep.counting = false prepClose(true) print("|cffd4af37Xeneon Edge:|r Abgebrochen (Kampf).") return end
      if n > 0 then
        prep.start:SetText(("Start in %d …"):format(n))
        n = n - 1
        C_Timer.After(1, tick)
        return
      end
      prep.start:SetText("Aufnahme starten")
      prep.counting = false
      Capture.omWasShown = prep.wasShown
      prepClose(false)
      Capture.RunOpenMap(mapID, cont, zones)
    end
    tick()
  end)
  prep.start:SetText("Aufnahme starten")
  prep:Show()
  prepUpdate()
end

function Capture.IsRunning() return running end
function Capture.Stop()
  if prep and prep:IsShown() then prep.counting = false prepClose(true) end
  if running then omRestore() finish("Bildübertragung abgebrochen.") end
end
