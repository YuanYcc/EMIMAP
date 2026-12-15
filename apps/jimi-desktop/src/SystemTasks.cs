using System.ComponentModel;
using System.Diagnostics;
using System.Net;
using System.Net.Sockets;
using System.Net.NetworkInformation;
using System.Security.Principal;
using System.Text;
using System.Text.Json;

namespace JimiMaster;

internal sealed record Adapter(int Index, string Name, Guid Id);
internal sealed record DnsBackup(Adapter Adapter, string[] Addresses);

internal static class SystemTasks
{
    internal static readonly string DataDirectory = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "JimiMaster");
    private static readonly string PowerShell = Path.Combine(Environment.SystemDirectory, "WindowsPowerShell", "v1.0", "powershell.exe");
    private static readonly string IpConfigTool = Path.Combine(Environment.SystemDirectory, "ipconfig.exe");
    private static readonly string Netsh = Path.Combine(Environment.SystemDirectory, "netsh.exe").Replace("'", "''");
    private static readonly string WindowsModules = Path.Combine(Environment.SystemDirectory, "WindowsPowerShell", "v1.0", "Modules").Replace("'", "''");

    internal static async Task<Dictionary<string, string>> ReadHardware(CancellationToken cancellation = default) =>
        HardwareReport.Parse(await RunReadAsync(PowerShellStart(HardwareReport.Script), 42, cancellation: cancellation));

    internal const string NetworkScript = """
        Get-NetIPConfiguration | Format-List InterfaceAlias,InterfaceIndex,IPv4Address,IPv6Address,IPv4DefaultGateway,DNSServer | Out-String -Width 180
        Get-NetAdapter | Format-Table Name,ifIndex,Status,LinkSpeed -AutoSize | Out-String -Width 180
        """;
    internal static async Task<(Adapter[] Adapters, string Description)> ReadNetwork()
    {
        try
        {
            var devices = await Adapters();
            if (devices.Length > 0 && devices.All(item => item is { Index: > 0 } && !string.IsNullOrWhiteSpace(item.Name) && item.Id != Guid.Empty))
            {
                var output = await ReadPowerShell(NetworkScript);
                return (devices, output);
            }
        }
        catch (Exception e) when (e is System.ComponentModel.Win32Exception or IOException or UnauthorizedAccessException or
            InvalidOperationException or InvalidDataException or JsonException or TimeoutException)
        {
            // 缺少名为 NetAdapter 的 Windows 模块时保留只读列表，不给不完整设备发修改命令。
        }
        const string note = "无法通过 Windows 网络模块核验网卡，已停用修改。";
        try
        {
            var labels = await Task.Run(() => NetworkInterface.GetAllNetworkInterfaces().Select(device =>
                $"{device.Name}    {device.OperationalStatus}").ToArray());
            if (labels.Length > 0) return ([], note + "\n\n系统只读列表\n\n" + string.Join("\n", labels));
        }
        catch (Exception e) when (e is NetworkInformationException or PlatformNotSupportedException or
            System.ComponentModel.Win32Exception or EntryPointNotFoundException)
        { }
        throw new InvalidOperationException(note + " 请检查权限，或使用「IP 配置」查看系统信息。");
    }

    private static ProcessStartInfo PowerShellStart(string script)
    {
        // 只处理内置命令模板。编码保留参数边界，用户输入不会被当作脚本执行。
        string preamble = $"$ErrorActionPreference='Stop'; $env:PSModulePath='{WindowsModules}'; [Console]::OutputEncoding=[Text.Encoding]::UTF8; ";
        var start = new ProcessStartInfo(PowerShell);
        foreach (string arg in new[] { "-NoLogo", "-NoProfile", "-NonInteractive", "-EncodedCommand",
            Convert.ToBase64String(Encoding.Unicode.GetBytes(preamble + script)) })
            start.ArgumentList.Add(arg);
        return start;
    }

    internal static Task<string> ReadPowerShell(string script) => RunReadAsync(PowerShellStart(script), 45);
    internal static Task<string> IpConfig() => RunReadAsync(
        new ProcessStartInfo(IpConfigTool) { Arguments = "/all" }, 30, DiagnosticEncoding());

    private static Encoding DiagnosticEncoding()
    {
        Encoding.RegisterProvider(CodePagesEncodingProvider.Instance);
        try { return Encoding.GetEncoding(System.Globalization.CultureInfo.CurrentCulture.TextInfo.OEMCodePage); }
        catch (ArgumentException) { return Encoding.UTF8; }
    }

    private static async Task<string> RunReadAsync(ProcessStartInfo start, int timeoutSeconds, Encoding? encoding = null,
        CancellationToken cancellation = default)
    {
        start.UseShellExecute = false;
        start.CreateNoWindow = true;
        start.RedirectStandardOutput = true;
        start.RedirectStandardError = true;
        start.StandardOutputEncoding = start.StandardErrorEncoding = encoding ?? Encoding.UTF8;
        using var process = Process.Start(start) ?? throw new InvalidOperationException("无法启动命令");
        Task<string> stdout = process.StandardOutput.ReadToEndAsync();
        Task<string> stderr = process.StandardError.ReadToEndAsync();
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(cancellation);
        timeout.CancelAfter(TimeSpan.FromSeconds(timeoutSeconds));
        try { await process.WaitForExitAsync(timeout.Token); }
        catch (OperationCanceledException)
        {
            try { if (!process.HasExited) process.Kill(entireProcessTree: true); }
            catch (InvalidOperationException) when (process.HasExited) { }
            cancellation.ThrowIfCancellationRequested();
            throw new TimeoutException("已停止超时的读取命令");
        }
        string text = (await stdout).Trim();
        string error = (await stderr).Trim();
        if (process.ExitCode != 0) throw new InvalidOperationException(string.IsNullOrWhiteSpace(error) ? $"命令退出码 {process.ExitCode}\n{text}" : error);
        if (text.Length == 0) throw new InvalidDataException("Windows 组件没有返回可用数据，请检查系统支持和权限。");
        return text;
    }

    internal static async Task<Adapter[]> Adapters()
    {
        string json = await ReadPowerShell("""
            $items = @(Get-NetAdapter | ForEach-Object { @{ Index=[int]$_.ifIndex; Name=[string]$_.Name; Id=([guid]$_.InterfaceGuid).ToString('D') } })
            ConvertTo-Json -InputObject $items -Compress
            """);
        return JsonSerializer.Deserialize<Adapter[]>(json) ?? [];
    }

    internal static bool IsIpv4(string value) => IPAddress.TryParse(value, out var parsed) &&
        parsed.AddressFamily == AddressFamily.InterNetwork && value == parsed.ToString();

    internal static async Task<DnsBackup> ReadDns(Adapter adapter)
    {
        string data = await ReadPowerShell(AdapterCheck(adapter) + """
            $path = 'HKLM:\SYSTEM\CurrentControlSet\Services\Tcpip\Parameters\Interfaces\{' + $id + '}'
            $registry = Get-ItemProperty -LiteralPath $path
            $servers = @(([string]$registry.NameServer -split '[ ,;]+') | Where-Object { $_ })
            ConvertTo-Json -InputObject $servers -Compress
            """);
        string[] addresses = JsonSerializer.Deserialize<string[]>(data) ?? [];
        if (addresses.Any(value => !IsIpv4(value))) throw new InvalidOperationException("现有 DNS 配置无法安全备份");
        return new DnsBackup(adapter, addresses);
    }

    private static string AdapterCheck(Adapter adapter) => $$"""
        $index = {{adapter.Index}}; $id = '{{adapter.Id:D}}';
        $adapter = Get-NetAdapter -IncludeHidden | Where-Object ifIndex -eq $index;
        if ([guid]$adapter.InterfaceGuid -ne [guid]$id) { throw '网卡已变化，请重新读取' }
        """ + "\n";

    internal static async Task ApplyDns(DnsBackup target)
    {
        if (target.Addresses.Length > 12 || target.Addresses.Any(value => !IsIpv4(value)))
            throw new InvalidOperationException("当前操作仅支持标准 IPv4 地址");
        var addresses = target.Addresses;
        string dns = addresses.Length == 0 ? "source=dhcp" : $"source=static address={addresses[0]} validate=no";
        string script = AdapterCheck(target.Adapter) +
            $"& '{Netsh}' interface ipv4 set dnsservers name=$index {dns}; if ($LASTEXITCODE -ne 0) {{ exit $LASTEXITCODE }}\n";
        for (int i = 1; i < addresses.Length; i += 1)
            script += $"& '{Netsh}' interface ipv4 add dnsservers name=$index address={addresses[i]} index={i + 1} validate=no; if ($LASTEXITCODE -ne 0) {{ exit $LASTEXITCODE }}\n";
        await RunElevated(script);
    }

    internal static Task SetAdapter(Adapter adapter, bool enabled) => RunElevated(
        AdapterCheck(adapter) + $"$adapter | {(enabled ? "Enable" : "Disable")}-NetAdapter -Confirm:$false");

    private static async Task RunElevated(string script)
    {
        using var identity = WindowsIdentity.GetCurrent();
        var start = PowerShellStart(script + "\nexit 0");
        start.UseShellExecute = true;
        if (!new WindowsPrincipal(identity).IsInRole(WindowsBuiltInRole.Administrator)) start.Verb = "runas";
        start.WindowStyle = ProcessWindowStyle.Hidden;
        using var process = Process.Start(start) ?? throw new InvalidOperationException("系统没有启动授权进程");
        await process.WaitForExitAsync();
        if (process.ExitCode != 0) throw new InvalidOperationException($"系统返回错误 {process.ExitCode}。请检查配置或使用已保存的回滚方案。");
    }

    internal static async Task<string> InstallTool(string package)
    {
        if (package is not ("Git.Git" or "OpenJS.NodeJS.LTS" or "Python.Python.3.12"))
            throw new InvalidOperationException("该软件未在受控安装清单中");
        string winget = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "Microsoft", "WindowsApps", "winget.exe");
        if (!File.Exists(winget)) throw new FileNotFoundException("未找到 Windows App Installer（winget）");
        var start = new ProcessStartInfo(winget) { UseShellExecute = true };
        foreach (string arg in new[] { "install", "--source", "winget", "--id", package, "--exact" })
            start.ArgumentList.Add(arg);
        using var process = Process.Start(start) ?? throw new InvalidOperationException("无法启动 winget");
        await process.WaitForExitAsync();
        if (process.ExitCode != 0) throw new InvalidOperationException($"winget 退出码 {process.ExitCode}，请查看安装程序窗口");
        return $"{package} 安装命令成功。重新检查开发环境可查看路径。";
    }

    internal static Task<string> GraphicsAssessment(CancellationToken cancellation = default)
    {
        string program = Path.Combine(Environment.SystemDirectory, "WinSAT.exe");
        if (!File.Exists(program)) throw new InvalidOperationException("此 Windows 版本未提供 WinSAT");
        var start = new ProcessStartInfo(program) { Arguments = "d3d" };
        return RunReadAsync(start, 90, DiagnosticEncoding(), cancellation);
    }

    internal static void Log(string action, string status)
    {
        Directory.CreateDirectory(DataDirectory);
        string entry = JsonSerializer.Serialize(new { at = DateTimeOffset.Now, action, status });
        string file = Path.Combine(DataDirectory, "history.jsonl");
        if (File.Exists(file) && new FileInfo(file).Length > 2_097_152)
            File.Move(file, file + ".previous", overwrite: true);
        File.AppendAllText(file, entry + Environment.NewLine);
    }
}
