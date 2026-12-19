// x64 per-user installer for hosts where the 32-bit NSIS compiler cannot start.
// Compiled twice, so the installed uninstaller contains no application payload.
using System;
using System.IO;
using System.Drawing;
using System.Reflection;
using System.Windows.Forms;
using Microsoft.Win32;

static class ForgeSetup {
    const string Product = "NWN2 EE DM Forge";
    const string Program = "NWN2_EE_DM_Forge.exe";
    const string RemoveProgram = "Uninstall.exe";
    const string Config = @"Software\NWN2 EE DM Forge";
    const string Registration = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\NWN2_EE_DM_Forge";
    static readonly string Menu = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), Product);
    static readonly string DesktopLink = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), Product + ".lnk");
    static readonly string StartLink = Path.Combine(Menu, Product + ".lnk");
    static readonly string RemoveLink = Path.Combine(Menu, "Uninstall " + Product + ".lnk");
    static string InstallFolder() {
        string defaultPath = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", Product);
        using (var key = Registry.CurrentUser.OpenSubKey(Config))
            return key == null ? defaultPath : (key.GetValue("InstallDir") as string ?? defaultPath);
    }

    [STAThread]
    static int Main() {
        Application.EnableVisualStyles();
        try {
            string folder = Path.GetFullPath(InstallFolder()).TrimEnd('\\');
            if (folder.Length < 4 || !Path.IsPathRooted(folder)) throw new IOException("Invalid installation folder.");
#if REMOVE
            if (!String.Equals(folder, Path.GetDirectoryName(Application.ExecutablePath), StringComparison.OrdinalIgnoreCase))
                throw new IOException("Open the uninstaller from the installed copy of DM Forge.");
            if (MessageBox.Show("Remove DM Forge from this folder?\n\n" + folder +
                "\n\nProjects, backups and custom content will stay in place.", Product,
                MessageBoxButtons.YesNo, MessageBoxIcon.Question) != DialogResult.Yes) return 0;
            File.Delete(Path.Combine(folder, Program));
            File.Delete(Path.Combine(folder, "crest.ico"));
            foreach (string link in new [] { DesktopLink, StartLink, RemoveLink }) File.Delete(link);
            if (Directory.Exists(Menu) && Directory.GetFileSystemEntries(Menu).Length == 0) Directory.Delete(Menu);
            Registry.CurrentUser.DeleteSubKey(Registration, false);
            Registry.CurrentUser.DeleteSubKey(Config, false);
            // Windows locks the running image. Leave a small uninstaller if it cannot move.
            try {
                File.Move(Application.ExecutablePath, Path.Combine(Path.GetTempPath(), "Forge-removed-" + Guid.NewGuid() + ".tmp"));
                if (Directory.GetFileSystemEntries(folder).Length == 0) Directory.Delete(folder);
            } catch (IOException) {} catch (UnauthorizedAccessException) {}
            MessageBox.Show("DM Forge has been removed.", Product);
#else
            string version = Assembly.GetExecutingAssembly().GetName().Version.ToString(3);
            using (var form = new Form()) {
                form.Text = Product + " Setup";
                form.Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
                form.StartPosition = FormStartPosition.CenterScreen;
                form.FormBorderStyle = FormBorderStyle.FixedDialog;
                form.MaximizeBox = false;
                form.BackColor = Color.FromArgb(12, 25, 32);
                form.ForeColor = Color.WhiteSmoke;
                form.Font = new Font("Segoe UI", 10);
                form.AutoScaleMode = AutoScaleMode.Dpi;
                form.AutoScaleDimensions = new SizeF(96,96);
                form.ClientSize = new Size(560,315);
                var title = new Label {Text="DM Forge   " + version, AutoSize=true, Left=24, Top=20,
                    Font=new Font("Georgia",22), ForeColor=Color.Wheat};
                var info = new Label {Text="Install for this Windows account. Close any running copy first.\nThe Start menu will include DM Forge and its uninstaller.",
                    Left=27, Top=76, Width=510, Height=55};
                var location = new TextBox {Text=folder, Left=28, Top=137, Width=500, ReadOnly=true};
                var desktop = new CheckBox {Text="Create a desktop shortcut", Left=26, Top=183, AutoSize=true, Checked=true};
                var cancel = new Button {Text="Cancel", Left=276, Top=244, Width=112, Height=40,
                    DialogResult=DialogResult.Cancel, FlatStyle=FlatStyle.Flat};
                var install = new Button {Text="Install", Left=400, Top=244, Width=128, Height=40,
                    BackColor=Color.Wheat, ForeColor=Color.Black, FlatStyle=FlatStyle.Flat, DialogResult=DialogResult.OK};
                form.Controls.AddRange(new Control[]{title,info,location,desktop,cancel,install});
                form.AcceptButton=install;
                form.CancelButton=cancel;
                if (form.ShowDialog()!=DialogResult.OK) return 0;
                Install(folder, version, desktop.Checked);
            }
            if (MessageBox.Show("Installed in " + folder + "\n\nLaunch DM Forge now?", Product,
                MessageBoxButtons.YesNo, MessageBoxIcon.Question)==DialogResult.Yes)
                System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(Path.Combine(folder,Program)){WorkingDirectory=folder});
#endif
            return 0;
        } catch (Exception e) {
            MessageBox.Show(e.Message, Product + " Setup", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
    }
#if !REMOVE
    static void Extract(string folder, string name) {
        string path = Path.Combine(folder, name);
        string temporary = path + "." + Guid.NewGuid() + ".tmp";
        try {
            using (var data = Assembly.GetExecutingAssembly().GetManifestResourceStream(name))
            using (var output = new FileStream(temporary, FileMode.CreateNew, FileAccess.Write)) {
                if (data==null || data.Length==0) throw new IOException("Setup is incomplete. Rebuild the installer.");
                data.CopyTo(output);
            }
            if (File.Exists(path)) File.Replace(temporary,path,null);
            else File.Move(temporary,path);
        } finally { File.Delete(temporary); }
    }
    static void Shortcut(string path, string target) {
        dynamic shell = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
        dynamic shortcut = shell.CreateShortcut(path);
        shortcut.TargetPath=target;
        shortcut.WorkingDirectory=Path.GetDirectoryName(target);
        shortcut.IconLocation=target+",0";
        shortcut.Save();
    }
    static void Install(string folder,string version,bool desktop) {
        Directory.CreateDirectory(folder);
        Extract(folder,Program);
        Extract(folder,RemoveProgram);
        Extract(folder,"crest.ico");
        string program=Path.Combine(folder,Program);
        string uninstall=Path.Combine(folder,RemoveProgram);
        using (var key = Registry.CurrentUser.CreateSubKey(Config)) key.SetValue("InstallDir",folder);
        using (var key = Registry.CurrentUser.CreateSubKey(Registration)) {
            key.SetValue("DisplayName",Product);
            key.SetValue("DisplayVersion",version);
            key.SetValue("Publisher","NWN2 EE DM Forge (MIT)");
            key.SetValue("DisplayIcon",program);
            key.SetValue("InstallLocation",folder);
            key.SetValue("UninstallString","\"" + uninstall + "\"");
            key.SetValue("NoModify",1,RegistryValueKind.DWord);
            key.SetValue("NoRepair",1,RegistryValueKind.DWord);
        }
        Directory.CreateDirectory(Menu);
        Shortcut(StartLink,program);
        Shortcut(RemoveLink,uninstall);
        if (desktop) Shortcut(DesktopLink,program);
    }
#endif
}
