using Microsoft.Win32;
using Microsoft.Win32.SafeHandles;
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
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
        return path;
    }

    // Process.CloseMainWindow ignores hidden windows. Electron keeps its top-level
    // window alive when minimized to the tray, so include it without showing it.
    delegate bool WindowCallback(IntPtr window, IntPtr data);
    [DllImport("user32.dll")]
    static extern bool EnumWindows(WindowCallback callback, IntPtr data);
    [DllImport("user32.dll")]
    static extern uint GetWindowThreadProcessId(IntPtr window, out int processId);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern int GetClassName(IntPtr window, StringBuilder name, int capacity);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern bool PostMessage(IntPtr window, uint message, IntPtr wParam, IntPtr lParam);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern SafeProcessHandle OpenProcess(uint access, bool inherit, int processId);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
    static extern bool QueryFullProcessImageName(SafeProcessHandle process, uint flags, StringBuilder path, ref int size);

    static bool MatchesExecutable(int processId, string expected)
    {
        // Limited query access works for Chromium's sandboxed helper processes too.
        const uint ProcessQueryLimitedInformation = 0x1000;
        const int ErrorInvalidParameter = 87;
        using (var handle = OpenProcess(ProcessQueryLimitedInformation, false, processId))
        {
            if (handle.IsInvalid && Marshal.GetLastWin32Error() == ErrorInvalidParameter) return false; // Already exited.
            var image = new StringBuilder(32768);
            int size = image.Capacity;
            if (handle.IsInvalid || !QueryFullProcessImageName(handle, 0, image, ref size))
                throw new IOException("无法确认正在运行的小组件位置。请从托盘退出小组件后重试。");
            return String.Equals(image.ToString(), expected, StringComparison.OrdinalIgnoreCase);
        }
    }

    internal static async Task CloseForUpdate(string executable, int timeoutMs = 10000)
    {
        const uint WM_CLOSE = 0x0010;
        var timer = Stopwatch.StartNew();
        var requested = new HashSet<IntPtr>();
        int session;
        using (var setup = Process.GetCurrentProcess()) session = setup.SessionId;
        while (true)
        {
            var running = new HashSet<int>();
            foreach (var process in Process.GetProcessesByName(Path.GetFileNameWithoutExtension(executable)))
            {
                using (process)
                {
                    try
                    {
                        if (process.SessionId == session && MatchesExecutable(process.Id, executable))
                            running.Add(process.Id);
                    }
                    catch (InvalidOperationException) { } // Exited during enumeration.
                }
            }
            // Wait for renderer/GPU helpers to release the installed files as well.
            if (running.Count == 0) return;
            if (timer.ElapsedMilliseconds >= timeoutMs)
                throw new IOException("小组件未能及时退出。请从系统托盘退出小组件后重试。");
            var windows = new List<IntPtr>();
            EnumWindows((window, _) => {
                int id;
                GetWindowThreadProcessId(window, out id);
                if (!running.Contains(id) || requested.Contains(window)) return true;
                var name = new StringBuilder(128);
                GetClassName(window, name, name.Capacity);
                if (name.ToString().StartsWith("Chrome_WidgetWin_", StringComparison.Ordinal)) windows.Add(window);
                return true;
            }, IntPtr.Zero);
            foreach (var window in windows)
            {
                // Re-check ownership just before posting, outside the native callback.
                int id;
                GetWindowThreadProcessId(window, out id);
                if (running.Contains(id) && MatchesExecutable(id, executable) &&
                    PostMessage(window, WM_CLOSE, IntPtr.Zero, IntPtr.Zero))
                    requested.Add(window);
            }
            await Task.Delay(150).ConfigureAwait(false);
        }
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

            if (WasInstalled && String.Equals(path, Existing, StringComparison.OrdinalIgnoreCase))
            {
                progress.Report("正在关闭已安装的小组件…");
                await CloseForUpdate(Path.Combine(path, Executable)).ConfigureAwait(false);
            }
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
