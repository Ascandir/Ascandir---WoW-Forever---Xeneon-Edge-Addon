// Ascandir Xeneon Edge – Begleit-App: lokaler Webserver für die Widgets und Wowhead-Zwischenspeicher
using System;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Xml;

namespace Ascandir.XeneonEdge
{
    public class Web
    {
        public const int Port = 47800;
        readonly Core core;
        readonly HttpListener listener = new HttpListener();
        readonly string widgetDir, iconDir, itemDir, zamDir;
        readonly Dictionary<string, DateTime> failedUntil = new Dictionary<string, DateTime>();
        readonly Dictionary<int, string> itemMem = new Dictionary<int, string>();
        public string Error;

        public Web(Core core)
        {
            this.core = core;
            widgetDir = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "widget");
            iconDir = Path.Combine(core.CacheDir, "icons");
            itemDir = Path.Combine(core.CacheDir, "items");
            zamDir = Path.Combine(core.CacheDir, "modelviewer");
            Directory.CreateDirectory(iconDir);
            Directory.CreateDirectory(itemDir);
            Directory.CreateDirectory(zamDir);
            ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12;
            ServicePointManager.DefaultConnectionLimit = 8;
        }

        public bool Start()
        {
            try
            {
                listener.Prefixes.Add("http://localhost:" + Port + "/");
                listener.Start();
                listener.BeginGetContext(OnContext, null);
                return true;
            }
            catch (Exception e)
            {
                Error = e.Message;
                core.Log("Webserver startet nicht: " + e.Message);
                return false;
            }
        }

        public void Stop() { try { listener.Stop(); listener.Close(); } catch { } }

        void OnContext(IAsyncResult ar)
        {
            HttpListenerContext ctx = null;
            try { ctx = listener.EndGetContext(ar); } catch { return; }
            try { listener.BeginGetContext(OnContext, null); } catch { }
            try { Handle(ctx); }
            catch (Exception e)
            {
                core.Log("Anfrage-Fehler " + ctx.Request.Url.AbsolutePath + ": " + e.Message);
                try { ctx.Response.StatusCode = 500; ctx.Response.Close(); } catch { }
            }
        }

        // ------------------------------------------------------------ Antworten
        static void Send(HttpListenerContext ctx, byte[] body, string type, int status = 200, string cache = "no-store")
        {
            var res = ctx.Response;
            try
            {
                res.StatusCode = status;
                res.ContentType = type;
                res.Headers["Access-Control-Allow-Origin"] = "*";
                res.Headers["Access-Control-Allow-Headers"] = "Content-Type";
                res.Headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS";
                res.Headers["Cache-Control"] = cache;
                res.ContentLength64 = body.Length;
                if (body.Length > 0) res.OutputStream.Write(body, 0, body.Length);
            }
            catch { }
            finally { try { res.OutputStream.Close(); } catch { } }
        }
        static void Text(HttpListenerContext ctx, string text, string type = "application/json; charset=utf-8", int status = 200)
        { Send(ctx, Encoding.UTF8.GetBytes(text), type, status); }
        static void NotFound(HttpListenerContext ctx) { Text(ctx, "{\"error\":\"not found\"}", "application/json", 404); }

        static readonly Dictionary<string, string> Mime = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
        {
            {".html","text/html; charset=utf-8"},{".js","application/javascript; charset=utf-8"},{".css","text/css; charset=utf-8"},
            {".json","application/json; charset=utf-8"},{".png","image/png"},{".jpg","image/jpeg"},{".webp","image/webp"},
            {".svg","image/svg+xml"},{".gif","image/gif"},{".ico","image/x-icon"}
        };
        static void FileOut(HttpListenerContext ctx, string path, string cache)
        {
            if (path == null || !File.Exists(path)) { NotFound(ctx); return; }
            string type;
            if (!Mime.TryGetValue(Path.GetExtension(path), out type)) type = "application/octet-stream";
            Send(ctx, File.ReadAllBytes(path), type, 200, cache);
        }

        void Handle(HttpListenerContext ctx)
        {
            var req = ctx.Request;
            var path = Uri.UnescapeDataString(req.Url.AbsolutePath);
            if (req.HttpMethod == "OPTIONS") { Send(ctx, new byte[0], "text/plain", 204); return; }
            Match m;
            if (path == "/live") { Text(ctx, LiveJson(req.QueryString["v"])); return; }
            if (path == "/snapshot")
            {
                long since; long.TryParse(req.QueryString["since"], out since);
                if (core.SnapshotJson != null && since == core.SnapshotTime) Text(ctx, "{\"same\":true,\"time\":" + core.SnapshotTime + "}");
                else if (core.SnapshotJson != null) Text(ctx, "{\"time\":" + core.SnapshotTime + ",\"data\":" + core.SnapshotJson + "}");
                else Text(ctx, "{\"time\":0,\"data\":null}");
                return;
            }
            if (path == "/combatlog")
            {
                long after; if (!long.TryParse(req.QueryString["after"], out after)) after = -1;
                long next; bool reset;
                var lines = core.CombatLogSince(after, out next, out reset);
                var sb = new StringBuilder("{\"next\":").Append(next).Append(",\"reset\":").Append(reset ? "true" : "false").Append(",\"lines\":[");
                for (int i = 0; i < lines.Count; i++) { if (i > 0) sb.Append(','); sb.Append(Json.Str(lines[i])); }
                sb.Append("]}");
                Text(ctx, sb.ToString());
                return;
            }
            if (path == "/images")
            {
                var sb = new StringBuilder("{");
                bool first = true;
                foreach (var f in Directory.GetFiles(core.MapDir, "*.png"))
                {
                    if (!first) sb.Append(','); first = false;
                    sb.Append(Json.Str(Path.GetFileNameWithoutExtension(f))).Append(':')
                      .Append((long)(File.GetLastWriteTimeUtc(f) - new DateTime(1970, 1, 1)).TotalSeconds);
                }
                Text(ctx, sb.Append('}').ToString());
                return;
            }
            if ((m = Regex.Match(path, @"^/img/([A-Za-z0-9\-]+)\.png$")).Success) { FileOut(ctx, Path.Combine(core.MapDir, m.Groups[1].Value + ".png"), "no-cache"); return; }
            if ((m = Regex.Match(path, @"^/item/(\d+)$")).Success)
            {
                var j = ItemInfo(int.Parse(m.Groups[1].Value), req.QueryString["model"] == "1");
                if (j != null) Text(ctx, j); else NotFound(ctx);
                return;
            }
            if ((m = Regex.Match(path, @"^/icon/(\d+)$")).Success) { FileOut(ctx, ItemIcon(int.Parse(m.Groups[1].Value)), "max-age=604800"); return; }
            if ((m = Regex.Match(path, @"^/zamicon/([a-z0-9_\-]+)$")).Success) { FileOut(ctx, NamedIcon(m.Groups[1].Value), "max-age=604800"); return; }
            if ((m = Regex.Match(path, @"^/quest/(\d+)$")).Success)
            {
                var j = QuestInfo(int.Parse(m.Groups[1].Value));
                if (j != null) Text(ctx, j); else NotFound(ctx);
                return;
            }
            if (path.StartsWith("/modelviewer/")) { FileOut(ctx, Zam(path.Substring(13)), "max-age=604800"); return; }
            if (path == "/appearance")
            {
                if (req.HttpMethod == "POST")
                {
                    string body; using (var r = new StreamReader(req.InputStream, Encoding.UTF8)) body = r.ReadToEnd();
                    var d = Json.Parse(body) as Dictionary<string, object>;
                    if (d != null && d.ContainsKey("key") && d["key"] is string)
                    {
                        lock (core.Config) { core.Config.Appearance[(string)d["key"]] = d.ContainsKey("value") ? d["value"] : null; core.Config.Save(); }
                        Text(ctx, "{\"ok\":true}");
                    }
                    else Text(ctx, "{\"ok\":false}", "application/json", 400);
                }
                else lock (core.Config) Text(ctx, Json.Serialize(core.Config.Appearance));
                return;
            }
            if (path == "/" || path == "/widget" || path == "/widget/") { ctx.Response.Redirect("/widget/wow/index.html"); ctx.Response.Close(); return; }
            if (path.StartsWith("/widget/"))
            {
                var rel = path.Substring(8).Replace("..", "").Replace('/', Path.DirectorySeparatorChar);
                FileOut(ctx, Path.Combine(widgetDir, rel), "no-cache");
                return;
            }
            if (path == "/health") { Text(ctx, "{\"ok\":true,\"app\":\"Ascandir Xeneon Edge\"}"); return; }
            NotFound(ctx);
        }

        // ------------------------------------------------------------ Live-Daten als JSON
        string LiveJson(string clientVersion)
        {
            var s = core.State;
            lock (s)
            {
                if (clientVersion != null && clientVersion == s.Version.ToString() && (DateTime.UtcNow - s.CoreTime).TotalSeconds < 4)
                    return "{\"same\":true,\"v\":" + s.Version + "}";
                var sb = new StringBuilder(8192);
                double age = s.CoreTime == DateTime.MinValue ? 1e9 : (DateTime.UtcNow - s.CoreTime).TotalMilliseconds;
                bool fresh = age < 4000;
                sb.Append("{\"ok\":true,\"v\":").Append(s.Version)
                  .Append(",\"wow\":").Append(core.WowRunning ? "true" : "false")
                  .Append(",\"strip\":").Append(core.StripVisible ? "true" : "false")
                  .Append(",\"age\":").Append((long)Math.Min(age, 1e9))
                  .Append(",\"snapshotTime\":").Append(core.SnapshotTime)
                  .Append(",\"addonData\":").Append(core.SnapshotJson != null ? "true" : "false")
                  .Append(",\"combatLog\":").Append((DateTime.UtcNow - core.LastLogLine).TotalSeconds < 20 ? "true" : "false");
                var c = s.Core;
                if (fresh)
                {
                    sb.Append(",\"live\":{\"combat\":").Append((c.Flags & 1) != 0 ? "true" : "false")
                      .Append(",\"dead\":").Append((c.Flags & 2) != 0 ? "true" : "false")
                      .Append(",\"map\":").Append(c.Map == 65535 ? "null" : c.Map.ToString())
                      .Append(",\"x\":").Append(c.X == 65535 ? "null" : Json.Num(c.X / 65534.0))
                      .Append(",\"y\":").Append(c.Y == 65535 ? "null" : Json.Num(c.Y / 65534.0))
                      .Append(",\"facing\":").Append(c.Facing == 4095 ? "null" : Json.Num(c.Facing / 4094.0 * 2 * Math.PI))
                      .Append(",\"level\":").Append(c.Level)
                      .Append(",\"xp\":").Append(c.Xp == 4095 ? "null" : Json.Num(c.Xp / 1000.0))
                      .Append(",\"hp\":").Append(c.Hp == 255 ? "null" : c.Hp.ToString())
                      .Append(",\"power\":").Append(c.Power == 255 ? "null" : c.Power.ToString())
                      .Append(",\"money\":").Append(c.Money).Append('}');
                }
                else sb.Append(",\"live\":null");
                sb.Append(",\"ident\":{\"race\":").Append(s.Race).Append(",\"class\":").Append(s.Class).Append(",\"sex\":").Append(s.Sex).Append('}');
                sb.Append(",\"stats\":{");
                bool first = true;
                for (int i = 1; i < s.Stats.Length; i++)
                {
                    if (!s.StatKnown[i]) continue;
                    if (!first) sb.Append(','); first = false;
                    sb.Append('"').Append(i).Append("\":").Append(s.Stats[i]);
                }
                sb.Append("},\"equip\":{");
                first = true;
                for (int i = 1; i < s.Equip.Length; i++)
                {
                    var it = s.Equip[i];
                    if (!first) sb.Append(','); first = false;
                    sb.Append('"').Append(i).Append("\":");
                    if (it == null) sb.Append("null");
                    else sb.Append("{\"id\":").Append(it.Id).Append(",\"q\":").Append(it.Q).Append(",\"dur\":").Append(s.Durability[i]).Append('}');
                }
                sb.Append("},\"bags\":[");
                first = true;
                for (int b = 0; b < s.Bags.Length; b++)
                {
                    var bag = s.Bags[b];
                    if (!bag.Known) continue;
                    if (!first) sb.Append(','); first = false;
                    sb.Append("{\"bag\":").Append(b).Append(",\"size\":").Append(bag.Size).Append(",\"item\":").Append(bag.BagItem).Append(",\"slots\":[");
                    for (int i = 1; i <= bag.Size && i < bag.Slots.Length; i++)
                    {
                        if (i > 1) sb.Append(',');
                        var it = bag.Slots[i];
                        if (it == null) sb.Append("null");
                        else sb.Append('[').Append(it.Id).Append(',').Append(it.Q).Append(',').Append(it.Count).Append(']');
                    }
                    sb.Append("]}");
                }
                sb.Append("],\"rep\":{");
                first = true;
                foreach (var kv in s.Rep)
                {
                    if (!first) sb.Append(','); first = false;
                    sb.Append('"').Append(kv.Key).Append("\":[").Append(kv.Value[0]).Append(',').Append(kv.Value[1]).Append(']');
                }
                sb.Append("},\"skills\":{");
                first = true;
                foreach (var kv in s.Skills)
                {
                    if (!first) sb.Append(','); first = false;
                    sb.Append('"').Append(kv.Key).Append("\":[").Append(kv.Value[0]).Append(',').Append(kv.Value[1]).Append(',').Append(kv.Value[2]).Append(']');
                }
                sb.Append("},\"bounds\":{");
                first = true;
                foreach (var kv in s.Bounds)
                {
                    var b = kv.Value;
                    if (b[1] == int.MinValue || b[2] == int.MinValue || b[3] == int.MinValue || b[4] == int.MinValue) continue;
                    if (!first) sb.Append(','); first = false;
                    sb.Append('"').Append(kv.Key).Append("\":[").Append(b[0]).Append(',').Append(b[1]).Append(',').Append(b[2]).Append(',').Append(b[3]).Append(',').Append(b[4]).Append(']');
                }
                sb.Append("},\"om\":{\"ratio\":").Append(Json.Num(s.OmRatio));
                foreach (var part in new[] { "tiles", "zones" })
                {
                    sb.Append(",\"").Append(part).Append("\":{");
                    first = true;
                    foreach (var kv in part == "tiles" ? s.OmTiles : s.OmZones)
                    {
                        var a = kv.Value;
                        if (double.IsNaN(a[0]) || double.IsNaN(a[1]) || double.IsNaN(a[2]) || double.IsNaN(a[3])) continue;
                        if (!first) sb.Append(','); first = false;
                        sb.Append('"').Append(kv.Key).Append("\":[").Append(Json.Num(a[0])).Append(',').Append(Json.Num(a[1])).Append(',').Append(Json.Num(a[2])).Append(',').Append(Json.Num(a[3])).Append(']');
                    }
                    sb.Append('}');
                }
                sb.Append("},\"quests\":[");
                first = true;
                for (int i = 1; i < s.Quests.Length; i++)
                {
                    var q = s.Quests[i];
                    if (q == null) continue;
                    if (!first) sb.Append(','); first = false;
                    int nObj = (int)(q[1] / 16);
                    sb.Append("{\"slot\":").Append(i).Append(",\"id\":").Append(q[0]).Append(",\"flags\":").Append(q[1] % 16).Append(",\"obj\":[");
                    for (int o = 0; o < nObj && o < 15; o++)
                    {
                        if (o > 0) sb.Append(',');
                        int k = 2 + o * 3;
                        sb.Append('[').Append(q[k]).Append(',').Append(q[k + 1]).Append(',').Append(q[k + 2]).Append(']');
                    }
                    sb.Append("]}");
                }
                sb.Append("]}");
                return sb.ToString();
            }
        }

        // ------------------------------------------------------------ Wowhead
        bool Failed(string key)
        {
            lock (failedUntil) { DateTime t; return failedUntil.TryGetValue(key, out t) && t > DateTime.UtcNow; }
        }
        void MarkFailed(string key, int minutes) { lock (failedUntil) failedUntil[key] = DateTime.UtcNow.AddMinutes(minutes); }

        static string Download(string url)
        {
            var r = (HttpWebRequest)WebRequest.Create(url);
            r.UserAgent = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AscandirXeneonEdge/3.0";
            r.Timeout = 8000;
            r.AutomaticDecompression = DecompressionMethods.GZip | DecompressionMethods.Deflate;
            using (var resp = (HttpWebResponse)r.GetResponse())
            using (var sr = new StreamReader(resp.GetResponseStream(), Encoding.UTF8)) return sr.ReadToEnd();
        }
        static void DownloadFile(string url, string file)
        {
            var r = (HttpWebRequest)WebRequest.Create(url);
            r.UserAgent = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AscandirXeneonEdge/3.0";
            r.Timeout = 15000;
            Directory.CreateDirectory(Path.GetDirectoryName(file));
            var tmp = file + ".part";
            using (var resp = r.GetResponse())
            using (var s = resp.GetResponseStream())
            using (var f = File.Create(tmp)) s.CopyTo(f);
            if (File.Exists(file)) File.Delete(file);
            File.Move(tmp, file);
        }

        static readonly Regex IlvlRe = new Regex(@"(?:Gegenstandsstufe|Item Level)\s*(?:<!--[^>]*-->)?\s*(\d+)", RegexOptions.IgnoreCase);

        /// <summary>Name, Qualität, Icon, Gegenstandsstufe (und auf Wunsch Anzeige-ID fürs 3D-Modell).</summary>
        public string ItemInfo(int id, bool withModel)
        {
            var file = Path.Combine(itemDir, id + ".json");
            string json = null;
            lock (itemMem) itemMem.TryGetValue(id, out json);
            if (json == null && File.Exists(file)) json = File.ReadAllText(file, Encoding.UTF8);
            Dictionary<string, object> d = json != null ? Json.Parse(json) as Dictionary<string, object> : null;
            bool changed = false;
            if (d == null)
            {
                if (Failed("item" + id)) return null;
                foreach (var env in new[] { "classic/", "" })
                {
                    try
                    {
                        var t = Json.Parse(Download("https://nether.wowhead.com/" + env + "tooltip/item/" + id + "?locale=3")) as Dictionary<string, object>;
                        if (t == null || !t.ContainsKey("name")) continue;
                        d = new Dictionary<string, object> { { "id", id }, { "name", t["name"] } };
                        if (t.ContainsKey("quality")) d["quality"] = t["quality"];
                        if (t.ContainsKey("icon")) d["icon"] = t["icon"];
                        var tip = t.ContainsKey("tooltip") ? t["tooltip"] as string : null;
                        if (tip != null)
                        {
                            var mm = IlvlRe.Match(tip);
                            if (mm.Success) d["ilvl"] = int.Parse(mm.Groups[1].Value);
                            d["tooltip"] = tip;
                        }
                        d["env"] = env == "" ? "live" : "classic";
                        changed = true;
                        break;
                    }
                    catch { }
                }
                if (d == null) { MarkFailed("item" + id, 10); return null; }
            }
            if (withModel && !d.ContainsKey("displayId") && !Failed("model" + id))
            {
                foreach (var env in new[] { "classic/", "" })
                {
                    try
                    {
                        var xml = new XmlDocument();
                        xml.LoadXml(Download("https://www.wowhead.com/" + env + "item=" + id + "&xml"));
                        var icon = xml.SelectSingleNode("/wowhead/item/icon") as XmlElement;
                        if (icon == null) continue;
                        int disp; int.TryParse(icon.GetAttribute("displayId"), out disp);
                        d["displayId"] = disp;
                        var slot = xml.SelectSingleNode("/wowhead/item/inventorySlot") as XmlElement;
                        int inv; if (slot != null && int.TryParse(slot.GetAttribute("id"), out inv)) d["inventorySlot"] = inv;
                        changed = true;
                        break;
                    }
                    catch { }
                }
                if (!d.ContainsKey("displayId")) MarkFailed("model" + id, 30);
            }
            json = Json.Serialize(d);
            lock (itemMem) itemMem[id] = json;
            if (changed) try { File.WriteAllText(file, json, new UTF8Encoding(false)); } catch { }
            return json;
        }

        public string ItemIcon(int id)
        {
            var info = ItemInfo(id, false);
            if (info == null) return null;
            var d = Json.Parse(info) as Dictionary<string, object>;
            var icon = d != null && d.ContainsKey("icon") ? d["icon"] as string : null;
            if (string.IsNullOrEmpty(icon) || !Regex.IsMatch(icon, @"^[A-Za-z0-9_\-]+$")) return null;
            var file = Path.Combine(iconDir, icon.ToLowerInvariant() + ".jpg");
            if (File.Exists(file)) return file;
            if (Failed("icon" + icon)) return null;
            try { DownloadFile("https://wow.zamimg.com/images/wow/icons/large/" + icon.ToLowerInvariant() + ".jpg", file); return file; }
            catch { MarkFailed("icon" + icon, 30); return null; }
        }

        public string NamedIcon(string icon)
        {
            var file = Path.Combine(iconDir, icon + ".jpg");
            if (File.Exists(file)) return file;
            if (Failed("icon" + icon)) return null;
            try { DownloadFile("https://wow.zamimg.com/images/wow/icons/large/" + icon + ".jpg", file); return file; }
            catch { MarkFailed("icon" + icon, 30); return null; }
        }

        public string QuestInfo(int id)
        {
            var file = Path.Combine(itemDir, "q" + id + ".json");
            if (File.Exists(file)) return File.ReadAllText(file, Encoding.UTF8);
            if (Failed("quest" + id)) return null;
            foreach (var env in new[] { "classic/", "" })
            {
                try
                {
                    var t = Json.Parse(Download("https://nether.wowhead.com/" + env + "tooltip/quest/" + id + "?locale=3")) as Dictionary<string, object>;
                    if (t == null || !t.ContainsKey("name")) continue;
                    var json = Json.Serialize(new Dictionary<string, object> { { "id", id }, { "name", t["name"] } });
                    File.WriteAllText(file, json, new UTF8Encoding(false));
                    return json;
                }
                catch { }
            }
            MarkFailed("quest" + id, 10);
            return null;
        }

        string Zam(string rel)
        {
            rel = Regex.Replace(rel, @"\?.*$", "").Replace("..", "");
            if (!Regex.IsMatch(rel, @"^[A-Za-z0-9_\-./]+$")) return null;
            var local = Path.Combine(zamDir, rel.Replace('/', Path.DirectorySeparatorChar));
            if (File.Exists(local)) return local;
            if (Failed("zam" + rel)) return null;
            try { DownloadFile("https://wow.zamimg.com/modelviewer/" + rel, local); return local; }
            catch { MarkFailed("zam" + rel, 30); return null; }
        }
    }
}
