// Ascandir - Xeneon Edge Begleit-App: schnelle Hilfsfunktionen (wird von PowerShell kompiliert)
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;

public static class XewNative
{
    [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
    [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X, Y; }

    [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")] public static extern bool GetClientRect(IntPtr hWnd, out RECT rect);
    [DllImport("user32.dll")] public static extern bool ClientToScreen(IntPtr hWnd, ref POINT point);
    [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr hWnd);

    public static IntPtr FindWowWindow()
    {
        foreach (Process p in Process.GetProcesses())
        {
            try
            {
                string n = p.ProcessName.ToLowerInvariant();
                if ((n.StartsWith("wow") || n.Contains("worldofwarcraft")) && p.MainWindowHandle != IntPtr.Zero)
                    return p.MainWindowHandle;
            }
            catch { }
        }
        return IntPtr.Zero;
    }

    // Liefert den Zeichenbereich des WoW-Fensters in Bildschirmpixeln
    public static bool GetClientArea(IntPtr h, out int x, out int y, out int w, out int hgt)
    {
        x = y = w = hgt = 0;
        if (h == IntPtr.Zero || !IsWindow(h) || IsIconic(h)) return false;
        RECT r;
        if (!GetClientRect(h, out r)) return false;
        POINT p = new POINT();
        if (!ClientToScreen(h, ref p)) return false;
        x = p.X; y = p.Y; w = r.Right - r.Left; hgt = r.Bottom - r.Top;
        return w > 0 && hgt > 0;
    }
}

public class XewLive
{
    public int Version, Seq, Flags, MapId, X, Y, Facing, Level, Xp, Hp, Power, BlockSize;
    public long Money;
    public int CapToken, CapL, CapT, CapW, CapH;
    public bool InCombat { get { return (Flags & 1) != 0; } }
    public bool Dead { get { return (Flags & 2) != 0; } }
    public bool Dirty { get { return (Flags & 4) != 0; } }
    public bool Capture { get { return (Flags & 8) != 0; } }
}

public class XewCell
{
    public long Id; public int X, Y, W, H; public string Name;
}

public static class XewCore
{
    public const long ID_MAP = 0xE0000000L;
    public const long ID_PORTRAIT = 0xF1000000L;
    public const long ID_TALENTBG = 0xF2000000L;

    static int Nib(int c)
    {
        int v = (int)Math.Round(c / 17.0);
        return v < 0 ? 0 : (v > 15 ? 15 : v);
    }

    static bool IsMagenta(int argb)
    {
        int r = (argb >> 16) & 255, g = (argb >> 8) & 255, b = argb & 255;
        return r > 230 && g < 25 && b > 230;
    }

    public static Bitmap Grab(int x, int y, int w, int h)
    {
        Bitmap bmp = new Bitmap(w, h, PixelFormat.Format32bppArgb);
        using (Graphics g = Graphics.FromImage(bmp))
        {
            g.CopyFromScreen(x, y, 0, 0, new Size(w, h), CopyPixelOperation.SourceCopy);
        }
        return bmp;
    }

    static int[] ReadPixels(Bitmap bmp)
    {
        Rectangle rect = new Rectangle(0, 0, bmp.Width, bmp.Height);
        BitmapData data = bmp.LockBits(rect, ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);
        int[] px = new int[bmp.Width * bmp.Height];
        try
        {
            if (data.Stride == bmp.Width * 4)
                Marshal.Copy(data.Scan0, px, 0, px.Length);
            else
                for (int row = 0; row < bmp.Height; row++)
                    Marshal.Copy(new IntPtr(data.Scan0.ToInt64() + (long)row * data.Stride), px, row * bmp.Width, bmp.Width);
        }
        finally { bmp.UnlockBits(data); }
        return px;
    }

    static long ReadNibbles(int[] nib, ref int pos, int count)
    {
        long v = 0;
        for (int i = 0; i < count; i++) v = v * 16 + nib[pos++];
        return v;
    }

    // Dekodiert den Live-Streifen oben links im WoW-Fenster
    public static XewLive DecodeStrip(Bitmap bmp)
    {
        int[] px = ReadPixels(bmp);
        int W = bmp.Width, H = bmp.Height;
        if (H < 2) return null;
        int row = 1;
        if (!IsMagenta(px[row * W + 1])) return null;
        int bs = 0;
        for (int x = 1; x < W; x++)
        {
            if (!IsMagenta(px[row * W + x])) { bs = x; break; }
        }
        if (bs < 2 || bs > 16) return null;
        int cy = Math.Min(bs / 2, H - 1);
        const int dataBlocks = 19;
        if ((dataBlocks + 2) * bs > W) return null;
        int green = px[cy * W + bs + bs / 2];
        if (Nib((green >> 16) & 255) != 0 || Nib((green >> 8) & 255) != 15 || Nib(green & 255) != 0) return null;

        int[] nib = new int[dataBlocks * 3];
        for (int b = 0; b < dataBlocks; b++)
        {
            int c = px[cy * W + (b + 2) * bs + bs / 2];
            nib[b * 3] = Nib((c >> 16) & 255);
            nib[b * 3 + 1] = Nib((c >> 8) & 255);
            nib[b * 3 + 2] = Nib(c & 255);
        }
        int sum = 0;
        for (int i = 0; i < 55; i++) sum += nib[i];
        if ((sum % 256) != nib[55] * 16 + nib[56]) return null;

        XewLive l = new XewLive();
        int p = 0;
        l.Version = (int)ReadNibbles(nib, ref p, 1);
        l.Seq = (int)ReadNibbles(nib, ref p, 2);
        l.Flags = (int)ReadNibbles(nib, ref p, 1);
        l.MapId = (int)ReadNibbles(nib, ref p, 4);
        l.X = (int)ReadNibbles(nib, ref p, 4);
        l.Y = (int)ReadNibbles(nib, ref p, 4);
        l.Facing = (int)ReadNibbles(nib, ref p, 3);
        l.Level = (int)ReadNibbles(nib, ref p, 2);
        l.Xp = (int)ReadNibbles(nib, ref p, 3);
        l.Hp = (int)ReadNibbles(nib, ref p, 2);
        l.Power = (int)ReadNibbles(nib, ref p, 2);
        l.Money = ReadNibbles(nib, ref p, 8);
        l.CapToken = (int)ReadNibbles(nib, ref p, 2);
        l.CapL = (int)ReadNibbles(nib, ref p, 4);
        l.CapT = (int)ReadNibbles(nib, ref p, 4);
        l.CapW = (int)ReadNibbles(nib, ref p, 4);
        l.CapH = (int)ReadNibbles(nib, ref p, 4);
        l.BlockSize = bs;
        return l;
    }

    public static string NameForId(long id)
    {
        if (id >= ID_TALENTBG)
        {
            long r = id - ID_TALENTBG;
            return "talentbg-" + (r / 16) + "-" + (r % 16);
        }
        if (id >= ID_PORTRAIT) return "portrait";
        if (id >= ID_MAP) return "map-" + (id - ID_MAP);
        return "file-" + id;
    }

    // Sucht auf einer übertragenen Seite alle Bilder samt Farbcode und speichert sie als PNG
    public static List<XewCell> ExtractCells(Bitmap page, int bs, string outDir)
    {
        List<XewCell> cells = new List<XewCell>();
        int[] px = ReadPixels(page);
        int W = page.Width, H = page.Height;
        int stripW = 7 * bs;
        for (int y = 1; y + bs <= H; y++)
        {
            for (int x = 1; x + stripW <= W; x++)
            {
                int i = y * W + x;
                if (!IsMagenta(px[i]) || IsMagenta(px[i - 1]) || IsMagenta(px[i - W])) continue;
                // Blockbreite prüfen: der Erkennungsblock muss bs Pixel breit sein
                bool ok = true;
                for (int k = 0; k < bs && ok; k++) if (!IsMagenta(px[i + k])) ok = false;
                if (!ok || IsMagenta(px[i + bs])) continue;
                int cy = y + bs / 2;
                if (cy >= H) continue;
                int[] nib = new int[18];
                for (int b = 0; b < 6; b++)
                {
                    int c = px[cy * W + x + (b + 1) * bs + bs / 2];
                    nib[b * 3] = Nib((c >> 16) & 255);
                    nib[b * 3 + 1] = Nib((c >> 8) & 255);
                    nib[b * 3 + 2] = Nib(c & 255);
                }
                int sum = 0;
                for (int k = 0; k < 16; k++) sum += nib[k];
                if ((sum % 256) != nib[16] * 16 + nib[17]) continue;
                int p = 0;
                long id = ReadNibbles(nib, ref p, 8);
                int w = (int)ReadNibbles(nib, ref p, 4);
                int h = (int)ReadNibbles(nib, ref p, 4);
                int top = y + bs;
                if (w <= 0 || h <= 0 || x + w > W || top + h > H) continue;
                XewCell cell = new XewCell();
                cell.Id = id; cell.X = x; cell.Y = top; cell.W = w; cell.H = h; cell.Name = NameForId(id);
                using (Bitmap crop = page.Clone(new Rectangle(x, top, w, h), PixelFormat.Format32bppArgb))
                {
                    string file = Path.Combine(outDir, cell.Name + ".png");
                    string tmp = file + ".tmp";
                    crop.Save(tmp, ImageFormat.Png);
                    if (File.Exists(file)) File.Delete(file);
                    File.Move(tmp, file);
                }
                cells.Add(cell);
                x += stripW;
            }
        }
        return cells;
    }

    // Holt einen Lua-String (z. B. AscandirXEW_JSON = "...") aus einer SavedVariables-Datei
    public static string ExtractLuaString(string path, string varName)
    {
        byte[] bytes;
        using (FileStream fs = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
        using (MemoryStream ms = new MemoryStream())
        {
            fs.CopyTo(ms);
            bytes = ms.ToArray();
        }
        byte[] key = Encoding.ASCII.GetBytes(varName);
        int start = -1;
        for (int i = 0; i + key.Length < bytes.Length; i++)
        {
            bool match = true;
            for (int k = 0; k < key.Length; k++) if (bytes[i + k] != key[k]) { match = false; break; }
            if (!match) continue;
            if (i > 0 && bytes[i - 1] != '\n' && bytes[i - 1] != '\r') continue;
            int j = i + key.Length;
            while (j < bytes.Length && (bytes[j] == ' ' || bytes[j] == '\t')) j++;
            if (j >= bytes.Length || bytes[j] != '=') continue;
            j++;
            while (j < bytes.Length && (bytes[j] == ' ' || bytes[j] == '\t')) j++;
            if (j < bytes.Length && bytes[j] == '"') { start = j + 1; break; }
        }
        if (start < 0) return null;
        List<byte> outp = new List<byte>(bytes.Length - start);
        int pos = start;
        while (pos < bytes.Length)
        {
            byte c = bytes[pos];
            if (c == '"') break;
            if (c != '\\') { outp.Add(c); pos++; continue; }
            pos++;
            if (pos >= bytes.Length) break;
            byte e = bytes[pos];
            switch ((char)e)
            {
                case 'n': outp.Add((byte)'\n'); pos++; break;
                case 't': outp.Add((byte)'\t'); pos++; break;
                case 'r': outp.Add((byte)'\r'); pos++; break;
                case 'a': outp.Add(7); pos++; break;
                case 'b': outp.Add(8); pos++; break;
                case 'f': outp.Add(12); pos++; break;
                case 'v': outp.Add(11); pos++; break;
                case '\\': outp.Add((byte)'\\'); pos++; break;
                case '"': outp.Add((byte)'"'); pos++; break;
                case '\'': outp.Add((byte)'\''); pos++; break;
                case '\n': outp.Add((byte)'\n'); pos++; if (pos < bytes.Length && bytes[pos] == '\r') pos++; break;
                case '\r': outp.Add((byte)'\n'); pos++; if (pos < bytes.Length && bytes[pos] == '\n') pos++; break;
                default:
                    if (e >= '0' && e <= '9')
                    {
                        int v = 0, n = 0;
                        while (n < 3 && pos < bytes.Length && bytes[pos] >= '0' && bytes[pos] <= '9')
                        {
                            v = v * 10 + (bytes[pos] - '0'); pos++; n++;
                        }
                        outp.Add((byte)(v & 255));
                    }
                    else { outp.Add(e); pos++; }
                    break;
            }
        }
        return Encoding.UTF8.GetString(outp.ToArray());
    }
}
