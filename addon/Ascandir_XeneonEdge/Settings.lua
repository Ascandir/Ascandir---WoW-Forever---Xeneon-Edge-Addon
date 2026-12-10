-- Ascandir - Xeneon Edge: Einstellungsfenster (Optionen -> AddOns, /xew oder Addon-Knopf an der Minikarte)
local ADDON, ns = ...

local Settings_ = {}
ns.Settings = Settings_

local panel, category, statusText
local widgets = {}

local RATES = { { 0.5, "Sparsam" }, { 0.2, "Normal" }, { 0.1, "Schnell" }, { 0.05, "Sehr schnell" } }
local BLOCKS = { { 3, "Klein" }, { 4, "Normal" }, { 6, "Groß" } }

local function S() return AscandirXEW_Settings end

local function onOff(v) return v and "|cff40ff40an|r" or "|cffff4040aus|r" end

------------------------------------------------------------------------
-- Bausteine
------------------------------------------------------------------------
local function header(parent, text, y)
  local fs = parent:CreateFontString(nil, "ARTWORK", "GameFontNormalLarge")
  fs:SetPoint("TOPLEFT", 16, y)
  fs:SetText(text)
  local line = parent:CreateTexture(nil, "ARTWORK")
  line:SetColorTexture(0.8, 0.65, 0.2, 0.35)
  line:SetPoint("TOPLEFT", fs, "BOTTOMLEFT", 0, -3)
  line:SetSize(560, 1)
  return y - 30
end

local function note(parent, text, y, x)
  local fs = parent:CreateFontString(nil, "ARTWORK", "GameFontHighlightSmall")
  fs:SetPoint("TOPLEFT", x or 44, y)
  fs:SetWidth(520)
  fs:SetJustifyH("LEFT")
  fs:SetText("|cffa0a0a0" .. text .. "|r")
  return y - ((fs:GetStringHeight() or 12) + 6)
end

local function checkbox(parent, key, label, hint, y, onChange)
  local cb = CreateFrame("CheckButton", nil, parent, "UICheckButtonTemplate")
  cb:SetPoint("TOPLEFT", 16, y)
  cb:SetSize(26, 26)
  local fs = cb:CreateFontString(nil, "ARTWORK", "GameFontHighlight")
  fs:SetPoint("LEFT", cb, "RIGHT", 4, 1)
  fs:SetText(label)
  cb:SetScript("OnClick", function(self)
    S()[key] = self:GetChecked() and true or false
    if onChange then onChange(S()[key]) end
    Settings_.Refresh()
  end)
  widgets[#widgets + 1] = function() cb:SetChecked(S()[key] ~= false) end
  y = y - 28
  if hint then y = note(parent, hint, y) end
  return y - 4
end

local function choice(parent, key, label, options, hint, y, onChange)
  local fs = parent:CreateFontString(nil, "ARTWORK", "GameFontHighlight")
  fs:SetPoint("TOPLEFT", 20, y - 4)
  fs:SetText(label)
  local buttons = {}
  for i, o in ipairs(options) do
    local b = CreateFrame("Button", nil, parent, "UIPanelButtonTemplate")
    b:SetSize(92, 22)
    b:SetPoint("TOPLEFT", 180 + (i - 1) * 96, y)
    b:SetText(o[2])
    b:SetScript("OnClick", function()
      S()[key] = o[1]
      if onChange then onChange(o[1]) end
      Settings_.Refresh()
    end)
    buttons[i] = { b, o[1] }
  end
  widgets[#widgets + 1] = function()
    for _, e in ipairs(buttons) do
      local active = S()[key] == e[2]
      e[1]:SetEnabled(not active)
      if e[1].Text then e[1].Text:SetTextColor(active and 1 or 1, active and 0.82 or 1, active and 0 or 1) end
    end
  end
  y = y - 28
  if hint then y = note(parent, hint, y, 20) end
  return y - 4
end

local function button(parent, text, x, y, width, fn)
  local b = CreateFrame("Button", nil, parent, "UIPanelButtonTemplate")
  b:SetSize(width or 200, 24)
  b:SetPoint("TOPLEFT", x, y)
  b:SetText(text)
  b:SetScript("OnClick", fn)
  return b
end

------------------------------------------------------------------------
-- Fenster
------------------------------------------------------------------------
local function build()
  panel = CreateFrame("Frame", "AscandirXEW_SettingsPanel")
  panel.name = "Ascandir - Xeneon Edge"
  panel:SetSize(620, 700)
  panel:Hide()   -- das Optionsfenster von WoW zeigt es an

  local scroll = CreateFrame("ScrollFrame", nil, panel, "UIPanelScrollFrameTemplate")
  scroll:SetPoint("TOPLEFT", 0, -4)
  scroll:SetPoint("BOTTOMRIGHT", -28, 4)
  local c = CreateFrame("Frame", nil, scroll)
  c:SetSize(600, 1050)
  scroll:SetScrollChild(c)

  local title = c:CreateFontString(nil, "ARTWORK", "GameFontNormalHuge")
  title:SetPoint("TOPLEFT", 16, -14)
  title:SetText("Ascandir – Xeneon Edge")
  local sub = c:CreateFontString(nil, "ARTWORK", "GameFontHighlightSmall")
  sub:SetPoint("TOPLEFT", title, "BOTTOMLEFT", 0, -4)
  sub:SetText("Daten für die WoW-Widgets auf deiner Corsair Xeneon Edge (über die Begleit-App).")

  statusText = c:CreateFontString(nil, "ARTWORK", "GameFontHighlight")
  statusText:SetPoint("TOPLEFT", 16, -62)
  statusText:SetWidth(570)
  statusText:SetJustifyH("LEFT")

  local y = -100
  y = header(c, "Live-Verbindung", y)
  y = checkbox(c, "pixel", "Live-Streifen anzeigen",
    "Der winzige Farbstreifen oben links überträgt Taschen, Ausrüstung, Werte, Ruf, Quests und Position an die Begleit-App. Ohne ihn bleiben diese Widgets leer.",
    y, function(v) ns.Pixel.SetShown(v) end)
  y = choice(c, "rate", "Aktualisierung", RATES,
    "Sparsam: 2x pro Sekunde · Normal: 5x · Schnell: 10x · Sehr schnell: 20x. Wie oft der Streifen neue Daten zeigt (Kartenposition, Taschen …).", y)
  y = choice(c, "block", "Streifengröße", BLOCKS,
    "Bekommt das Widget kein Live-Signal, stell auf „Groß“ (z. B. bei Bildschirm-Skalierung oder Filtern).", y,
    function() ns.Pixel.Layout() end)
  y = button(c, "Streifen 5 Sekunden hervorheben", 20, y, 260, function() Settings_.Flash() end) and (y - 34)

  y = header(c, "Karte", y - 6)
  y = checkbox(c, "autoMaps", "Neue Zonen automatisch übertragen",
    "Beim ersten Betreten einer Zone wird die Karte ca. 1 Sekunde in der Bildschirmmitte gezeigt und von der App fotografiert. Nie im Kampf.", y)
  y = checkbox(c, "mapsInInstances", "Auch in Dungeons und Schlachtzügen", nil, y)
  button(c, "Karte jetzt übertragen", 20, y, 200, function() ns.CaptureMap() end)
  button(c, "Alle Karten neu übertragen", 230, y, 220, function()
    wipe(S().capturedMaps)
    ns.CaptureMap()
    ns.say("Alle Karten werden beim nächsten Besuch neu übertragen.")
  end)
  y = y - 36
  button(c, "Ganzen Kontinent übertragen (nahtlose Karte)", 20, y, 430, function() ns.CaptureContinent() end)
  y = y - 36
  button(c, "OpenMap-Karte des Kontinents übertragen", 20, y, 430, function() ns.CaptureOpenMap() end)
  y = y - 36

  y = header(c, "Charakterbild", y)
  y = checkbox(c, "autoModel", "Charakterbild automatisch aufnehmen",
    "Beim Login und nach einem Ausrüstungswechsel wird dein Charakter ca. 2 Sekunden aus 8 Blickwinkeln in der Bildschirmmitte gezeigt und fürs Widget fotografiert. Nie im Kampf.", y)
  button(c, "Charakterbild jetzt aufnehmen", 20, y, 260, function() ns.CaptureModel() end)
  y = y - 36

  y = header(c, "Damage-Meter", y)
  y = checkbox(c, "combatLog", "Kampflog automatisch einschalten",
    "Das Damage-Meter-Widget liest das Kampflog von WoW. Es wird beim Login eingeschaltet.", y,
    function(v) if v then ns.StartCombatLog() elseif LoggingCombat then pcall(LoggingCombat, false) end end)
  y = checkbox(c, "advancedLog", "Erweitertes Kampflog",
    "Damit rechnet das Damage-Meter Begleiter (Pets, Totems) richtig ihrem Besitzer zu.", y,
    function(v) pcall(SetCVar, "advancedCombatLogging", v and 1 or 0) end)

  y = header(c, "Sonstiges", y)
  y = checkbox(c, "saveBank", "Bankinhalt merken", "Beim Öffnen der Bank wird ihr Inhalt fürs Taschen-Widget gespeichert.", y)
  y = checkbox(c, "chat", "Meldungen im Chat", "Kurze Hinweise, z. B. wenn eine Karte übertragen wurde.", y)
  button(c, "Daten jetzt speichern (/reload)", 20, y, 260, function()
    if InCombatLockdown() then ns.say("Nicht im Kampf.") return end
    ns.Save(); ReloadUI()
  end)
  y = y - 40
  note(c, "Chatbefehl: |cffffd100/xew|r öffnet dieses Fenster. |cffffd100/xew hilfe|r zeigt alle Befehle.", y, 16)

  panel:SetScript("OnShow", Settings_.Refresh)

  if Settings and Settings.RegisterCanvasLayoutCategory then
    category = Settings.RegisterCanvasLayoutCategory(panel, panel.name)
    Settings.RegisterAddOnCategory(category)
  elseif InterfaceOptions_AddCategory then
    InterfaceOptions_AddCategory(panel)
  end
end

function Settings_.Refresh()
  if not panel then return end
  for _, fn in ipairs(widgets) do pcall(fn) end
  local maps = 0
  for _ in pairs(S().capturedMaps or {}) do maps = maps + 1 end
  statusText:SetText(("Live-Streifen %s  ·  Kampflog %s  ·  %d Live-Datensätze  ·  %d Karten übertragen"):format(
    onOff(S().pixel ~= false), onOff(LoggingCombat and LoggingCombat()), ns.Records.Count(), maps))
end

-- Streifen kurz mit Rahmen markieren, damit man sieht, ob ihn etwas verdeckt
function Settings_.Flash()
  local strip = _G.AscandirXEW_PixelStrip
  if not strip then return end
  if not strip.flash then
    local f = CreateFrame("Frame", nil, strip, "BackdropTemplate")
    f:SetPoint("TOPLEFT", -2, 2)
    f:SetPoint("BOTTOMRIGHT", 2, -2)
    f:SetBackdrop({ edgeFile = "Interface\\Buttons\\WHITE8X8", edgeSize = 2 })
    f:SetBackdropBorderColor(1, 0.82, 0, 1)
    local t = f:CreateFontString(nil, "OVERLAY", "GameFontNormal")
    t:SetPoint("TOPLEFT", f, "BOTTOMLEFT", 2, -4)
    t:SetText("← Live-Streifen für die Begleit-App. Nichts darf ihn verdecken.")
    strip.flash = f
  end
  strip.flash:Show()
  C_Timer.After(5, function() strip.flash:Hide() end)
end

function Settings_.Open()
  if not panel then build() end
  if Settings and Settings.OpenToCategory and category then
    Settings.OpenToCategory(category:GetID())
  elseif InterfaceOptionsFrame_OpenToCategory then
    InterfaceOptionsFrame_OpenToCategory(panel)
    InterfaceOptionsFrame_OpenToCategory(panel)
  end
end

function Settings_.Init()
  if not panel then build() end
end

-- Addon-Knopf an der Minikarte (Addon-Sammelmenü)
function AscandirXEW_OnCompartmentClick()
  Settings_.Open()
end
