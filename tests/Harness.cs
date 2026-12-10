// Testprogramm: echte Begleit-App-Logik ohne WoW. Speist gerenderte Streifen ein und startet den Webserver.
using System;
using System.Drawing;
using System.IO;
using System.Threading;
namespace Ascandir.XeneonEdge
{
    static class Harness
    {
        static void Main(string[] a)
        {
            var core = new Core();
            core.Config.WowPath = a[0];
            core.Locate();
            core.LoadSnapshot();
            var web = new Web(core);
            if (!web.Start()) { Console.WriteLine("WEB FAIL " + web.Error); return; }
            var frames = Directory.GetFiles(a[1], "strip*.png");
            Array.Sort(frames);
            int ok = 0;
            Strip.Calibration cal = null;
            foreach (var f in frames) using (var b = new Bitmap(f)) { var fr = core.ProcessStrip(b, b.Width, b.Height); if (fr != null) { ok++; cal = fr.Cal; } }
            core.TailCombatLog();
            Console.WriteLine("FRAMES " + ok + "/" + frames.Length + " SNAPSHOT " + (core.SnapshotJson != null) + " DIR " + core.ForeverDir);
            // Bildübertragungsseite (Karte) wie im Spiel ausschneiden
            if (a.Length > 2 && Directory.Exists(a[2]))
            {
                var all = new System.Collections.Generic.List<string>();
                var pages = Directory.GetFiles(a[2], "*.png"); Array.Sort(pages);
                foreach (var pf in pages) using (var page = new Bitmap(pf)) all.AddRange(Strip.ExtractCells(page, 4, cal, core.MapDir));
                Console.WriteLine("CELLS " + string.Join(",", all));
            }
            Console.Out.Flush();
            // wie im Spiel: der Streifen kommt laufend, damit die Position "frisch" bleibt
            var last = frames[frames.Length - 1];
            while (true)
            {
                Thread.Sleep(500); core.TailCombatLog();
                using (var b = new Bitmap(last)) core.ProcessStrip(b, b.Width, b.Height);
            }
        }
    }
}
