using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Markup;
using System.Windows.Media;
using System.Windows.Media.Animation;
using System.Windows.Media.Imaging;
using Forms = System.Windows.Forms;

internal sealed class Setup
{
    internal readonly Window View;
    readonly TranslateTransform progressOffset = new TranslateTransform();
    bool busy;
    bool done;
    string folder;

    T Find<T>(string name) where T : class { return (T)View.FindName(name); }
    Button Button(string name) { return Find<Button>(name); }
    TextBlock Label(string name) { return Find<TextBlock>(name); }
    TextBox Folder { get { return Find<TextBox>("Folder"); } }

    internal Setup()
    {
        using (var layout = Install.Resource("Setup.xaml"))
            View = (Window)XamlReader.Load(layout);
        var photo = new BitmapImage();
        using (var stream = Install.Resource("map.jpg"))
        {
            photo.BeginInit();
            photo.CacheOption = BitmapCacheOption.OnLoad;
            photo.StreamSource = stream;
            photo.EndInit();
        }
        Find<Border>("Scene").Background = new ImageBrush(photo) { Stretch = Stretch.UniformToFill };
        Find<FrameworkElement>("Progress").RenderTransform = progressOffset;
        Label("Version").Text = "v" + Assembly.GetExecutingAssembly().GetName().Version.ToString(3) + "    ·    Windows x64";
        Label("Size").Text = "需要 " + BuildInfo.Megabytes + " MB 可用空间";
        Folder.Text = Install.WasInstalled ? Install.Existing : Install.DefaultFolder;
        Find<CheckBox>("Desktop").IsChecked = Install.DesktopLink;
        if (Install.WasInstalled)
        {
            Label("Action").Text = "开始更新";
            Label("UpdateNotice").Visibility = Visibility.Visible;
            Label("WorkingTitle").Text = "正在更新";
            Label("DoneTitle").Text = "更新完成";
            Folder.IsReadOnly = true;
            Button("Browse").IsEnabled = false;
        }

        Find<Grid>("Hero").MouseLeftButtonDown += (s, e) => View.DragMove();
        Button("Minimize").Click += (s, e) => View.WindowState = WindowState.Minimized;
        Button("Close").Click += (s, e) => View.Close();
        Button("Cancel").Click += (s, e) => View.Close();
        Button("Browse").Click += (s, e) => Browse();
        Button("Next").Click += (s, e) => Advance();
        Folder.TextChanged += (s, e) => Label("Error").Visibility = Visibility.Collapsed;
        View.PreviewKeyDown += (s, e) => { if (e.Key == Key.Escape && !busy) View.Close(); };
        View.Closing += (s, e) => { if (busy) e.Cancel = true; };
    }

    void Browse()
    {
        using (var dialog = new Forms.FolderBrowserDialog())
        {
            dialog.Description = "选择安装目录，将在其中创建 Apex Map Change 文件夹。";
            dialog.SelectedPath = Directory.Exists(Folder.Text) ? Folder.Text : Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            if (dialog.ShowDialog() != Forms.DialogResult.OK) return;
            string path = dialog.SelectedPath;
            Folder.Text = String.Equals(Path.GetFileName(path), Install.Product, StringComparison.OrdinalIgnoreCase)
                ? path : Path.Combine(path, Install.Product);
        }
    }

    internal void ShowPage(string page)
    {
        busy = page == "Working";
        done = page == "Done";
        foreach (var name in new[] { "Options", "Working", "Done" })
            Find<StackPanel>(name).Visibility = name == page ? Visibility.Visible : Visibility.Collapsed;
        if (busy) Label("Stage").Text = "正在准备安装文件…";
        // Animate the transform directly, and only while the installation page is visible.
        progressOffset.BeginAnimation(TranslateTransform.XProperty, busy
            ? new DoubleAnimation(-140, View.Width, TimeSpan.FromSeconds(1.45)) { RepeatBehavior = RepeatBehavior.Forever }
            : null);
        Button("Cancel").Visibility = Button("Next").Visibility = busy ? Visibility.Collapsed : Visibility.Visible;
        Button("Close").IsEnabled = !busy;
        Button("Cancel").Content = done ? "完成" : "取消";
        if (done) Label("Action").Text = "启动小组件";
    }

    async void Advance()
    {
        if (busy) return;
        if (done)
        {
            try
            {
                Process.Start(new ProcessStartInfo(Path.Combine(folder, Install.Executable)) { WorkingDirectory = folder });
                View.Close();
            }
            catch (Exception) { Label("Tip").Text = "未能启动小组件。请从开始菜单打开 Apex Map Change。"; }
            return;
        }
        try
        {
            folder = Install.CheckFolder(Folder.Text);
            bool desktop = Find<CheckBox>("Desktop").IsChecked == true;
            ShowPage("Working");
            var progress = new Progress<string>(text => Label("Stage").Text = text);
            await Task.Run(() => Install.Run(folder, desktop, progress));
            ShowPage("Done");
        }
        catch (Exception e)
        {
            ShowPage("Options");
            Label("Error").Text = e is IOException || e is ArgumentException ? e.Message : "无法安装，请检查文件夹权限和可用空间。";
            Label("Error").Visibility = Visibility.Visible;
        }
    }

    [STAThread]
    public static void Main()
    {
        var app = new Application();
        app.Run(new Setup().View);
    }
}
