// Ascandir Xeneon Edge – Begleit-App: Einstellungen und kleiner JSON-Helfer
using System;
using System.Collections;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Text;
using System.Web.Script.Serialization;

namespace Ascandir.XeneonEdge
{
    public class Config
    {
        readonly string path;
        public string WowPath = "";
        public Dictionary<string, object> Appearance = new Dictionary<string, object>();

        public Config(string path)
        {
            this.path = path;
            try
            {
                if (!File.Exists(path)) return;
                var d = Json.Parse(File.ReadAllText(path, Encoding.UTF8)) as Dictionary<string, object>;
                if (d == null) return;
                object v;
                if (d.TryGetValue("wowPath", out v) && v is string) WowPath = (string)v;
                if (d.TryGetValue("appearance", out v) && v is Dictionary<string, object>) Appearance = (Dictionary<string, object>)v;
            }
            catch { }
        }

        public void Save()
        {
            try
            {
                var d = new Dictionary<string, object> { { "wowPath", WowPath }, { "appearance", Appearance } };
                File.WriteAllText(path, Json.Serialize(d), new UTF8Encoding(false));
            }
            catch { }
        }
    }

    public static class Json
    {
        static readonly JavaScriptSerializer js = new JavaScriptSerializer { MaxJsonLength = int.MaxValue };
        public static object Parse(string s) { return js.DeserializeObject(s); }
        public static string Serialize(object o) { return js.Serialize(o); }

        public static string Str(string s)
        {
            if (s == null) return "null";
            var sb = new StringBuilder(s.Length + 2);
            sb.Append('"');
            foreach (char c in s)
            {
                switch (c)
                {
                    case '"': sb.Append("\\\""); break;
                    case '\\': sb.Append("\\\\"); break;
                    case '\n': sb.Append("\\n"); break;
                    case '\r': sb.Append("\\r"); break;
                    case '\t': sb.Append("\\t"); break;
                    default:
                        if (c < 32) sb.Append("\\u").Append(((int)c).ToString("x4")); else sb.Append(c);
                        break;
                }
            }
            sb.Append('"');
            return sb.ToString();
        }

        public static string Num(double v) { return v.ToString("0.#####", CultureInfo.InvariantCulture); }
    }
}
