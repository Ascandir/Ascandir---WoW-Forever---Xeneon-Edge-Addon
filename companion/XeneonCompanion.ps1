# Ascandir - WoW Forever - Xeneon Edge: Begleit-App
# Liest die Addon-Daten (SavedVariables + Live-Streifen) und stellt sie dem iCUE-Widget
# unter http://localhost:47800 bereit. Läuft mit dem in Windows eingebauten PowerShell 5.1.
param(
    [int]$Port = 47800
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$Host.UI.RawUI.WindowTitle = 'Ascandir Xeneon Edge - Begleit-App'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$DataDir = Join-Path $Root 'daten'
$ImageDir = Join-Path $DataDir 'bilder'
$ZamDir = Join-Path $DataDir 'modelviewer'
$ItemDir = Join-Path $DataDir 'items'
$ConfigPath = Join-Path $Root 'config.json'
foreach ($d in @($DataDir, $ImageDir, $ZamDir, $ItemDir)) { New-Item -ItemType Directory -Force -Path $d | Out-Null }

# Widget-Ordner (für die Browser-Vorschau unter /widget/)
$WidgetDir = $null
foreach ($cand in @((Join-Path $Root 'widget'), (Join-Path (Split-Path -Parent $Root) 'widget'))) {
    if (Test-Path (Join-Path $cand 'index.html')) { $WidgetDir = (Resolve-Path $cand).Path; break }
}

function Write-Info($msg, $color = 'Gray') {
    Write-Host ('[{0}] {1}' -f (Get-Date -Format 'HH:mm:ss'), $msg) -ForegroundColor $color
}

Add-Type -AssemblyName System.Drawing
$csPath = Join-Path $Root 'XewCore.cs'
if (-not ('XewCore' -as [type])) {
    Add-Type -TypeDefinition ([IO.File]::ReadAllText($csPath)) -ReferencedAssemblies System.Drawing
}
[XewNative]::SetProcessDPIAware() | Out-Null

#----------------------------------------------------------------------
# Einstellungen
#----------------------------------------------------------------------
$Config = [ordered]@{ wowPath = ''; appearance = @{} }
if (Test-Path $ConfigPath) {
    try {
        $loaded = Get-Content $ConfigPath -Raw -Encoding UTF8 | ConvertFrom-Json
        if ($loaded.wowPath) { $Config.wowPath = [string]$loaded.wowPath }
        if ($loaded.appearance) {
            foreach ($p in $loaded.appearance.PSObject.Properties) { $Config.appearance[$p.Name] = $p.Value }
        }
    } catch { Write-Info "config.json konnte nicht gelesen werden: $_" 'Yellow' }
}
function Save-Config {
    ($Config | ConvertTo-Json -Depth 6) | Set-Content -Path $ConfigPath -Encoding UTF8
}

#----------------------------------------------------------------------
# SavedVariables finden
#----------------------------------------------------------------------
$SvName = 'Ascandir_XeneonEdge.lua'
$script:SvPath = $null
$script:SvTime = [DateTime]::MinValue
$script:SnapshotJson = $null
$script:SnapshotUnix = 0
$script:LastSvSearch = [DateTime]::MinValue

function Get-WowBases {
    $bases = New-Object System.Collections.Generic.List[string]
    if ($Config.wowPath) { $bases.Add($Config.wowPath) }
    foreach ($key in @('HKLM:\SOFTWARE\WOW6432Node\Blizzard Entertainment\World of Warcraft',
                       'HKLM:\SOFTWARE\Blizzard Entertainment\World of Warcraft')) {
        try {
            $ip = (Get-ItemProperty -Path $key -ErrorAction Stop).InstallPath
            if ($ip) { $bases.Add($ip); $bases.Add((Split-Path -Parent $ip.TrimEnd('\'))) }
        } catch { }
    }
    foreach ($drive in (Get-PSDrive -PSProvider FileSystem -ErrorAction SilentlyContinue)) {
        foreach ($sub in @('Program Files (x86)\World of Warcraft', 'Program Files\World of Warcraft', 'World of Warcraft',
                           'Games\World of Warcraft', 'Spiele\World of Warcraft', 'Battle.net\World of Warcraft')) {
            $bases.Add((Join-Path $drive.Root $sub))
        }
    }
    return $bases
}

function Find-SavedVariables {
    $found = @()
    foreach ($base in (Get-WowBases)) {
        if (-not $base -or -not (Test-Path $base)) { continue }
        $flavors = @()
        if (Test-Path (Join-Path $base 'WTF')) { $flavors += (Get-Item $base) }
        $flavors += Get-ChildItem -Path $base -Directory -ErrorAction SilentlyContinue | Where-Object { $_.Name -like '_*_' }
        foreach ($fl in $flavors) {
            $acc = Join-Path $fl.FullName 'WTF\Account'
            if (-not (Test-Path $acc)) { continue }
            $found += Get-ChildItem -Path $acc -Directory -ErrorAction SilentlyContinue | ForEach-Object {
                $f = Join-Path $_.FullName "SavedVariables\$SvName"
                if (Test-Path $f) { Get-Item $f }
            }
        }
    }
    if ($found.Count -eq 0) { return $null }
    return ($found | Sort-Object LastWriteTime -Descending | Select-Object -First 1).FullName
}

function Update-Snapshot {
    $now = [DateTime]::UtcNow
    if (-not $script:SvPath -or -not (Test-Path $script:SvPath)) {
        if (($now - $script:LastSvSearch).TotalSeconds -lt 20) { return }
        $script:LastSvSearch = $now
        $p = Find-SavedVariables
        if ($p) {
            $script:SvPath = $p
            Write-Info "Addon-Daten gefunden: $p" 'Green'
        } else {
            return
        }
    } elseif (($now - $script:LastSvSearch).TotalSeconds -ge 60) {
        # gelegentlich prüfen, ob ein anderer Account/Ordner neuer ist
        $script:LastSvSearch = $now
        $p = Find-SavedVariables
        if ($p -and $p -ne $script:SvPath) { $script:SvPath = $p; $script:SvTime = [DateTime]::MinValue }
    }
    $t = (Get-Item $script:SvPath).LastWriteTimeUtc
    if ($t -eq $script:SvTime) { return }
    try {
        $json = [XewCore]::ExtractLuaString($script:SvPath, 'AscandirXEW_JSON')
        if ($json) {
            $script:SnapshotJson = $json
            $script:SnapshotUnix = [int64]($t - [DateTime]'1970-01-01').TotalSeconds
            Write-Info 'Neue Charakterdaten geladen.' 'Cyan'
        }
        $script:SvTime = $t
    } catch {
        Write-Info "Addon-Datei noch nicht lesbar: $($_.Exception.Message)" 'DarkYellow'
    }
}

#----------------------------------------------------------------------
# Live-Streifen und Bildübertragung
#----------------------------------------------------------------------
$script:Wow = [IntPtr]::Zero
$script:LastWowSearch = [DateTime]::MinValue
$script:Live = $null
$script:LiveTime = [DateTime]::MinValue
$script:LastCapToken = -1
$script:WowVisible = $false

function Read-Live {
    $now = [DateTime]::UtcNow
    if ($script:Wow -eq [IntPtr]::Zero -or -not [XewNative]::IsWindow($script:Wow)) {
        if (($now - $script:LastWowSearch).TotalSeconds -lt 3) { return }
        $script:LastWowSearch = $now
        $script:Wow = [XewNative]::FindWowWindow()
        if ($script:Wow -eq [IntPtr]::Zero) { $script:WowVisible = $false; return }
        Write-Info 'WoW-Fenster gefunden.' 'Green'
    }
    $x = 0; $y = 0; $w = 0; $h = 0
    if (-not [XewNative]::GetClientArea($script:Wow, [ref]$x, [ref]$y, [ref]$w, [ref]$h)) { $script:WowVisible = $false; return }
    $bmp = $null
    try {
        $bmp = [XewCore]::Grab($x, $y, [Math]::Min(200, $w), [Math]::Min(20, $h))
        $live = [XewCore]::DecodeStrip($bmp)
    } catch {
        $live = $null
    } finally {
        if ($bmp) { $bmp.Dispose() }
    }
    if (-not $live) { $script:WowVisible = $false; return }
    $script:WowVisible = $true
    $script:Live = $live
    $script:LiveTime = $now

    if ($live.Capture -and $live.CapToken -ne $script:LastCapToken -and $live.CapW -gt 0 -and $live.CapH -gt 0) {
        $script:LastCapToken = $live.CapToken
        $page = $null
        try {
            $cw = [Math]::Min($live.CapW, $w - $live.CapL)
            $ch = [Math]::Min($live.CapH, $h - $live.CapT)
            $page = [XewCore]::Grab($x + $live.CapL, $y + $live.CapT, $cw, $ch)
            $cells = [XewCore]::ExtractCells($page, $live.BlockSize, $ImageDir)
            $maps = @($cells | Where-Object { $_.Name -like 'map-*' })
            $msg = "Bilder empfangen: $($cells.Count)"
            if ($maps.Count -gt 0) { $msg += " (inkl. Karte)" }
            Write-Info $msg 'Cyan'
        } catch {
            Write-Info "Bildübertragung fehlgeschlagen: $($_.Exception.Message)" 'Yellow'
        } finally {
            if ($page) { $page.Dispose() }
        }
    }
}

function Get-LiveJson {
    $age = [int]([DateTime]::UtcNow - $script:LiveTime).TotalMilliseconds
    $l = $script:Live
    $liveObj = $null
    if ($l -and $age -lt 5000) {
        $liveObj = [ordered]@{
            seq = $l.Seq; combat = $l.InCombat; dead = $l.Dead; dirty = $l.Dirty; capture = $l.Capture
            map = $(if ($l.MapId -eq 65535) { $null } else { $l.MapId })
            x = $(if ($l.X -eq 65535) { $null } else { [Math]::Round($l.X / 65534.0, 5) })
            y = $(if ($l.Y -eq 65535) { $null } else { [Math]::Round($l.Y / 65534.0, 5) })
            facing = $(if ($l.Facing -eq 4095) { $null } else { [Math]::Round($l.Facing / 4094.0 * 2 * [Math]::PI, 4) })
            level = $l.Level
            xp = $(if ($l.Xp -eq 4095) { $null } else { $l.Xp / 1000.0 })
            hp = $(if ($l.Hp -eq 255) { $null } else { $l.Hp })
            power = $(if ($l.Power -eq 255) { $null } else { $l.Power })
            money = $l.Money
        }
    }
    $obj = [ordered]@{
        ok = $true
        wow = ($script:Wow -ne [IntPtr]::Zero)
        stripVisible = $script:WowVisible
        age = $age
        live = $liveObj
        snapshotTime = $script:SnapshotUnix
        addonData = [bool]$script:SnapshotJson
    }
    return ($obj | ConvertTo-Json -Compress -Depth 4)
}

#----------------------------------------------------------------------
# Wowhead: Item-Anzeige-IDs für das 3D-Modell, Modelldaten zwischenspeichern
#----------------------------------------------------------------------
$script:FailedUntil = @{}

function Get-ItemInfoJson([int]$id) {
    $file = Join-Path $ItemDir "$id.json"
    if (Test-Path $file) { return [IO.File]::ReadAllText($file) }
    $key = "item-$id"
    if ($script:FailedUntil[$key] -and $script:FailedUntil[$key] -gt [DateTime]::UtcNow) { return $null }
    foreach ($envPath in @('classic/', '')) {
        try {
            $resp = Invoke-WebRequest -Uri "https://www.wowhead.com/${envPath}item=$id&xml" -UseBasicParsing -TimeoutSec 6
            [xml]$xml = $resp.Content
            $item = $xml.SelectSingleNode('/wowhead/item')
            if (-not $item) { continue }
            $iconNode = $item.SelectSingleNode('icon')
            $displayId = 0
            $iconName = ''
            if ($iconNode) {
                $iconName = $iconNode.InnerText
                $d = $iconNode.GetAttribute('displayId')
                if ($d) { $displayId = [int]$d }
            }
            $slotNode = $item.SelectSingleNode('inventorySlot')
            $qualNode = $item.SelectSingleNode('quality')
            $nameNode = $item.SelectSingleNode('name')
            $obj = [ordered]@{
                id = $id
                name = $(if ($nameNode) { $nameNode.InnerText } else { '' })
                displayId = $displayId
                icon = $iconName
                inventorySlot = $(if ($slotNode -and $slotNode.GetAttribute('id')) { [int]$slotNode.GetAttribute('id') } else { 0 })
                quality = $(if ($qualNode -and $qualNode.GetAttribute('id')) { [int]$qualNode.GetAttribute('id') } else { 0 })
                env = $(if ($envPath) { 'classic' } else { 'live' })
            }
            $json = $obj | ConvertTo-Json -Compress
            [IO.File]::WriteAllText($file, $json)
            return $json
        } catch { }
    }
    $script:FailedUntil[$key] = [DateTime]::UtcNow.AddMinutes(10)
    return $null
}

$MimeTypes = @{
    '.html' = 'text/html; charset=utf-8'; '.js' = 'application/javascript; charset=utf-8'; '.mjs' = 'application/javascript; charset=utf-8'
    '.css' = 'text/css; charset=utf-8'; '.json' = 'application/json; charset=utf-8'; '.png' = 'image/png'; '.jpg' = 'image/jpeg'
    '.webp' = 'image/webp'; '.svg' = 'image/svg+xml'; '.gif' = 'image/gif'; '.bin' = 'application/octet-stream'
    '.m2' = 'application/octet-stream'; '.bone' = 'application/octet-stream'; '.skin' = 'application/octet-stream'
    '.ico' = 'image/x-icon'; '.woff2' = 'font/woff2'; '.ttf' = 'font/ttf'
}
function Get-Mime($path) {
    $ext = [IO.Path]::GetExtension($path).ToLowerInvariant()
    if ($MimeTypes.ContainsKey($ext)) { return $MimeTypes[$ext] }
    return 'application/octet-stream'
}

function Get-ZamFile([string]$rel) {
    # rel z. B. "classic/meta/armor/1/1170.json" oder "live/viewer/viewer.min.js"
    $clean = ($rel -replace '\?.*$', '') -replace '\.\.', ''
    $local = Join-Path $ZamDir ($clean -replace '/', '\')
    if (Test-Path $local -PathType Leaf) { return $local }
    $key = "zam-$clean"
    if ($script:FailedUntil[$key] -and $script:FailedUntil[$key] -gt [DateTime]::UtcNow) { return $null }
    try {
        New-Item -ItemType Directory -Force -Path (Split-Path -Parent $local) | Out-Null
        Invoke-WebRequest -Uri "https://wow.zamimg.com/modelviewer/$clean" -OutFile "$local.part" -UseBasicParsing -TimeoutSec 15
        Move-Item -Force "$local.part" $local
        return $local
    } catch {
        Remove-Item -Force "$local.part" -ErrorAction SilentlyContinue
        $script:FailedUntil[$key] = [DateTime]::UtcNow.AddMinutes(30)
        return $null
    }
}

#----------------------------------------------------------------------
# HTTP-Server
#----------------------------------------------------------------------
function Send-Bytes($ctx, [byte[]]$bytes, [string]$type, [int]$status = 200, [string]$cache = 'no-store') {
    $res = $ctx.Response
    try {
        $res.StatusCode = $status
        $res.ContentType = $type
        $res.Headers['Access-Control-Allow-Origin'] = '*'
        $res.Headers['Access-Control-Allow-Headers'] = 'Content-Type'
        $res.Headers['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS'
        $res.Headers['Cache-Control'] = $cache
        $res.ContentLength64 = $bytes.Length
        if ($bytes.Length -gt 0) { $res.OutputStream.Write($bytes, 0, $bytes.Length) }
    } catch { } finally {
        try { $res.OutputStream.Close() } catch { }
    }
}
function Send-Text($ctx, [string]$text, [string]$type = 'application/json; charset=utf-8', [int]$status = 200) {
    Send-Bytes $ctx ([Text.Encoding]::UTF8.GetBytes($text)) $type $status
}
function Send-File($ctx, [string]$path, [string]$cache = 'max-age=3600') {
    if (-not $path -or -not (Test-Path $path -PathType Leaf)) { Send-Text $ctx '{"error":"not found"}' 'application/json' 404; return }
    Send-Bytes $ctx ([IO.File]::ReadAllBytes($path)) (Get-Mime $path) 200 $cache
}

function Handle-Request($ctx) {
    $req = $ctx.Request
    $path = [Uri]::UnescapeDataString($req.Url.AbsolutePath)
    if ($req.HttpMethod -eq 'OPTIONS') { Send-Bytes $ctx ([byte[]]@()) 'text/plain' 204; return }

    if ($path -eq '/live') { Send-Text $ctx (Get-LiveJson); return }

    if ($path -eq '/snapshot') {
        [int64]$since = 0
        [int64]::TryParse([string]$req.QueryString['since'], [ref]$since) | Out-Null
        if ($script:SnapshotJson -and $since -eq $script:SnapshotUnix) {
            Send-Text $ctx ('{"same":true,"time":' + $script:SnapshotUnix + '}')
        } elseif ($script:SnapshotJson) {
            Send-Text $ctx ('{"time":' + $script:SnapshotUnix + ',"data":' + $script:SnapshotJson + '}')
        } else {
            Send-Text $ctx '{"time":0,"data":null}'
        }
        return
    }

    if ($path -eq '/images') {
        $names = @(Get-ChildItem -Path $ImageDir -Filter '*.png' -ErrorAction SilentlyContinue |
            ForEach-Object { '"' + $_.BaseName + '":' + [int64](($_.LastWriteTimeUtc - [DateTime]'1970-01-01').TotalSeconds) })
        Send-Text $ctx ('{' + ($names -join ',') + '}')
        return
    }

    if ($path -match '^/img/([A-Za-z0-9\-]+)\.png$') {
        Send-File $ctx (Join-Path $ImageDir ($Matches[1] + '.png')) 'no-cache'
        return
    }

    if ($path -match '^/item/(\d+)$') {
        $json = Get-ItemInfoJson ([int]$Matches[1])
        if ($json) { Send-Text $ctx $json } else { Send-Text $ctx '{"error":"unknown"}' 'application/json' 404 }
        return
    }

    if ($path -match '^/modelviewer/(.+)$') {
        Send-File $ctx (Get-ZamFile $Matches[1]) 'max-age=604800'
        return
    }

    if ($path -eq '/appearance') {
        if ($req.HttpMethod -eq 'POST') {
            $reader = New-Object IO.StreamReader($req.InputStream, [Text.Encoding]::UTF8)
            $body = $reader.ReadToEnd(); $reader.Close()
            try {
                $o = $body | ConvertFrom-Json
                if ($o.key) { $Config.appearance[[string]$o.key] = $o.value; Save-Config }
                Send-Text $ctx '{"ok":true}'
            } catch { Send-Text $ctx '{"ok":false}' 'application/json' 400 }
        } else {
            Send-Text $ctx ($Config.appearance | ConvertTo-Json -Compress -Depth 5)
        }
        return
    }

    if ($path -eq '/' -or $path -eq '/widget') {
        $ctx.Response.Redirect('/widget/index.html'); $ctx.Response.Close(); return
    }
    if ($path.StartsWith('/widget/') -and $WidgetDir) {
        $rel = $path.Substring(8) -replace '\.\.', '' -replace '/', '\'
        Send-File $ctx (Join-Path $WidgetDir $rel) 'no-cache'
        return
    }
    if ($path -eq '/health') { Send-Text $ctx '{"ok":true}'; return }
    Send-Text $ctx '{"error":"not found"}' 'application/json' 404
}

#----------------------------------------------------------------------
# Hauptschleife
#----------------------------------------------------------------------
$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add("http://localhost:$Port/")
try {
    $listener.Start()
} catch {
    Write-Info "Port $Port ist belegt oder gesperrt. Läuft die App schon? ($($_.Exception.Message))" 'Red'
    Read-Host 'Enter zum Beenden'
    exit 1
}

Write-Host ''
Write-Host '  Ascandir - WoW Forever - Xeneon Edge' -ForegroundColor Yellow
Write-Host "  Begleit-App läuft auf http://localhost:$Port" -ForegroundColor Yellow
if ($WidgetDir) { Write-Host "  Vorschau im Browser: http://localhost:$Port/widget/index.html" -ForegroundColor DarkYellow }
Write-Host '  Fenster offen lassen. Beenden mit Strg+C.' -ForegroundColor DarkGray
Write-Host ''

$ctxTask = $listener.GetContextAsync()
$lastPixel = [DateTime]::MinValue
$lastSv = [DateTime]::MinValue
try {
    while ($listener.IsListening) {
        if ($ctxTask.Wait(40)) {
            $ctx = $ctxTask.Result
            $ctxTask = $listener.GetContextAsync()
            try { Handle-Request $ctx } catch {
                Write-Info "Anfrage-Fehler: $($_.Exception.Message)" 'DarkYellow'
                try { $ctx.Response.Abort() } catch { }
            }
        }
        $now = [DateTime]::UtcNow
        $interval = 200
        if ($script:Live -and $script:Live.Capture) { $interval = 60 }
        if (($now - $lastPixel).TotalMilliseconds -ge $interval) {
            $lastPixel = $now
            try { Read-Live } catch { }
        }
        if (($now - $lastSv).TotalSeconds -ge 1) {
            $lastSv = $now
            try { Update-Snapshot } catch { }
        }
    }
} finally {
    $listener.Stop()
    $listener.Close()
}
