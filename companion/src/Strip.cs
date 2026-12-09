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
        public const int DataBlocks = 59;           // 177 Nibbles
        public const int Records = 8;
        public const int Width = 8 * (DataBlocks + 2) + 16;   // reicht bis Blockgröße 8
        public const long IdMap = 0xE0000000L, IdPortrait = 0xF1000000L, IdTalentBg = 0xF2000000L;

        public class Record { public int Kind, Sub, Slot, Extra; public long Value; }
        public class Frame { public LiveCore Core; public List<Record> Records = new List<Record>(); }

        static int Nib(int c) { int v = (c + 8) / 17; return v < 0 ? 0 : (v > 15 ? 15 : v); }
        static bool IsMagenta(int argb) { int r = (argb >> 16) & 255, g = (argb >> 8) & 255, b = argb & 255; return r > 230 && g < 25 && b > 230; }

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

        public static Frame Decode(Bitmap bmp, int w, int h)
        {
            if (h < 2 || w < 8) return null;
            var px = Pixels(bmp, w, h);
            int row = 1;
            if (!IsMagenta(px[row * w + 1])) return null;
            int bs = 0;
            for (int x = 1; x < w; x++) if (!IsMagenta(px[row * w + x])) { bs = x; break; }
            if (bs < 2 || bs > 8 || (DataBlocks + 2) * bs > w) return null;
            int cy = Math.Min(bs / 2, h - 1);
            int g = px[cy * w + bs + bs / 2];
            if (Nib((g >> 16) & 255) != 0 || Nib((g >> 8) & 255) != 15 || Nib(g & 255) != 0) return null;
            var nib = new int[DataBlocks * 3];
            for (int b = 0; b < DataBlocks; b++)
            {
                int c = px[cy * w + (b + 2) * bs + bs / 2];
                nib[b * 3] = Nib((c >> 16) & 255); nib[b * 3 + 1] = Nib((c >> 8) & 255); nib[b * 3 + 2] = Nib(c & 255);
            }
            int n = nib.Length, sum = 0;
            for (int i = 0; i < n - 2; i++) sum += nib[i];
            if (sum % 256 != nib[n - 2] * 16 + nib[n - 1]) return null;
            int p = 0;
            if (Read(nib, ref p, 1) != 3) return null;   // Formatversion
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
            var f = new Frame { Core = core };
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
            if (id >= IdTalentBg) { long r = id - IdTalentBg; return "talentbg-" + (r / 16) + "-" + (r % 16); }
            if (id >= IdPortrait) return "portrait";
            if (id >= IdMap) return "map-" + (id - IdMap);
            return "file-" + id;
        }

        /// <summary>Sucht auf einer übertragenen Seite alle Bilder samt Farbcode und speichert sie als PNG.</summary>
        public static List<string> ExtractCells(Bitmap page, int bs, string outDir)
        {
            var names = new List<string>();
            int W = page.Width, H = page.Height;
            var px = Pixels(page, W, H);
            int stripW = 7 * bs;
            for (int y = 1; y + bs <= H; y++)
            {
                for (int x = 1; x + stripW <= W; x++)
                {
                    int i = y * W + x;
                    if (!IsMagenta(px[i]) || IsMagenta(px[i - 1]) || IsMagenta(px[i - W])) continue;
                    bool ok = true;
                    for (int k = 0; k < bs && ok; k++) if (!IsMagenta(px[i + k])) ok = false;
                    if (!ok || IsMagenta(px[i + bs])) continue;
                    int cy = y + bs / 2;
                    if (cy >= H) continue;
                    var nib = new int[18];
                    for (int b = 0; b < 6; b++)
                    {
                        int c = px[cy * W + x + (b + 1) * bs + bs / 2];
                        nib[b * 3] = Nib((c >> 16) & 255); nib[b * 3 + 1] = Nib((c >> 8) & 255); nib[b * 3 + 2] = Nib(c & 255);
                    }
                    int sum = 0;
                    for (int k = 0; k < 16; k++) sum += nib[k];
                    if (sum % 256 != nib[16] * 16 + nib[17]) continue;
                    int p = 0;
                    long id = Read(nib, ref p, 8);
                    int w = (int)Read(nib, ref p, 4), h = (int)Read(nib, ref p, 4);
                    int top = y + bs;
                    if (w <= 0 || h <= 0 || x + w > W || top + h > H) continue;
                    var name = NameForId(id);
                    using (var crop = page.Clone(new Rectangle(x, top, w, h), PixelFormat.Format32bppArgb))
                    {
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
