using System.ComponentModel;
using System.Drawing;
using System.Text.Json;

namespace JimiMaster;

internal static class Program
{
    [STAThread]
    private static int Main(string[] args)
    {
        if (args is ["--snapshot"])
        {
            try
            {
                var snapshot = WindowsSnapshot.Read(CancellationToken.None).GetAwaiter().GetResult();
                using var stdout = Console.OpenStandardOutput();
                var data = snapshot.Fields.ToDictionary(x => x.Key, x => (object)x.Value);
                data["_nativeFields"] = snapshot.NativeFields;
                data["_compatibility"] = snapshot.Compatibility;
                JsonSerializer.Serialize(stdout, data);
                return 0;
            }
            catch { return 2; }
        }
        if (args.Length > 0) return 64;
        ApplicationConfiguration.Initialize();
        Application.Run(new MainForm());
        return 0;
    }
}

internal sealed partial class MainForm : Form
{
    private static readonly Color Dark = Color.FromArgb(13, 25, 46);
    private static readonly Color Accent = Color.FromArgb(28, 93, 203);
    private readonly Label status = new() { Dock = DockStyle.Bottom, Height = 36, Padding = new Padding(18, 8, 0, 0), Text = "就绪" };
    private readonly ComboBox adapters = new() { DropDownStyle = ComboBoxStyle.DropDownList, Width = 240, DisplayMember = "Name" };
    private readonly TextBox dns = new() { PlaceholderText = "IPv4 DNS，例如 1.1.1.1", Width = 208 };
    private readonly TextBox question = new() { PlaceholderText = "例如：检查开发环境", Width = 290 };
    private bool busy;
    private readonly Button stop = new() { Text = "停止", Dock = DockStyle.Right, Width = 96, Enabled = false };
    private readonly CheckBox includeDisk = new() { Text = "含临时卷读写 32 MiB", AutoSize = true, Checked = true, Margin = new Padding(8, 10, 8, 4) };
    private CancellationTokenSource? running;
    private WindowsSnapshot? snapshot;
    private readonly Dictionary<string, string> sections = new();
    private readonly List<FlowLayoutPanel> toolbars = new();

    internal MainForm()
    {
        Text = "基米大师 · EMIMAP 0.4";
        StartPosition = FormStartPosition.CenterScreen;
        SuspendLayout();
        BuildWorkspace();
        stop.Click += (_, _) =>
        {
            stop.Enabled = false;
            status.Text = "正在停止…";
            running?.Cancel();
        };
        FormClosing += (_, e) =>
        {
            if (!busy || e.CloseReason != CloseReason.UserClosing) return;
            running?.Cancel();
            e.Cancel = true;
            status.Text = running is null ? "请等待当前操作结束后再关闭" : "正在停止，请稍后关闭";
        };


        var (inspectButtons, inspectText) = AddPage("设备与性能", "检测和跑分仅在本机完成。个人 AI 需确认字段和接口后单独发送。");
        AddButton(inspectButtons, "读取硬件", () => Inspect("配置快照", inspectText, async token =>
        {
            var next = await Task.Run(() => WindowsSnapshot.Read(token), token);
            token.ThrowIfCancellationRequested();
            snapshot = next;
            return $"读取时间  {DateTimeOffset.Now:g}\n{next.Describe()}\n\n" + HardwareReport.Text(next.Fields);
        }));
        AddButton(inspectButtons, "运行原生测试", () => Inspect("原生基准测试", inspectText, RunBenchmark));
        inspectButtons.Controls.Add(includeDisk);
        AddButton(inspectButtons, "个人 AI 解读", () => Interpret(inspectText));
        AddButton(inspectButtons, "WinSAT 图形测试", () => Inspect("WinSAT 图形测试", inspectText, SystemTasks.GraphicsAssessment));
        AddButton(inspectButtons, "保存完整报告", SaveReport);

        var (networkButtons, networkText) = AddPage("网络与 DNS", "修改前可核对网卡与操作。修改 IPv4 DNS 前会保存回滚快照。");
        networkButtons.Controls.Add(adapters);
        AddButton(networkButtons, "读取网卡", () => Execute("读取网卡", networkText, async () =>
        {
            adapters.DataSource = await SystemTasks.Adapters();
            return await SystemTasks.ReadPowerShell(SystemTasks.NetworkScript);
        }));
        AddButton(networkButtons, "IP 配置", () => Execute("读取 IP 配置", networkText, async () => await SystemTasks.IpConfig()));
        networkButtons.Controls.Add(dns);
        AddButton(networkButtons, "应用 DNS", () => Execute("配置 DNS", networkText, ApplyDns));
        AddButton(networkButtons, "恢复 DNS 快照", () => Execute("恢复 DNS 快照", networkText, RestoreDns));
        AddButton(networkButtons, "启用网卡", () => Execute("启用网卡", networkText, () => ChangeAdapter(true)));
        AddButton(networkButtons, "禁用网卡", () => Execute("禁用网卡", networkText, () => ChangeAdapter(false)));

        var (developmentButtons, developmentText) = AddPage("开发与助手", "可用本地命令检查环境，也可以从受控清单调用 winget 安装工具。");
        AddButton(developmentButtons, "检查开发工具", () => Execute("检查开发工具", developmentText, async () => await SystemTasks.ReadPowerShell(SystemTasks.DevelopmentScript)));
        var packages = new ComboBox { DropDownStyle = ComboBoxStyle.DropDownList, Width = 185 };
        packages.Items.AddRange(["Git.Git", "OpenJS.NodeJS.LTS", "Python.Python.3.12"]);
        packages.SelectedIndex = 0;
        developmentButtons.Controls.Add(packages);
        AddButton(developmentButtons, "安装选中工具", () => Execute("安装开发工具", developmentText, async () =>
        {
            string package = (string)packages.SelectedItem!;
            if (!Confirm("安装开发工具", $"winget install --source winget --id {package} --exact\n\n将启动官方 winget 安装流程。安装程序可能单独请求权限。可在 Windows 的“已安装的应用”卸载。")) return null;
            return await SystemTasks.InstallTool(package);
        }));
        developmentButtons.Controls.Add(question);
        AddButton(developmentButtons, "生成本地方案", () => ExplainPlan(developmentText));
        AddButton(developmentButtons, "查看 CMD 命令", () => developmentText.Text = "只读诊断\n\nCMD：ipconfig /all\nPowerShell：Get-NetIPConfiguration\n\n请在「网络与 DNS」页点击对应按钮运行。");

        var (historyButtons, historyText) = AddPage("操作历史", "仅在本机记录时间、操作名和完成状态。");
        AddButton(historyButtons, "刷新历史", () =>
        {
            try
            {
                string path = Path.Combine(SystemTasks.DataDirectory, "history.jsonl");
                historyText.Text = File.Exists(path) ? OperationHistory.Format(File.ReadLines(path)) : "当前没有操作记录。";
            }
            catch (IOException error) { historyText.Text = error.Message; }
        });
        AddButton(historyButtons, "打开快照目录", () =>
        {
            Directory.CreateDirectory(SystemTasks.DataDirectory);
            System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(SystemTasks.DataDirectory) { UseShellExecute = true });
        });
        SelectPage(0);
        ResumeLayout(true);
    }

    private void AddButton(FlowLayoutPanel panel, string label, Action action)
    {
        bool primary = label is "读取硬件" or "读取网卡" or "刷新历史" or "检查开发工具";
        var button = new Button
        {
            Text = label, AutoSize = true, AutoSizeMode = AutoSizeMode.GrowAndShrink,
            FlatStyle = FlatStyle.Flat, Padding = new Padding(9, 4, 9, 4),
            ForeColor = primary ? Color.White : label == "运行原生测试" ? Accent : Dark,
            BackColor = primary ? Accent : Color.White, Cursor = Cursors.Hand
        };
        button.FlatAppearance.BorderColor = primary ? Accent : Line;
        button.FlatAppearance.MouseOverBackColor = primary ? Color.FromArgb(20, 76, 168) : Color.FromArgb(229, 239, 252);
        button.Click += (_, _) =>
        {
            if (busy) return;
            try { action(); }
            catch (Exception e) { MessageBox.Show(this, e.Message, label, MessageBoxButtons.OK, MessageBoxIcon.Warning); }
        };
        panel.Controls.Add(button);
    }

    private void AddButton(FlowLayoutPanel panel, string label, Func<Task> action) =>
        AddButton(panel, label, (Action)(async () =>
        {
            try { await action(); }
            catch (Exception e) { MessageBox.Show(this, e.Message, label, MessageBoxButtons.OK, MessageBoxIcon.Warning); }
        }));

    private async Task Interpret(RichTextBox output)
    {
        if (snapshot is null)
        {
            MessageBox.Show(this, "请先读取硬件，确认配置后再使用个人模型。", "个人 AI");
            return;
        }
        using var dialog = new PersonalDialog(snapshot);
        if (dialog.ShowDialog(this) == DialogResult.OK)
            await Inspect("个人 AI 解读", output, async token =>
                "以下建议由个人模型生成，仅供参考。请对照实测结果核实。\n\n" + await dialog.Ask(token));
    }

    private Task Inspect(string action, RichTextBox output, Func<CancellationToken, Task<string>> work) =>
        Execute(action, output, async () =>
        {
            var text = await work(running!.Token);
            running.Token.ThrowIfCancellationRequested();
            if (action == "配置快照") sections.Remove("个人 AI 解读");
            sections[action] = text;
            ShowSection(action);
            return text;
        }, true);

    private async Task Execute(string action, RichTextBox output, Func<Task<string?>> work, bool cancellable = false)
    {
        if (busy) return;
        busy = true;
        reports.Enabled = false;
        progress.Visible = true;
        status.Text = $"{action}…";
        foreach (var bar in toolbars) bar.Enabled = false;
        if (cancellable) running = new CancellationTokenSource();
        stop.Enabled = cancellable;
        try
        {
            string? result = await work();
            if (result is null)
            {
                status.Text = "已取消";
                return;
            }
            output.Text = result;
            status.Text = $"{action}已完成";
            TryLog(action, "完成");
        }
        catch (OperationCanceledException)
        {
            status.Text = "已停止。保留上次完成的结果。";
            TryLog(action, "取消");
        }
        catch (Win32Exception error) when (error.NativeErrorCode == 1223)
        {
            status.Text = "用户取消 Windows 授权";
            TryLog(action, "取消");
        }
        catch (Exception error)
        {
            if (output.Parent?.Parent == views[0]) reports.SelectedIndex = -1;
            output.Text = error.Message;
            status.Text = $"{action}失败";
            TryLog(action, "失败");
        }
        finally
        {
            busy = false;
            progress.Visible = false;
            reports.Enabled = true;
            stop.Enabled = false;
            running?.Dispose();
            running = null;
            foreach (var bar in toolbars) bar.Enabled = true;
        }
    }

    private void TryLog(string action, string state)
    {
        try { SystemTasks.Log(action, state); }
        catch (IOException) { status.Text += " · 无法写入历史"; }
        catch (UnauthorizedAccessException) { status.Text += " · 无法写入历史"; }
    }

    private Adapter SelectedAdapter() =>
        adapters.SelectedItem as Adapter ?? throw new InvalidOperationException("请先读取并选择网卡。");

    private bool Confirm(string action, string message) =>
        MessageBox.Show(this, message, action, MessageBoxButtons.OKCancel, MessageBoxIcon.Warning, MessageBoxDefaultButton.Button2) == DialogResult.OK;

    private async Task<string?> ApplyDns()
    {
        Adapter adapter = SelectedAdapter();
        string value = dns.Text.Trim();
        if (!SystemTasks.IsIpv4(value)) throw new InvalidOperationException("请输入标准点分十进制 IPv4 地址。");
        DnsBackup saved = await SystemTasks.ReadDns(adapter);
        if (!Confirm("配置 IPv4 DNS", $"网卡：{adapter.Name}\n当前：{DescribeDns(saved)}\n目标：{value}\n\n修改可能影响域名解析。应用前会保存原配置，可在本页恢复。按需请求 Windows 管理员授权。")) return null;
        string file = await SaveSnapshot(saved);
        status.Text = $"DNS 快照已保存，正在应用…";
        try { await SystemTasks.ApplyDns(new DnsBackup(adapter, [value])); }
        catch (Exception error) when (error is not Win32Exception { NativeErrorCode: 1223 })
        {
            throw new InvalidOperationException($"DNS 应用失败。请使用此快照核对或恢复：\n{file}\n\n{error.Message}", error);
        }
        DnsBackup effective = await SystemTasks.ReadDns(adapter);
        if (!effective.Addresses.SequenceEqual(new[] { value }))
            throw new InvalidOperationException($"DNS 读取值为 {DescribeDns(effective)}。原始快照：{file}");
        return $"当前设置 {value}\n回滚快照\n{file}";
    }

    private static async Task<string> SaveSnapshot(DnsBackup saved)
    {
        Directory.CreateDirectory(SystemTasks.DataDirectory);
        string file = Path.Combine(SystemTasks.DataDirectory, $"dns-{saved.Adapter.Id:N}-{DateTimeOffset.UtcNow:yyyyMMdd-HHmmss-fff}.json");
        await using var stream = new FileStream(file, FileMode.CreateNew, FileAccess.Write, FileShare.None);
        await JsonSerializer.SerializeAsync(stream, saved);
        await stream.FlushAsync();
        stream.Flush(true);
        return file;
    }

    private static string DescribeDns(DnsBackup value) =>
        value.Addresses.Length == 0 ? "自动获取" : string.Join(", ", value.Addresses);

    private async Task<string?> RestoreDns()
    {
        using var dlg = new OpenFileDialog { Title = "选择 DNS 回滚快照", Filter = "DNS 快照|dns-*.json", InitialDirectory = SystemTasks.DataDirectory };
        if (dlg.ShowDialog(this) != DialogResult.OK) return null;
        if (new FileInfo(dlg.FileName).Length > 16 * 1024) throw new InvalidOperationException("快照文件超出限制。");
        var backup = JsonSerializer.Deserialize<DnsBackup>(await File.ReadAllTextAsync(dlg.FileName)) ?? throw new InvalidOperationException("快照无效。");
        Adapter adapter = SelectedAdapter();
        if (backup.Adapter?.Id != adapter.Id || backup.Addresses is null || backup.Addresses.Any(value => !SystemTasks.IsIpv4(value)))
            throw new InvalidOperationException("快照与选中的网卡不符，或内容无效。");
        if (!Confirm("恢复 IPv4 DNS", $"网卡：{adapter.Name}\n恢复至：{DescribeDns(backup)}\n\n会重置当前 DNS。按需请求 Windows 管理员授权。")) return null;
        var current = await SystemTasks.ReadDns(adapter);
        await SaveSnapshot(current);
        await SystemTasks.ApplyDns(backup with { Adapter = adapter });
        DnsBackup effective = await SystemTasks.ReadDns(adapter);
        if (!effective.Addresses.SequenceEqual(backup.Addresses))
            throw new InvalidOperationException($"系统当前配置为 {DescribeDns(effective)}，与快照不一致。");
        return $"DNS 已恢复至 {DescribeDns(backup)}";
    }

    private async Task<string?> ChangeAdapter(bool enabled)
    {
        Adapter adapter = SelectedAdapter();
        string mode = enabled ? "启用" : "禁用";
        if (!Confirm($"{mode}网卡", $"网卡：{adapter.Name}\n\n禁用网卡可能中断网络和远程连接。本机可通过本页或 Windows 设置重新启用。按需请求 Windows 管理员授权。")) return null;
        await SystemTasks.SetAdapter(adapter, enabled);
        return $"{adapter.Name} 已{mode}";
    }

    private void ExplainPlan(RichTextBox output)
    {
        string input = question.Text.Trim();
        output.Text = input switch
        {
            var text when text.Contains("DNS", StringComparison.OrdinalIgnoreCase) => "本地规则方案\n\n1. 进入「网络与 DNS」读取并选择网卡。\n2. 检查当前配置和 DNS 快照。\n3. 手动输入新地址，核对影响后确认。\n4. 若解析异常，使用快照恢复。",
            var text when text.Contains("开发") || text.Contains("Node", StringComparison.OrdinalIgnoreCase) => "本地规则方案\n\n1. 点击「检查开发工具」读取实际路径。\n2. 从受控清单选择需要的软件。\n3. 核对 winget 软件 ID 和安装影响后选择安装。",
            var text when text.Contains("网") => "本地规则方案\n\n1. 在「网络与 DNS」读取网卡。\n2. 检查 IP 地址、默认网关和 DNS。\n3. 如果只是诊断，保留当前配置。",
            var text when text.Contains("硬件") || text.Contains("跑分") => "进入「设备与性能」读取配置，关闭后台负载，接通电源，再运行原生测试。若需模型解读，请预览后使用自己的 AI。",
            "" => "输入要检查的任务。支持网络、DNS、开发环境、硬件和跑分。",
            _ => "当前本地规则未匹配这个任务。请尝试描述网络、DNS 或开发环境问题。",
        };
        status.Text = "本地方案已生成";
    }

    private void SaveReport()
    {
        if (sections.Count == 0)
        {
            status.Text = "请先读取硬件或完成测试";
            return;
        }
        if (!Confirm("保存完整报告", "报告包含下列项目的最近成功结果\n" + string.Join("、", sections.Keys) +
            "\n\n请在分享前检查设备信息和个人模型输出。网络配置和密钥不会加入报告。")) return;
        using var dlg = new SaveFileDialog { Filter = "文本报告|*.txt", FileName = $"jimi-report-{DateTime.Now:yyyyMMdd-HHmm}.txt" };
        if (dlg.ShowDialog(this) != DialogResult.OK) return;
        string report = "EMIMAP · 基米大师 0.4\n\n" + string.Join("\n\n", sections.Select(pair => $"【{pair.Key}】\n{pair.Value}"));
        File.WriteAllText(dlg.FileName, report, new System.Text.UTF8Encoding(true));
        status.Text = "已导出完整报告";
    }
}
