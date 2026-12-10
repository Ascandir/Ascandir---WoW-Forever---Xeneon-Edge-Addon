// Ascandir Xeneon Edge – Begleit-App: Farbcode des Addons dekodieren, Bilder ausschneiden, Lua-Strings lesen
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;

namespace Ascandir.XeneonEdge
{
    public static class Strip
    {
        public const int Nibbles = 177;
        public const int DataBlocks = 118;          // 354 Stufen à 2 Bit
        public const int Header = 6;                // Erkennung (magenta, grün) + Graukeil 0-3
        public const int Row = 64;                  // Blöcke pro Reihe
        public const int Rows = 2;
        public const int Records = 8;
        public const int Width = 8 * Row + 16;      // reicht bis Blockgröße 8
        public const int Height = 8 * Rows + 2;
        public const long IdMap = 0xE0000000L, IdPortrait = 0xF1000000L, IdTalentBg = 0xF2000000L, IdModel = 0xF3000000L, IdOmTile = 0xF4000000L;
        public const double MapDim = 0.4;   // so dunkel zeichnet das Addon Karten für die Aufnahme

        public class Record { public int Kind, Sub, Slot, Extra; public long Value; }
        public class Frame { public LiveCore Core; public List<Record> Records = new List<Record>(); public Calibration Cal; }

        /// <summary>Gemessene Helligkeit der vier Stufen je Farbkanal (HDR, Gamma, Filter …).</summary>
        public class Calibration
        {
            public int[,] Level = new int[3, 4];
            public int Symbol(int ch, int v)
            {
                int best = 0, bd = int.MaxValue;
                for (int l = 0; l < 4; l++) { int d = Math.Abs(Level[ch, l] - v); if (d < bd) { bd = d; best = l; } }
                return best;
            }
            public bool Valid()
            {
                for (int ch = 0; ch < 3; ch++)
                    for (int l = 1; l < 4; l++) if (Level[ch, l] - Level[ch, l - 1] < 6) return false;
                return true;
            }
            public override string ToString()
            {
                var sb = new StringBuilder();
                string[] n = { "R", "G", "B" };
                for (int ch = 0; ch < 3; ch++) sb.Append(n[ch]).Append(' ').Append(Level[ch, 0]).Append('/').Append(Level[ch, 1]).Append('/').Append(Level[ch, 2]).Append('/').Append(Level[ch, 3]).Append("  ");
                return sb.ToString().Trim();
            }
            /// <summary>Tabelle, die aufgenommene Farbwerte auf die ursprünglichen zurückrechnet.</summary>
            public byte[][] Lut()
            {
                var lut = new byte[3][];
                for (int ch = 0; ch < 3; ch++)
                {
                    lut[ch] = new byte[256];
                    for (int v = 0; v < 256; v++)
                    {
                        const double step = 0.12 * 255;   // Abstand der Stufen im Original
                        double o;
                        if (v <= Level[ch, 0]) o = 0;
                        else if (v >= Level[ch, 3])
                            o = 3 * step + (v - Level[ch, 3]) * step / Math.Max(1, Level[ch, 3] - Level[ch, 2]);
                        else
                        {
                            int l = 0;
                            while (l < 2 && v > Level[ch, l + 1]) l++;
                            double t = (v - Level[ch, l]) / (double)Math.Max(1, Level[ch, l + 1] - Level[ch, l]);
                            o = (l + t) * step;
                        }
                        lut[ch][v] = (byte)Math.Max(0, Math.Min(255, Math.Round(o)));
                    }
                }
                return lut;
            }
        }

        static int R(int c) { return (c >> 16) & 255; }
        static int G(int c) { return (c >> 8) & 255; }
        static int B(int c) { return c & 255; }
        // Erkennungsblock: Rot und Blau deutlich heller als Grün – funktioniert auch mit verschobenen Farben
        static bool IsMarker(int c) { int r = R(c), g = G(c), b = B(c); return r > 70 && b > 70 && r - g > 50 && b - g > 50 && Math.Abs(r - b) < 70; }
        static bool IsGreen(int c) { int r = R(c), g = G(c), b = B(c); return g > 70 && g - r > 50 && g - b > 50; }

        static int[] Pixels(Bitmap bmp, int w, int h)
        {
            var data = bmp.LockBits(new Rectangle(0, 0, w, h), ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);
            var px = new int[w * h];
            try
            {
                for (int row = 0; row < h; row++)
                    Marshal.Copy(new IntPtr(data.Scan0.ToInt64() + (long)row * data.Stride), px, row * w, w);
            }
            finally { bmp.UnlockBits(data); }
            return px;
        }

        static long Read(int[] nib, ref int pos, int count)
        {
            long v = 0;
            for (int i = 0; i < count; i++) v = v * 16 + nib[pos++];
            return v;
        }

        // Mittelwert der inneren Pixel eines Blocks (glättet Kantenunschärfe durch Skalierung)
        static int Sample(int[] px, int w, int h, int cx, int cy, int bs, int ch)
        {
            int r = bs >= 4 ? 1 : 0, sum = 0, n = 0;
            for (int dy = -r; dy <= r; dy++)
                for (int dx = -r; dx <= r; dx++)
                {
                    int x = cx + dx, y = cy + dy;
                    if (x < 0 || y < 0 || x >= w || y >= h) continue;
                    int c = px[y * w + x];
                    sum += ch == 0 ? R(c) : (ch == 1 ? G(c) : B(c)); n++;
                }
            return n == 0 ? 0 : sum / n;
        }

        public static string LastInfo = "";

        public static Frame Decode(Bitmap bmp, int w, int h)
        {
            if (h < 4 || w < 16) { LastInfo = "Bereich zu klein"; return null; }
            var px = Pixels(bmp, w, h);
            if (!IsMarker(px[1 * w + 1])) { LastInfo = "kein Streifen oben links (Pixel 1,1 nicht magenta)"; return null; }
            int bs = 0;
            for (int x = 1; x < w; x++) if (!IsMarker(px[1 * w + x])) { bs = x; break; }
            if (bs < 2 || bs > 8 || Row * bs > w || Rows * bs > h) { LastInfo = "Blockgröße " + bs + " passt nicht"; return null; }
            if (!IsGreen(px[(bs / 2) * w + bs + bs / 2])) { LastInfo = "Blockgröße " + bs + ", zweiter Erkennungsblock nicht grün"; return null; }
            Func<int, int, int> center = (k, ch) => Sample(px, w, h, (k % Row) * bs + bs / 2, (k / Row) * bs + bs / 2, bs, ch);
            var cal = new Calibration();
            for (int l = 0; l < 4; l++) for (int ch = 0; ch < 3; ch++) cal.Level[ch, l] = center(2 + l, ch);
            if (!cal.Valid()) { LastInfo = "Blockgröße " + bs + ", Graukeil nicht unterscheidbar: " + cal; return null; }
            var sym = new int[DataBlocks * 3];
            for (int b = 0; b < DataBlocks; b++)
                for (int ch = 0; ch < 3; ch++) sym[b * 3 + ch] = cal.Symbol(ch, center(Header + b, ch));
            var nib = new int[Nibbles];
            for (int i = 0; i < Nibbles; i++) nib[i] = sym[i * 2] * 4 + sym[i * 2 + 1];
            int sum = 0;
            for (int i = 0; i < Nibbles - 2; i++) sum += nib[i];
            if (sum % 256 != nib[Nibbles - 2] * 16 + nib[Nibbles - 1]) { LastInfo = "Blockgröße " + bs + ", Prüfsumme falsch, Graukeil " + cal; return null; }
            int p = 0;
            if (Read(nib, ref p, 1) != 4) { LastInfo = "andere Addon-Version (Formatversion " + nib[0] + ")"; return null; }
            LastInfo = "ok, Blockgröße " + bs + ", Graukeil " + cal;
            var core = new LiveCore();
            core.Seq = (int)Read(nib, ref p, 2);
            core.Flags = (int)Read(nib, ref p, 1);
            core.Map = (int)Read(nib, ref p, 4);
            core.X = (int)Read(nib, ref p, 4);
            core.Y = (int)Read(nib, ref p, 4);
            core.Facing = (int)Read(nib, ref p, 3);
            core.Level = (int)Read(nib, ref p, 2);
            core.Xp = (int)Read(nib, ref p, 3);
            core.Hp = (int)Read(nib, ref p, 2);
            core.Power = (int)Read(nib, ref p, 2);
            core.Money = Read(nib, ref p, 8);
            core.CapToken = (int)Read(nib, ref p, 2);
            core.CapL = (int)Read(nib, ref p, 4);
            core.CapT = (int)Read(nib, ref p, 4);
            core.CapW = (int)Read(nib, ref p, 4);
            core.CapH = (int)Read(nib, ref p, 4);
            core.BlockSize = bs;
            var f = new Frame { Core = core, Cal = cal };
            for (int i = 0; i < Records; i++)
            {
                var r = new Record();
                r.Kind = (int)Read(nib, ref p, 1);
                r.Sub = (int)Read(nib, ref p, 1);
                r.Slot = (int)Read(nib, ref p, 2);
                r.Value = Read(nib, ref p, 8);
                r.Extra = (int)Read(nib, ref p, 3);
                if (r.Kind != 0) f.Records.Add(r);
            }
            return f;
        }

        public static string NameForId(long id)
        {
            if (id >= IdOmTile) return "om-" + (id - IdOmTile);
            if (id >= IdModel) return "model-" + (id - IdModel);
            if (id >= IdTalentBg) { long r = id - IdTalentBg; return "talentbg-" + (r / 16) + "-" + (r % 16); }
            if (id >= IdPortrait) return "portrait";
            if (id >= IdMap) return "map-" + (id - IdMap);
            return "file-" + id;
        }

        /// <summary>Sucht auf einer übertragenen Seite alle Bilder samt Farbcode und speichert sie als PNG.
        /// Die Farben werden mit der Kalibrierung des Live-Streifens auf die Originalwerte zurückgerechnet (HDR).</summary>
        public static List<string> ExtractCells(Bitmap page, int bs, Calibration cal, string outDir)
        {
            var names = new List<string>();
            int W = page.Width, H = page.Height;
            var px = Pixels(page, W, H);
            const int codeBlocks = 13;
            int stripW = codeBlocks * bs;
            var lut = cal != null ? cal.Lut() : null;
            // Karten: HDR-Aufnahme über den Graukeil auf SDR zurückrechnen und die Abdunklung aufheben
            byte[][] mapLut = new byte[3][];
            for (int ch = 0; ch < 3; ch++)
            {
                mapLut[ch] = new byte[256];
                for (int v = 0; v < 256; v++)
                {
                    double sdr = lut != null ? lut[ch][v] : v;
                    mapLut[ch][v] = (byte)Math.Min(255, Math.Round(sdr / MapDim));
                }
            }
            for (int y = 1; y + bs <= H; y++)
            {
                for (int x = 1; x + stripW <= W; x++)
                {
                    int i = y * W + x;
                    if (!IsMarker(px[i]) || IsMarker(px[i - 1]) || IsMarker(px[i - W])) continue;
                    bool ok = true;
                    for (int k = 0; k < bs && ok; k++) if (!IsMarker(px[i + k])) ok = false;
                    if (!ok || IsMarker(px[i + bs])) continue;
                    int cy = y + bs / 2;
                    if (cy >= H) continue;
                    var sym = new int[36];
                    for (int b = 0; b < 12; b++)
                        for (int ch = 0; ch < 3; ch++)
                        {
                            int v = Sample(px, W, H, x + (b + 1) * bs + bs / 2, cy, bs, ch);
                            sym[b * 3 + ch] = cal != null ? cal.Symbol(ch, v) : Math.Min(3, (v + 42) / 85);
                        }
                    var nib = new int[18];
                    for (int k = 0; k < 18; k++) nib[k] = sym[k * 2] * 4 + sym[k * 2 + 1];
                    int sum = 0;
                    for (int k = 0; k < 16; k++) sum += nib[k];
                    if (sum % 256 != nib[16] * 16 + nib[17]) continue;
                    int p = 0;
                    long id = Read(nib, ref p, 8);
                    int w = (int)Read(nib, ref p, 4), h = (int)Read(nib, ref p, 4);
                    int top = y + bs;
                    if (w <= 0 || h <= 0 || x + w > W || top + h > H) continue;
                    var name = NameForId(id);
                    using (var crop = new Bitmap(w, h, PixelFormat.Format32bppArgb))
                    {
                        using (var gc = Graphics.FromImage(crop))
                        {
                            gc.CompositingMode = System.Drawing.Drawing2D.CompositingMode.SourceCopy;
                            gc.DrawImage(page, new Rectangle(0, 0, w, h), new Rectangle(x, top, w, h), GraphicsUnit.Pixel);
                        }
                        if (name.StartsWith("map-") || name.StartsWith("om-")) ApplyLut(crop, mapLut);
                        else if (name.StartsWith("model-")) { ApplyLut(crop, mapLut); BlackToTransparent(crop); }
                        else if (lut != null) ApplyLut(crop, lut);
                        var file = Path.Combine(outDir, name + ".png");
                        var tmp = file + ".tmp";
                        crop.Save(tmp, ImageFormat.Png);
                        if (File.Exists(file)) File.Delete(file);
                        File.Move(tmp, file);
                    }
                    names.Add(name);
                    x += stripW;
                }
            }
            return names;
        }

        // Schwarzer Hintergrund des Charakterbilds -> durchsichtig (weicher Übergang an den Kanten)
        static void BlackToTransparent(Bitmap bmp)
        {
            var rect = new Rectangle(0, 0, bmp.Width, bmp.Height);
            var data = bmp.LockBits(rect, ImageLockMode.ReadWrite, PixelFormat.Format32bppArgb);
            try
            {
                var row = new byte[bmp.Width * 4];
                for (int y = 0; y < bmp.Height; y++)
                {
                    var ptr = new IntPtr(data.Scan0.ToInt64() + (long)y * data.Stride);
                    Marshal.Copy(ptr, row, 0, row.Length);
                    for (int x = 0; x < row.Length; x += 4)
                    {
                        int m = Math.Max(row[x], Math.Max(row[x + 1], row[x + 2]));
                        row[x + 3] = (byte)(m <= 6 ? 0 : (m >= 30 ? 255 : (m - 6) * 255 / 24));
                    }
                    Marshal.Copy(row, 0, ptr, row.Length);
                }
            }
            finally { bmp.UnlockBits(data); }
        }

        static void ApplyLut(Bitmap bmp, byte[][] lut)
        {
            var rect = new Rectangle(0, 0, bmp.Width, bmp.Height);
            var data = bmp.LockBits(rect, ImageLockMode.ReadWrite, PixelFormat.Format32bppArgb);
            try
            {
                var row = new byte[bmp.Width * 4];
                for (int y = 0; y < bmp.Height; y++)
                {
                    var ptr = new IntPtr(data.Scan0.ToInt64() + (long)y * data.Stride);
                    Marshal.Copy(ptr, row, 0, row.Length);
                    for (int x = 0; x < row.Length; x += 4)
                    {
                        row[x] = lut[2][row[x]];         // B
                        row[x + 1] = lut[1][row[x + 1]]; // G
                        row[x + 2] = lut[0][row[x + 2]]; // R
                    }
                    Marshal.Copy(row, 0, ptr, row.Length);
                }
            }
            finally { bmp.UnlockBits(data); }
        }

        /// <summary>Holt einen Lua-String (AscandirXEW_JSON = "...") aus der SavedVariables-Datei.</summary>
        public static string ExtractLuaString(string path, string varName)
        {
            byte[] bytes;
            using (var fs = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
            using (var ms = new MemoryStream()) { fs.CopyTo(ms); bytes = ms.ToArray(); }
            var key = Encoding.ASCII.GetBytes(varName);
            int start = -1;
            for (int i = 0; i + key.Length < bytes.Length; i++)
            {
                bool match = true;
                for (int k = 0; k < key.Length; k++) if (bytes[i + k] != key[k]) { match = false; break; }
                if (!match || (i > 0 && bytes[i - 1] != '\n' && bytes[i - 1] != '\r')) continue;
                int j = i + key.Length;
                while (j < bytes.Length && (bytes[j] == ' ' || bytes[j] == '\t')) j++;
                if (j >= bytes.Length || bytes[j] != '=') continue;
                j++;
                while (j < bytes.Length && (bytes[j] == ' ' || bytes[j] == '\t')) j++;
                if (j < bytes.Length && bytes[j] == '"') { start = j + 1; break; }
            }
            if (start < 0) return null;
            var o = new List<byte>(bytes.Length - start);
            int pos = start;
            while (pos < bytes.Length)
            {
                byte c = bytes[pos];
                if (c == '"') break;
                if (c != '\\') { o.Add(c); pos++; continue; }
                if (++pos >= bytes.Length) break;
                byte e = bytes[pos];
                switch ((char)e)
                {
                    case 'n': o.Add(10); pos++; break;
                    case 't': o.Add(9); pos++; break;
                    case 'r': o.Add(13); pos++; break;
                    case 'a': o.Add(7); pos++; break;
                    case 'b': o.Add(8); pos++; break;
                    case 'f': o.Add(12); pos++; break;
                    case 'v': o.Add(11); pos++; break;
                    case '\n': o.Add(10); pos++; if (pos < bytes.Length && bytes[pos] == '\r') pos++; break;
                    case '\r': o.Add(10); pos++; if (pos < bytes.Length && bytes[pos] == '\n') pos++; break;
                    default:
                        if (e >= '0' && e <= '9')
                        {
                            int v = 0, cnt = 0;
                            while (cnt < 3 && pos < bytes.Length && bytes[pos] >= '0' && bytes[pos] <= '9') { v = v * 10 + (bytes[pos] - '0'); pos++; cnt++; }
                            o.Add((byte)(v & 255));
                        }
                        else { o.Add(e); pos++; }
                        break;
                }
            }
            return Encoding.UTF8.GetString(o.ToArray());
        }
    }
}
