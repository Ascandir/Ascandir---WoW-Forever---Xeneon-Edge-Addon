// Ascandir Xeneon Edge – Begleit-App: Start und Symbol im Infobereich der Taskleiste
using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

[assembly: AssemblyTitle("Ascandir Xeneon Edge")]
[assembly: AssemblyDescription("Begleit-App für das WoW-Forever-Widget auf der Corsair Xeneon Edge")]
[assembly: AssemblyCompany("Ascandir")]
[assembly: AssemblyProduct("Ascandir Xeneon Edge")]
[assembly: AssemblyCopyright("Ascandir")]
[assembly: AssemblyVersion("3.2.0.0")]
[assembly: AssemblyFileVersion("3.2.0.0")]

namespace Ascandir.XeneonEdge
{
    static class Program
    {
        public const string Name = "Ascandir Xeneon Edge";
        const string RunKey = @"Software\Microsoft\Windows\CurrentVersion\Run";

        [STAThread]
        static void Main(string[] args)
        {
            bool created;
            using (var mutex = new Mutex(true, "Ascandir.XeneonEdge.Companion", out created))
            {
                if (!created) return; // läuft schon
                Native.SetProcessDPIAware();
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                var core = new Core();
                var web = new Web(core);
                bool webOk = web.Start();
                core.Start();
                Application.Run(new Tray(core, web, webOk, Array.IndexOf(args, "--autostart") < 0));
                core.Stop();
                web.Stop();
            }
        }

        public static bool Autostart
        {
            get
            {
                using (var k = Registry.CurrentUser.OpenSubKey(RunKey)) return k != null && k.GetValue(Name) != null;
            }
            set
            {
                using (var k = Registry.CurrentUser.CreateSubKey(RunKey))
                {
                    if (value) k.SetValue(Name, "\"" + Application.ExecutablePath + "\" --autostart");
                    else k.DeleteValue(Name, false);
                }
            }
        }
    }

    class Tray : ApplicationContext
    {
        readonly Core core;
        readonly NotifyIcon icon;
        readonly ToolStripMenuItem stWow, stLive, stData, stLog, autostart;

        public Tray(Core core, Web web, bool webOk, bool greet)
        {
            this.core = core;
            var menu = new ContextMenuStrip();
            var title = new ToolStripMenuItem(Program.Name) { Enabled = false, Font = new Font(SystemFonts.MenuFont, FontStyle.Bold) };
            stWow = new ToolStripMenuItem("") { Enabled = false };
            stLive = new ToolStripMenuItem("") { Enabled = false };
            stData = new ToolStripMenuItem("") { Enabled = false };
            stLog = new ToolStripMenuItem("") { Enabled = false };
            autostart = new ToolStripMenuItem("Mit Windows starten") { CheckOnClick = true };
            autostart.Click += (s, e) => { try { Program.Autostart = autostart.Checked; } catch { } };
            menu.Items.AddRange(new ToolStripItem[] {
                title, stWow, stLive, stData, stLog, new ToolStripSeparator(),
                new ToolStripMenuItem("Widget-Vorschau im Browser", null, (s, e) => Open("http://localhost:" + Web.Port + "/widget/charakter/index.html")),
                new ToolStripMenuItem("WoW-Ordner wählen …", null, (s, e) => ChooseWow()),
                new ToolStripMenuItem("Kartenordner öffnen", null, (s, e) => Open(core.MapDir)),
                new ToolStripMenuItem("Protokoll öffnen", null, (s, e) => { if (File.Exists(core.LogFile)) Open(core.LogFile); }),
                new ToolStripMenuItem("Diagnose erstellen", null, (s, e) => { try { Open(core.Diagnose()); } catch (Exception ex) { MessageBox.Show(ex.Message, Program.Name); } }),
                autostart, new ToolStripSeparator(),
                new ToolStripMenuItem("Beenden", null, (s, e) => { icon.Visible = false; ExitThread(); })
            });
            menu.Opening += (s, e) => UpdateStatus();
            Icon appIcon = null;
            try { appIcon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { }
            icon = new NotifyIcon { Icon = appIcon ?? SystemIcons.Application, Text = Program.Name, ContextMenuStrip = menu, Visible = true };
            icon.DoubleClick += (s, e) => Open("http://localhost:" + Web.Port + "/widget/charakter/index.html");
            if (!webOk)
                icon.ShowBalloonTip(8000, Program.Name, "Port " + Web.Port + " ist belegt. Läuft die App schon? (" + web.Error + ")", ToolTipIcon.Error);
            else if (greet)
                icon.ShowBalloonTip(4000, Program.Name, "Läuft im Hintergrund. Rechtsklick auf das Symbol für Optionen.", ToolTipIcon.Info);
        }

        void UpdateStatus()
        {
            stWow.Text = core.WowRunning ? "WoW: läuft" : "WoW: nicht gestartet";
            stLive.Text = core.StripVisible ? "Live-Signal: empfangen (" + core.CaptureMode + ")" : "Live-Signal: –";
            stData.Text = core.SnapshotJson != null
                ? "Addon-Daten: " + new DateTime(1970, 1, 1).AddSeconds(core.SnapshotTime).ToLocalTime().ToString("dd.MM. HH:mm")
                : (core.ForeverDir == null ? "WoW-Ordner nicht gefunden" : "Addon-Daten: noch keine");
            stLog.Text = (DateTime.UtcNow - core.LastLogLine).TotalSeconds < 20 ? "Kampflog: aktiv" : "Kampflog: –";
            try { autostart.Checked = Program.Autostart; } catch { }
        }

        void ChooseWow()
        {
            using (var dlg = new FolderBrowserDialog { Description = "Ordner \"_forever_\" in deinem World-of-Warcraft-Ordner wählen", ShowNewFolderButton = false })
            {
                if (core.ForeverDir != null) dlg.SelectedPath = core.ForeverDir;
                if (dlg.ShowDialog() == DialogResult.OK) core.SetWowPath(dlg.SelectedPath);
            }
        }

        static void Open(string target)
        {
            try { Process.Start(new ProcessStartInfo(target) { UseShellExecute = true }); } catch { }
        }
    }
}
