// Ascandir Xeneon Edge – Begleit-App: Datenkern (Streifen lesen, Dateien beobachten, Kampflog nachlesen)
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using Microsoft.Win32;

namespace Ascandir.XeneonEdge
{
    static class Native
    {
        [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
        [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X, Y; }
        [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
        [DllImport("user32.dll")] public static extern bool GetClientRect(IntPtr h, out RECT r);
        [DllImport("user32.dll")] public static extern bool ClientToScreen(IntPtr h, ref POINT p);
        [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
        [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr h);
        [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr h, IntPtr hdc, uint flags);
    }

    public class LiveCore
    {
        public int Seq, Flags, Map = 65535, X = 65535, Y = 65535, Facing = 4095, Level, Xp = 4095, Hp = 255, Power = 255;
        public long Money;
        public int CapToken, CapL, CapT, CapW, CapH, BlockSize;
    }

    public class ItemSlot { public int Id, Q, Count; }

    public class BagState
    {
        public int Size, BagItem;
        public ItemSlot[] Slots = new ItemSlot[40];
        public bool Known;
    }

    /// <summary>Alles, was das Widget live braucht. Zugriff nur unter lock(this).</summary>
    public class GameState
    {
        public LiveCore Core = new LiveCore();
        public DateTime CoreTime = DateTime.MinValue;
        public int Race, Class, Sex;
        public long[] Stats = new long[64];
        public bool[] StatKnown = new bool[64];
        public ItemSlot[] Equip = new ItemSlot[20];
        public int[] Durability = new int[20];
        public BagState[] Bags = new BagState[8];
        public Dictionary<int, int[]> Rep = new Dictionary<int, int[]>();      // Fraktion -> [Stand, Rufstufe]
        public Dictionary<int, int[]> Skills = new Dictionary<int, int[]>();   // Position -> [Rang, Max, Bonus]
        public long[][] Quests = new long[36][];
        public Dictionary<int, int[]> Bounds = new Dictionary<int, int[]>();   // Karte -> [Kontinent, ax, ay, bx, by] (Weltkoordinaten)
        public bool BoundsDirty;
        public double OmRatio;                                                     // OpenMap: Breite/Höhe der Welt
        public Dictionary<int, double[]> OmTiles = new Dictionary<int, double[]>(); // Kachel -> [u0, v0, u1, v1]
        public Dictionary<int, double[]> OmZones = new Dictionary<int, double[]>(); // Karte -> [u0, v0, u1, v1]                                 // Platz -> [ID, Flags, (erreicht, benötigt, erledigt) x 15]
        public long Version;

        public GameState()
        {
            for (int i = 0; i < Bags.Length; i++) Bags[i] = new BagState();
            for (int i = 0; i < Durability.Length; i++) Durability[i] = -1;
        }
    }

    public class Core
    {
        public readonly GameState State = new GameState();
        public readonly string DataDir, MapDir, CacheDir, LogFile;
        public string ForeverDir;           // ...\World of Warcraft\_forever_
        public string SvPath;               // SavedVariables-Datei des Addons
        public string SnapshotJson;         // AscandirXEW_JSON
        public long SnapshotTime;
        public string CombatLogPath;
        public bool WowRunning, StripVisible;
        public string CaptureMode = "Bildschirm";   // oder "Fenster" (PrintWindow, wenn WoW an der Bildschirmaufnahme vorbeizeichnet)
        public string WowProcess = "";
        public DateTime LastLogLine = DateTime.MinValue;
        public readonly Config Config;

        Thread worker;
        volatile bool running;
        IntPtr wow = IntPtr.Zero;
        DateTime nextWowSearch = DateTime.MinValue, nextLocate = DateTime.MinValue, nextLogCheck = DateTime.MinValue, nextSvCheck = DateTime.MinValue;
        int lastCapToken = -1;
        bool usePrintWindow;
        DateTime lastGood = DateTime.MinValue, nextPwTry = DateTime.MinValue, nextGdiRetry = DateTime.MinValue;
        Bitmap winBmp;
        Bitmap stripBmp;
        Graphics stripG;
        FileSystemWatcher svWatcher;
        volatile bool svDirty = true;

        // Kampflog-Puffer
        readonly List<string> logLines = new List<string>();
        long logBase;                        // Index der ersten Zeile im Puffer
        long logPos = -1;
        string logRest = "";
        const int LogKeep = 30000;

        public Core()
        {
            DataDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Ascandir Xeneon Edge");
            MapDir = Path.Combine(DataDir, "karten");
            CacheDir = Path.Combine(DataDir, "cache");
            LogFile = Path.Combine(DataDir, "protokoll.txt");
            Directory.CreateDirectory(MapDir);
            Directory.CreateDirectory(CacheDir);
            Config = new Config(Path.Combine(DataDir, "config.json"));
        }

        public void Log(string msg)
        {
            try
            {
                var fi = new FileInfo(LogFile);
                if (fi.Exists && fi.Length > 200000) fi.Delete();
                File.AppendAllText(LogFile, DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") + "  " + msg + Environment.NewLine);
            }
            catch { }
        }

        string BoundsFile { get { return Path.Combine(MapDir, "grenzen.json"); } }
        DateTime boundsSaved = DateTime.MinValue;

        void LoadBounds()
        {
            try
            {
                if (!File.Exists(BoundsFile)) return;
                var d = Json.Parse(File.ReadAllText(BoundsFile)) as Dictionary<string, object>;
                if (d == null) return;
                lock (State)
                {
                    foreach (var kv in d)
                    {
                        int id; var arr = kv.Value as object[];
                        if (!int.TryParse(kv.Key, out id) || arr == null || arr.Length != 5) continue;
                        var b = new int[5];
                        for (int i = 0; i < 5; i++) b[i] = Convert.ToInt32(arr[i]);
                        State.Bounds[id] = b;
                    }
                }
            }
            catch (Exception e) { Log("Kartengrenzen nicht lesbar: " + e.Message); }
        }

        string OmFile { get { return Path.Combine(MapDir, "openmap.json"); } }

        static Dictionary<string, object> OmDict(Dictionary<int, double[]> src)
        {
            var d = new Dictionary<string, object>();
            foreach (var kv in src)
            {
                bool ok = true;
                foreach (var v in kv.Value) if (double.IsNaN(v)) ok = false;
                if (ok) d[kv.Key.ToString()] = kv.Value;
            }
            return d;
        }

        void LoadOm()
        {
            try
            {
                if (!File.Exists(OmFile)) return;
                var d = Json.Parse(File.ReadAllText(OmFile)) as Dictionary<string, object>;
                if (d == null) return;
                lock (State)
                {
                    if (d.ContainsKey("ratio")) State.OmRatio = Convert.ToDouble(d["ratio"], System.Globalization.CultureInfo.InvariantCulture);
                    foreach (var part in new[] { "tiles", "zones" })
                    {
                        var m = d.ContainsKey(part) ? d[part] as Dictionary<string, object> : null;
                        if (m == null) continue;
                        var dst = part == "tiles" ? State.OmTiles : State.OmZones;
                        foreach (var kv in m)
                        {
                            int id; var arr = kv.Value as object[];
                            if (!int.TryParse(kv.Key, out id) || arr == null || arr.Length != 4) continue;
                            var a = new double[4];
                            for (int i = 0; i < 4; i++) a[i] = Convert.ToDouble(arr[i], System.Globalization.CultureInfo.InvariantCulture);
                            dst[id] = a;
                        }
                    }
                }
            }
            catch (Exception e) { Log("OpenMap-Daten nicht lesbar: " + e.Message); }
        }

        void SaveBoundsIfDirty()
        {
            string json = null, omJson = null;
            lock (State)
            {
                if (!State.BoundsDirty || (DateTime.UtcNow - boundsSaved).TotalSeconds < 5) return;
                State.BoundsDirty = false;
                boundsSaved = DateTime.UtcNow;
                var d = new Dictionary<string, object>();
                foreach (var kv in State.Bounds)
                {
                    bool complete = true;
                    foreach (var v in kv.Value) if (v == int.MinValue) complete = false;
                    if (complete) d[kv.Key.ToString()] = kv.Value;
                }
                json = Json.Serialize(d);
                var om = new Dictionary<string, object>();
                om["ratio"] = State.OmRatio;
                om["tiles"] = OmDict(State.OmTiles);
                om["zones"] = OmDict(State.OmZones);
                omJson = Json.Serialize(om);
            }
            try { File.WriteAllText(BoundsFile, json); File.WriteAllText(OmFile, omJson); } catch { }
        }

        public void Start()
        {
            running = true;
            LoadBounds();
            LoadOm();
            worker = new Thread(Loop) { IsBackground = true, Name = "XEW-Worker", Priority = ThreadPriority.BelowNormal };
            worker.Start();
            Log("Begleit-App gestartet");
        }

        public void Stop()
        {
            running = false;
            try { if (svWatcher != null) svWatcher.Dispose(); } catch { }
        }

        void Loop()
        {
            while (running)
            {
                var now = DateTime.UtcNow;
                int sleep = 1000;
                try
                {
                    if (ForeverDir == null && now >= nextLocate) { nextLocate = now.AddSeconds(30); Locate(); }
                    FindWow(now);
                    if (WowRunning)
                    {
                        ReadStrip();
                        sleep = (State.Core.Flags & 8) != 0 ? 40 : 50;
                    }
                    if (now >= nextLogCheck) { nextLogCheck = now.AddMilliseconds(WowRunning ? 500 : 5000); TailCombatLog(); }
                    if (svDirty || now >= nextSvCheck) { svDirty = false; nextSvCheck = now.AddSeconds(30); LoadSnapshot(); }
                }
                catch (Exception e) { Log("Fehler: " + e.Message); }
                Thread.Sleep(sleep);
            }
        }

        // ------------------------------------------------------------ WoW-Ordner finden
        public void Locate()
        {
            var bases = new List<string>();
            if (!string.IsNullOrEmpty(Config.WowPath)) bases.Add(Config.WowPath);
            try
            {
                using (var k = Registry.CurrentUser.OpenSubKey(@"Software\Ascandir\XeneonEdge"))
                {
                    var p = k == null ? null : k.GetValue("WowPath") as string;
                    if (!string.IsNullOrEmpty(p)) bases.Add(p);
                }
            }
            catch { }
            foreach (var key in new[] { @"SOFTWARE\WOW6432Node\Blizzard Entertainment\World of Warcraft", @"SOFTWARE\Blizzard Entertainment\World of Warcraft" })
            {
                try
                {
                    using (var k = Registry.LocalMachine.OpenSubKey(key))
                    {
                        var ip = k == null ? null : k.GetValue("InstallPath") as string;
                        if (!string.IsNullOrEmpty(ip)) { bases.Add(ip); bases.Add(Path.GetDirectoryName(ip.TrimEnd('\\'))); }
                    }
                }
                catch { }
            }
            foreach (var d in DriveInfo.GetDrives())
            {
                if (d.DriveType != DriveType.Fixed) continue;
                foreach (var sub in new[] { @"Battle.net\Games\World of Warcraft", @"Program Files (x86)\World of Warcraft", @"Program Files\World of Warcraft", "World of Warcraft", @"Games\World of Warcraft", @"Spiele\World of Warcraft" })
                    bases.Add(Path.Combine(d.RootDirectory.FullName, sub));
            }
            string best = null; DateTime bestTime = DateTime.MinValue;
            foreach (var b in bases)
            {
                try
                {
                    if (string.IsNullOrEmpty(b) || !Directory.Exists(b)) continue;
                    var cands = new List<string>();
                    if (Directory.Exists(Path.Combine(b, "WTF"))) cands.Add(b);
                    foreach (var sub in Directory.GetDirectories(b, "_*_")) cands.Add(sub);
                    foreach (var c in cands)
                    {
                        if (!Directory.Exists(Path.Combine(c, "WTF"))) continue;
                        var name = Path.GetFileName(c).ToLowerInvariant();
                        var t = Directory.GetLastWriteTimeUtc(Path.Combine(c, "WTF"));
                        // _forever_ bevorzugen, sonst den zuletzt benutzten Ordner
                        if (name == "_forever_") t = t.AddYears(50);
                        if (t > bestTime) { bestTime = t; best = c; }
                    }
                }
                catch { }
            }
            if (best == null) return;
            ForeverDir = best;
            Log("WoW-Ordner: " + best);
            WatchSavedVariables();
        }

        public void SetWowPath(string path)
        {
            Config.WowPath = path;
            Config.Save();
            ForeverDir = null;
            nextLocate = DateTime.MinValue;
        }

        void WatchSavedVariables()
        {
            try
            {
                if (svWatcher != null) svWatcher.Dispose();
                var acc = Path.Combine(ForeverDir, "WTF", "Account");
                if (!Directory.Exists(acc)) return;
                svWatcher = new FileSystemWatcher(acc, "Ascandir_XeneonEdge.lua")
                {
                    IncludeSubdirectories = true,
                    NotifyFilter = NotifyFilters.LastWrite | NotifyFilters.FileName | NotifyFilters.Size
                };
                FileSystemEventHandler h = (s, e) => { svDirty = true; };
                svWatcher.Changed += h; svWatcher.Created += h;
                svWatcher.Renamed += (s, e) => { svDirty = true; };
                svWatcher.EnableRaisingEvents = true;
            }
            catch (Exception e) { Log("Überwachung fehlgeschlagen: " + e.Message); }
        }

        // ------------------------------------------------------------ SavedVariables
        public void LoadSnapshot()
        {
            if (ForeverDir == null) return;
            var acc = Path.Combine(ForeverDir, "WTF", "Account");
            if (!Directory.Exists(acc)) return;
            string newest = null; DateTime nt = DateTime.MinValue;
            foreach (var f in Directory.GetFiles(acc, "Ascandir_XeneonEdge.lua", SearchOption.AllDirectories))
            {
                var t = File.GetLastWriteTimeUtc(f);
                if (t > nt) { nt = t; newest = f; }
            }
            if (newest == null) return;
            long unix = (long)(nt - new DateTime(1970, 1, 1)).TotalSeconds;
            if (newest == SvPath && unix == SnapshotTime) return;
            for (int attempt = 0; attempt < 3; attempt++)
            {
                try
                {
                    var json = Strip.ExtractLuaString(newest, "AscandirXEW_JSON");
                    if (json != null)
                    {
                        SnapshotJson = json; SvPath = newest; SnapshotTime = unix;
                        Log("Addon-Daten geladen");
                    }
                    return;
                }
                catch (IOException) { Thread.Sleep(300); }
            }
        }

        // ------------------------------------------------------------ WoW-Fenster und Streifen
        void FindWow(DateTime now)
        {
            if (wow != IntPtr.Zero && Native.IsWindow(wow)) { WowRunning = true; return; }
            WowRunning = false; StripVisible = false;
            if (now < nextWowSearch) return;
            nextWowSearch = now.AddSeconds(3);
            wow = IntPtr.Zero;
            foreach (var p in Process.GetProcesses())
            {
                try
                {
                    var n = p.ProcessName.ToLowerInvariant();
                    if ((n.StartsWith("wow") || n.Contains("worldofwarcraft")) && p.MainWindowHandle != IntPtr.Zero)
                    { wow = p.MainWindowHandle; WowProcess = p.ProcessName; break; }
                }
                catch { }
                finally { p.Dispose(); }
            }
            if (wow != IntPtr.Zero) { WowRunning = true; Log("WoW-Fenster gefunden"); }
        }

        bool ClientArea(out int x, out int y, out int w, out int h)
        {
            x = y = w = h = 0;
            if (wow == IntPtr.Zero || Native.IsIconic(wow)) return false;
            Native.RECT r;
            if (!Native.GetClientRect(wow, out r)) return false;
            var p = new Native.POINT();
            if (!Native.ClientToScreen(wow, ref p)) return false;
            x = p.X; y = p.Y; w = r.Right - r.Left; h = r.Bottom - r.Top;
            return w > 0 && h > 0;
        }

        // Fenster-Inhalt über PrintWindow (funktioniert auch, wenn WoW an der Bildschirmaufnahme vorbeizeichnet)
        Bitmap GrabWindow(int w, int h)
        {
            if (winBmp == null || winBmp.Width != w || winBmp.Height != h)
            {
                if (winBmp != null) winBmp.Dispose();
                winBmp = new Bitmap(w, h, PixelFormat.Format32bppArgb);
            }
            using (var g = Graphics.FromImage(winBmp))
            {
                var hdc = g.GetHdc();
                try { if (!Native.PrintWindow(wow, hdc, 3)) return null; }   // 1 = nur Inhalt, 2 = auch DirectX
                finally { g.ReleaseHdc(hdc); }
            }
            return winBmp;
        }

        Strip.Frame TryGdi(int x, int y, int w, int h)
        {
            int sw = Math.Min(Strip.Width, w), sh = Math.Min(Strip.Height, h);
            if (stripBmp == null) { stripBmp = new Bitmap(Strip.Width, Strip.Height, PixelFormat.Format32bppArgb); stripG = Graphics.FromImage(stripBmp); }
            try { stripG.CopyFromScreen(x, y, 0, 0, new Size(sw, sh), CopyPixelOperation.SourceCopy); }
            catch { return null; }
            return ProcessStrip(stripBmp, sw, sh);
        }

        Strip.Frame TryWindow(int w, int h)
        {
            Bitmap b;
            try { b = GrabWindow(w, h); } catch { return null; }
            if (b == null) return null;
            return ProcessStrip(b, Math.Min(Strip.Width, w), Math.Min(Strip.Height, h));
        }

        void ReadStrip()
        {
            int x, y, w, h;
            if (!ClientArea(out x, out y, out w, out h)) { StripVisible = false; return; }
            var now = DateTime.UtcNow;
            Strip.Frame frame = null;
            if (!usePrintWindow || now >= nextGdiRetry)
            {
                frame = TryGdi(x, y, w, h);
                if (frame != null && usePrintWindow) { usePrintWindow = false; CaptureMode = "Bildschirm"; Log("Aufnahme: Bildschirm"); }
                if (usePrintWindow) nextGdiRetry = now.AddSeconds(15);
            }
            if (frame == null && (usePrintWindow || (now - lastGood).TotalSeconds > 2) && now >= nextPwTry)
            {
                frame = TryWindow(w, h);
                if (frame != null && !usePrintWindow) { usePrintWindow = true; CaptureMode = "Fenster"; nextGdiRetry = now.AddSeconds(15); Log("Aufnahme: WoW-Fenster (PrintWindow)"); }
                if (frame == null) nextPwTry = now.AddSeconds(1);
            }
            if (frame == null) { StripVisible = false; return; }
            StripVisible = true;
            lastGood = now;
            var c = frame.Core;
            if ((c.Flags & 8) != 0 && c.CapToken != lastCapToken && c.CapW > 0 && c.CapH > 0)
            {
                lastCapToken = c.CapToken;
                try
                {
                    int cw = Math.Min(c.CapW, w - c.CapL), ch = Math.Min(c.CapH, h - c.CapT);
                    Bitmap page;
                    if (usePrintWindow)
                    {
                        var full = GrabWindow(w, h);
                        page = full.Clone(new Rectangle(c.CapL, c.CapT, cw, ch), PixelFormat.Format32bppArgb);
                    }
                    else
                    {
                        page = new Bitmap(cw, ch, PixelFormat.Format32bppArgb);
                        using (var g = Graphics.FromImage(page)) g.CopyFromScreen(x + c.CapL, y + c.CapT, 0, 0, new Size(cw, ch), CopyPixelOperation.SourceCopy);
                    }
                    using (page)
                    {
                        var names = Strip.ExtractCells(page, c.BlockSize, frame.Cal, MapDir);
                        Log("Bilder empfangen: " + string.Join(", ", names));
                        lock (State) State.Version++;
                    }
                }
                catch (Exception e) { Log("Bildübertragung fehlgeschlagen: " + e.Message); }
            }
        }

        /// <summary>Speichert Bilder und Infos zur Fehlersuche und gibt den Ordner zurück.</summary>
        public string Diagnose()
        {
            var dir = Path.Combine(DataDir, "diagnose");
            Directory.CreateDirectory(dir);
            var sb = new StringBuilder();
            sb.AppendLine("Ascandir Xeneon Edge – Diagnose " + DateTime.Now);
            sb.AppendLine("WoW-Ordner: " + (ForeverDir ?? "nicht gefunden"));
            sb.AppendLine("Addon-Datei: " + (SvPath ?? "nicht gefunden"));
            sb.AppendLine("WoW-Prozess: " + (wow == IntPtr.Zero ? "nicht gefunden" : WowProcess));
            sb.AppendLine("Kampflog: " + (CombatLogPath ?? "–"));
            int x, y, w, h;
            if (wow != IntPtr.Zero && ClientArea(out x, out y, out w, out h))
            {
                sb.AppendLine("Fensterinhalt: " + x + "," + y + " " + w + "x" + h + (Native.IsIconic(wow) ? " (minimiert)" : ""));
                try
                {
                    using (var b = new Bitmap(600, 40, PixelFormat.Format32bppArgb))
                    {
                        using (var g = Graphics.FromImage(b)) g.CopyFromScreen(x, y, 0, 0, new Size(600, 40), CopyPixelOperation.SourceCopy);
                        b.Save(Path.Combine(dir, "streifen_bildschirm.png"), ImageFormat.Png);
                        var fr = Strip.Decode(b, Strip.Width, Strip.Height);
                        sb.AppendLine("Bildschirm-Aufnahme lesbar: " + (fr != null) + " – " + Strip.LastInfo);
                    }
                }
                catch (Exception e) { sb.AppendLine("Bildschirm-Aufnahme: Fehler " + e.Message); }
                try
                {
                    var full = GrabWindow(w, h);
                    if (full != null)
                    {
                        using (var crop = full.Clone(new Rectangle(0, 0, Math.Min(600, w), Math.Min(40, h)), PixelFormat.Format32bppArgb))
                            crop.Save(Path.Combine(dir, "streifen_fenster.png"), ImageFormat.Png);
                        sb.AppendLine("Fenster-Aufnahme lesbar: " + (Strip.Decode(full, Math.Min(Strip.Width, w), Math.Min(Strip.Height, h)) != null) + " – " + Strip.LastInfo);
                    }
                    else sb.AppendLine("Fenster-Aufnahme: nicht möglich");
                }
                catch (Exception e) { sb.AppendLine("Fenster-Aufnahme: Fehler " + e.Message); }
            }
            sb.AppendLine("Aufnahmeweg: " + CaptureMode + ", Live-Signal: " + (StripVisible ? "ja" : "nein"));
            File.WriteAllText(Path.Combine(dir, "info.txt"), sb.ToString(), Encoding.UTF8);
            return dir;
        }

        /// <summary>Dekodiert einen Streifen und übernimmt die Daten (auch für Tests).</summary>
        public Strip.Frame ProcessStrip(Bitmap bmp, int w, int h)
        {
            var frame = Strip.Decode(bmp, w, h);
            if (frame == null) return null;
            lock (State)
            {
                bool changed = frame.Core.Seq != State.Core.Seq;
                State.Core = frame.Core;
                State.CoreTime = DateTime.UtcNow;
                foreach (var r in frame.Records) if (Apply(r)) changed = true;
                if (changed) State.Version++;
            }
            SaveBoundsIfDirty();
            return frame;
        }

        bool Apply(Strip.Record r)
        {
            var s = State;
            switch (r.Kind)
            {
                case 1: // Taschenplatz
                    {
                        if (r.Sub > 7 || r.Slot < 1 || r.Slot > 39) return false;
                        var b = s.Bags[r.Sub];
                        var it = r.Value == 0 ? null : new ItemSlot { Id = (int)(r.Value % 1048576), Q = (int)(r.Value / 1048576) % 16, Count = r.Extra };
                        var old = b.Slots[r.Slot];
                        if (SameItem(old, it)) return false;
                        b.Slots[r.Slot] = it;
                        return true;
                    }
                case 2: // Taschengröße
                    {
                        if (r.Sub > 7) return false;
                        var b = s.Bags[r.Sub];
                        int size = (int)(r.Value % 64), bagItem = (int)(r.Value / 64);
                        if (b.Known && b.Size == size && b.BagItem == bagItem) return false;
                        b.Size = size; b.BagItem = bagItem; b.Known = true;
                        for (int i = size + 1; i < b.Slots.Length; i++) b.Slots[i] = null;
                        return true;
                    }
                case 3: // Ausrüstung
                    {
                        if (r.Slot < 1 || r.Slot > 19) return false;
                        var it = r.Value == 0 ? null : new ItemSlot { Id = (int)(r.Value % 1048576), Q = (int)(r.Value / 1048576) % 16, Count = 1 };
                        int dur = r.Extra == 4095 ? -1 : r.Extra;
                        if (SameItem(s.Equip[r.Slot], it) && s.Durability[r.Slot] == dur) return false;
                        s.Equip[r.Slot] = it; s.Durability[r.Slot] = dur;
                        return true;
                    }
                case 4: // Wert
                    {
                        if (r.Slot < 1 || r.Slot >= s.Stats.Length) return false;
                        if (s.StatKnown[r.Slot] && s.Stats[r.Slot] == r.Value) return false;
                        s.Stats[r.Slot] = r.Value; s.StatKnown[r.Slot] = true;
                        return true;
                    }
                case 6: // Ruf
                    {
                        int faction = (int)(r.Value / 131072), value = (int)(r.Value % 131072) - 42000;
                        int[] old;
                        if (s.Rep.TryGetValue(faction, out old) && old[0] == value && old[1] == r.Extra) return false;
                        s.Rep[faction] = new[] { value, r.Extra };
                        return true;
                    }
                case 7: // Fertigkeit
                    {
                        int rank = (int)(r.Value % 4096), max = (int)(r.Value / 4096 % 4096);
                        int[] old;
                        if (s.Skills.TryGetValue(r.Slot, out old) && old[0] == rank && old[1] == max && old[2] == r.Extra) return false;
                        s.Skills[r.Slot] = new[] { rank, max, r.Extra };
                        return true;
                    }
                case 8: // Quest
                    {
                        if (r.Slot < 1 || r.Slot > 35) return false;
                        var q = s.Quests[r.Slot];
                        if (r.Sub == 0)
                        {
                            if (r.Value == 0) { if (q == null) return false; s.Quests[r.Slot] = null; return true; }
                            if (q != null && q[0] == r.Value && q[1] == r.Extra) return false;
                            if (q == null || q[0] != r.Value) { q = new long[2 + 45]; s.Quests[r.Slot] = q; }
                            q[0] = r.Value; q[1] = r.Extra;
                            return true;
                        }
                        if (q == null) return false;
                        int o = 2 + (r.Sub - 1) * 3;
                        long have = r.Value % 65536, need = r.Value / 65536;
                        if (q[o] == have && q[o + 1] == need && q[o + 2] == r.Extra) return false;
                        q[o] = have; q[o + 1] = need; q[o + 2] = r.Extra;
                        return true;
                    }
                case 9: // Kartengrenzen (nahtlose Karte)
                    {
                        if (r.Sub > 3) return false;
                        int map = (int)(r.Value / 65536), coord = (int)(r.Value % 65536) - 32768;
                        if (map <= 0) return false;
                        int[] b;
                        if (!s.Bounds.TryGetValue(map, out b)) { b = new[] { r.Extra, int.MinValue, int.MinValue, int.MinValue, int.MinValue }; s.Bounds[map] = b; }
                        if (b[0] == r.Extra && b[1 + r.Sub] == coord) return false;
                        b[0] = r.Extra; b[1 + r.Sub] = coord;
                        s.BoundsDirty = true;
                        return true;
                    }
                case 10: // OpenMap-Kachel (Platz 0 = Seitenverhältnis der Welt)
                case 11: // OpenMap-Zone
                    {
                        if (r.Sub > 3) return false;
                        if (r.Kind == 10 && r.Slot == 0)
                        {
                            double ratio = r.Value / 1e6;
                            if (Math.Abs(s.OmRatio - ratio) < 1e-9) return false;
                            s.OmRatio = ratio; s.BoundsDirty = true; return true;
                        }
                        double v = r.Value / 2e9 - 0.5;
                        int key = r.Kind == 10 ? r.Slot : r.Extra;
                        if (key <= 0) return false;
                        var dict = r.Kind == 10 ? s.OmTiles : s.OmZones;
                        double[] a;
                        if (!dict.TryGetValue(key, out a)) { a = new[] { double.NaN, double.NaN, double.NaN, double.NaN }; dict[key] = a; }
                        if (a[r.Sub] == v) return false;
                        a[r.Sub] = v; s.BoundsDirty = true;
                        return true;
                    }
                case 5: // Rasse/Klasse/Geschlecht
                    {
                        int race = (int)(r.Value % 256), cls = (int)(r.Value / 256 % 256), sex = (int)(r.Value / 65536 % 256);
                        if (s.Race == race && s.Class == cls && s.Sex == sex) return false;
                        s.Race = race; s.Class = cls; s.Sex = sex;
                        return true;
                    }
            }
            return false;
        }

        static bool SameItem(ItemSlot a, ItemSlot b)
        {
            if (a == null || b == null) return a == b;
            return a.Id == b.Id && a.Q == b.Q && a.Count == b.Count;
        }

        // ------------------------------------------------------------ Kampflog
        public void TailCombatLog()
        {
            if (ForeverDir == null) return;
            var dir = Path.Combine(ForeverDir, "Logs");
            if (!Directory.Exists(dir)) return;
            string newest = null; DateTime nt = DateTime.MinValue;
            foreach (var f in Directory.GetFiles(dir, "WoWCombatLog*.txt"))
            {
                var t = File.GetLastWriteTimeUtc(f);
                if (t > nt) { nt = t; newest = f; }
            }
            if (newest == null) return;
            if (newest != CombatLogPath)
            {
                CombatLogPath = newest;
                logPos = -1; logRest = "";
                Log("Kampflog: " + Path.GetFileName(newest));
            }
            using (var fs = new FileStream(newest, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
            {
                long len = fs.Length;
                if (logPos < 0 || len < logPos)
                {
                    // Beim ersten Mal nur das Ende lesen
                    logPos = Math.Max(0, len - 256 * 1024);
                    logRest = "";
                    if (logPos > 0) { fs.Seek(logPos, SeekOrigin.Begin); int c; while ((c = fs.ReadByte()) >= 0) { logPos++; if (c == '\n') break; } }
                }
                if (len == logPos) return;
                fs.Seek(logPos, SeekOrigin.Begin);
                var buf = new byte[Math.Min(len - logPos, 4 * 1024 * 1024)];
                int read = fs.Read(buf, 0, buf.Length);
                logPos += read;
                var text = logRest + Encoding.UTF8.GetString(buf, 0, read);
                int cut = text.LastIndexOf('\n');
                if (cut < 0) { logRest = text; return; }
                logRest = text.Substring(cut + 1);
                var lines = text.Substring(0, cut).Split('\n');
                lock (logLines)
                {
                    foreach (var l in lines)
                    {
                        var line = l.TrimEnd('\r');
                        if (line.Length > 0) logLines.Add(line);
                    }
                    if (logLines.Count > LogKeep)
                    {
                        int drop = logLines.Count - LogKeep;
                        logLines.RemoveRange(0, drop);
                        logBase += drop;
                    }
                }
                LastLogLine = DateTime.UtcNow;
            }
        }

        /// <summary>Kampflogzeilen ab Index "after" (exklusiv). Gibt nächsten Index zurück.</summary>
        public List<string> CombatLogSince(long after, out long next, out bool reset)
        {
            lock (logLines)
            {
                long end = logBase + logLines.Count;
                reset = false;
                long from = after + 1;
                if (after < 0 || from < logBase || from > end)
                {
                    reset = true;
                    from = Math.Max(logBase, end - 3000);
                }
                int start = (int)(from - logBase);
                int count = (int)Math.Min(end - from, 5000);
                next = from + count - 1;
                return logLines.GetRange(start, Math.Max(0, count));
            }
        }
    }
}
