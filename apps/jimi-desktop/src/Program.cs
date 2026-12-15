using System.ComponentModel;
using static JimiMaster.NativeStyles;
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
    private readonly Label status = new() { Text = "就绪", AutoEllipsis = true, TextAlign = System.Drawing.ContentAlignment.MiddleLeft };
    private readonly ChoiceButton<Adapter> adapters = new("选择已读取的网卡", item => item.Name);
    private readonly TextBox dns = new() { PlaceholderText = "IPv4 DNS，例如 1.1.1.1", Width = 208 };
    private readonly TextBox question = new() { PlaceholderText = "例如：检查开发环境", Width = 290 };
    private bool busy;
    private readonly AppButton stop = new("停止", Symbol.Stop, Tone.Stop, 90) { Visible = false };
    private bool includeDisk = true;
    private CancellationTokenSource? running;
    private WindowsSnapshot? snapshot;
    private readonly Dictionary<string, string> sections = new();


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


        BuildUtilities();
        BuildHistory();
        FinishWorkspace();
        ResumeLayout(true);
    }

    private async Task Interpret()
    {
        if (snapshot is null)
        {
            MessageBox.Show(this, "请先读取硬件，确认配置后再使用个人模型。", "个人 AI");
            return;
        }
        using var dialog = new PersonalDialog(snapshot);
        if (dialog.ShowDialog(this) == DialogResult.OK)
            await Inspect("个人 AI 解读", dialog.Ask);
    }

    private Task Inspect(string action, Func<CancellationToken, Task<string>> work) =>
        Execute(action, null, async () =>
        {
            var text = await work(running!.Token);
            running.Token.ThrowIfCancellationRequested();
            if (action == "配置快照") sections.Remove("个人 AI 解读");
            sections[action] = text;

            return text;
        }, true);

    private async Task Execute(string action, Readout? output, Func<Task<string?>> work, bool cancellable = false)
    {
        if (busy) return;
        busy = true;
        bool showReport = false;
        status.Text = $"{action}…";
        if (cancellable) running = new CancellationTokenSource();
        stop.Enabled = cancellable;
        stop.Visible = cancellable;
        RefreshWorkspace();
        try
        {
            string? result = await work();
            if (result is null)
            {
                status.Text = "已取消";
                TryLog(action, "取消");
                return;
            }
            if (string.IsNullOrWhiteSpace(result) && action != "读取资源余量")
                throw new InvalidDataException("系统工具没有返回数据，请检查组件或权限。");
            if (output != null) output.Text = result;
            else showReport = action is "个人 AI 解读" or "WinSAT 图形测试";
            status.Text = $"{action}已完成";
            TryLog(action, "完成");
        }
        catch (OperationCanceledException)
        {
            if (action == "原生基准测试") benchCancelled = true;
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
            if (output != null) output.Text = error.Message;
            else MessageBox.Show(this, error.Message, action, MessageBoxButtons.OK, MessageBoxIcon.Warning);
            status.Text = $"{action}失败";
            TryLog(action, "失败");
        }
        finally
        {
            busy = false;
            if (currentPage == 4) RefreshHistory();
            stop.Visible = false;
            benchStage = null;
            stop.Enabled = false;
            running?.Dispose();
            running = null;
            RefreshWorkspace();
        }
        if (showReport) ShowReport(action);
    }

    private void TryLog(string action, string state)
    {
        try { SystemTasks.Log(action, state); }
        catch (IOException) { status.Text += " · 无法写入历史"; }
        catch (UnauthorizedAccessException) { status.Text += " · 无法写入历史"; }
    }

    private Adapter SelectedAdapter() =>
        adapters.SelectedItem ?? throw new InvalidOperationException("请先读取并选择网卡。");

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

    private void ExplainPlan(Readout output)
    {
        string input = question.Text.Trim();
        output.Text = input switch
        {
            var text when text.Contains("DNS", StringComparison.OrdinalIgnoreCase) => "本地规则方案\n\n1. 进入「网络与 DNS」读取并选择网卡。\n2. 检查当前配置和 DNS 快照。\n3. 手动输入新地址，核对影响后确认。\n4. 若解析异常，使用快照恢复。",
            var text when text.Contains("开发") || text.Contains("Node", StringComparison.OrdinalIgnoreCase) => "本地规则方案\n\n1. 点击「检查开发工具」读取实际路径。\n2. 从受控清单选择需要的软件。\n3. 核对 winget 软件 ID 和安装影响后选择安装。",
            var text when text.Contains("网") => "本地规则方案\n\n1. 在「网络与 DNS」读取网卡。\n2. 检查 IP 地址、默认网关和 DNS。\n3. 如果只是诊断，保留当前配置。",
            var text when text.Contains("硬件") || text.Contains("跑分") => "进入「设备概览」读取配置，关闭后台负载，接通电源，再运行原生测试。若需模型解读，请预览后使用自己的 AI。",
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
