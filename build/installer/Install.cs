using Microsoft.Win32;
using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Threading.Tasks;

internal static class Install
{
    public const string Product = "Apex Map Change";
    public const string Executable = Product + ".exe";
    const string Key = @"HKEY_CURRENT_USER\Software\" + Product;

    public static readonly string Existing = FindExistingFolder();
    public static readonly string DefaultFolder = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", Product);
    public static bool WasInstalled { get { return Existing.Length > 0; } }
    public static bool DesktopLink { get { return !WasInstalled || Registry.GetValue(Key, "DesktopShortcut", null) != null; } }

    static string FindExistingFolder()
    {
        var value = Registry.GetValue(Key, "InstallLocation", null) as string;
        if (String.IsNullOrWhiteSpace(value) || value.IndexOfAny(Path.GetInvalidPathChars()) >= 0) return "";
        string path = value.TrimEnd('\\');
        if (path.Length <= 3 || path[1] != ':' || path[2] != '\\') return "";
        return File.Exists(Path.Combine(path, Executable)) && File.Exists(Path.Combine(path, "resources", "app.asar"))
            ? path : "";
    }

    public static Stream Resource(string name)
    {
        return Assembly.GetExecutingAssembly().GetManifestResourceStream(name);
    }

    public static string CheckFolder(string input)
    {
        string path = input.Trim().Replace('/', '\\');
        if (path.IndexOfAny(Path.GetInvalidPathChars()) >= 0 || path.Length <= 3 ||
            path[1] != ':' || path[2] != '\\' || path.IndexOf(':', 2) >= 0)
            throw new ArgumentException("请选择本机磁盘中的完整文件夹路径。");
        path = Path.GetFullPath(path).TrimEnd('\\');
        if (path.Length <= 3 || path.Length > 180 || File.Exists(path))
            throw new ArgumentException("请选择有效的安装文件夹，路径不能超过 180 个字符。");
        bool existing = String.Equals(path, Existing, StringComparison.OrdinalIgnoreCase);
        if (WasInstalled && !existing)
            throw new ArgumentException("检测到已有安装。更改位置前，请先通过 Windows 设置卸载。");
        if (!existing && Directory.Exists(path))
        {
            using (var entries = Directory.EnumerateFileSystemEntries(path).GetEnumerator())
                if (entries.MoveNext()) throw new ArgumentException("此文件夹不为空，请选择空文件夹或新建一个。");
        }
        if (existing)
        {
            foreach (var p in Process.GetProcessesByName(Product))
            {
                using (p)
                {
                    try
                    {
                        if (String.Equals(p.MainModule.FileName, Path.Combine(path, Executable), StringComparison.OrdinalIgnoreCase))
                            throw new IOException("小组件正在运行，请先关闭已安装的小组件。");
                    }
                    catch (InvalidOperationException) { }
                    catch (System.ComponentModel.Win32Exception) { }
                }
            }
        }
        return path;
    }

    public static async Task Run(string path, bool desktop, IProgress<string> progress)
    {
        // Windows Installer owns the transaction, shortcuts, upgrades and uninstall record.
        string temp = Path.Combine(Path.GetTempPath(), "ApexMapChange-" + Guid.NewGuid().ToString("N"));
        string package = Path.Combine(temp, "ApexMapChange.msi");
        Directory.CreateDirectory(temp);
        try
        {
            progress.Report("正在准备安装文件…");
            using (var input = Resource("payload.msi"))
            using (var output = new FileStream(package, FileMode.CreateNew, FileAccess.Write, FileShare.None, 81920, true))
                await input.CopyToAsync(output).ConfigureAwait(false);

            progress.Report("正在安装小组件并创建快捷方式…");
            string args = "/i \"" + package + "\" /qn /norestart APPLICATIONFOLDER=\"" + path +
                "\" DESKTOPSHORTCUT=" + (desktop ? "1" : "0");
            using (var process = Process.Start(new ProcessStartInfo(Path.Combine(Environment.SystemDirectory, "msiexec.exe"), args)
                { UseShellExecute = false, CreateNoWindow = true }))
            {
                process.WaitForExit();
                int result = process.ExitCode;
                if (result == 1618) throw new IOException("另一个安装程序正在运行，请稍后重试。");
                if (result == 1638) throw new IOException("已安装其他版本，请在 Windows 设置中确认版本。");
                if (result != 0 && result != 3010)
                    throw new IOException("安装失败，请检查目录权限和磁盘空间后重试（错误 " + result + "）。");
            }
            if (!File.Exists(Path.Combine(path, Executable)))
                throw new IOException("未找到安装后的程序，请确认安装位置。");
        }
        finally
        {
            try { File.Delete(package); Directory.Delete(temp); }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
        }
    }
}
