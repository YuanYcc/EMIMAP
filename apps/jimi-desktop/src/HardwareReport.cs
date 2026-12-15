using System.Globalization;
using System.Text;
using System.Text.Json;

namespace JimiMaster;

/// <summary>界面、桌面桥接和个人模型共用这一组只读字段。不会接收任意 CIM 对象。</summary>
internal static class HardwareReport
{
    private static readonly (string Key, string Label)[] Fields = [
        ("device", "整机型号"), ("os", "系统版本"), ("cpu", "处理器"),
        ("cores", "物理核心"), ("threads", "逻辑处理器"), ("gpu", "显示适配器"),
        ("driver", "显卡驱动"), ("display", "当前输出"), ("memory", "物理内存 GiB"),
        ("available", "可用内存 GiB"), ("modules", "内存条"),
        ("disks", "物理磁盘"), ("systemVolume", "系统卷容量 GiB"), ("free", "系统卷可用 GiB")
    ];

    internal static string Label(string key) => Fields.First(e => e.Key == key).Label;

    // 各 CIM 类独立读取。避免读取序列号、主机名、用户、网卡、文件路径和产品密钥。
    internal const string Script = """
        $snapshot = [ordered]@{}
        function Read-Class([string]$cls, [string[]]$fields) {
            try { Get-CimInstance -ClassName $cls -Property $fields -OperationTimeoutSec 5 -ErrorAction Stop }
            catch { return }
        }
        function Format-GiB($bytes) {
            return ([double]($bytes / 1GB)).ToString('0.00', [Globalization.CultureInfo]::InvariantCulture)
        }
        function Combine($entries) {
            return (@($entries | Where-Object { $_ } | ForEach-Object { ([string]$_).Trim() } | Select-Object -First 6) -join ' · ')
        }
        $system = Read-Class Win32_ComputerSystem @('Manufacturer','Model','TotalPhysicalMemory')
        if ($system) {
            $snapshot.device = (Combine @($system.Manufacturer,$system.Model))
            if ($system.TotalPhysicalMemory) { $snapshot.memory = Format-GiB $system.TotalPhysicalMemory }
        }
        $os = Read-Class Win32_OperatingSystem @('Caption','OSArchitecture','Version','FreePhysicalMemory')
        if ($os) {
            $snapshot.os = Combine @($os.Caption,$os.OSArchitecture,$os.Version)
            if ($null -ne $os.FreePhysicalMemory) { $snapshot.available = Format-GiB ($os.FreePhysicalMemory * 1KB) }
        }
        $processors = @(Read-Class Win32_Processor @('Name','NumberOfCores','NumberOfLogicalProcessors'))
        if ($processors.Count) {
            $snapshot.cpu = Combine $processors.Name
            $n = ($processors | Measure-Object -Property NumberOfCores -Sum).Sum
            if ($n) { $snapshot.cores = [string]$n }
            $n = ($processors | Measure-Object -Property NumberOfLogicalProcessors -Sum).Sum
            if ($n) { $snapshot.threads = [string]$n }
        }
        $cards = @(Read-Class Win32_VideoController @('Name','DriverVersion','CurrentHorizontalResolution','CurrentVerticalResolution','CurrentRefreshRate'))
        if ($cards.Count) {
            $snapshot.gpu = Combine $cards.Name
            $snapshot.driver = Combine $cards.DriverVersion
            $snapshot.display = Combine @($cards | ForEach-Object {
                if ($_.CurrentHorizontalResolution -and $_.CurrentVerticalResolution) {
                    $hz = if ($_.CurrentRefreshRate -gt 1 -and $_.CurrentRefreshRate -lt 2000) { ' @ ' + $_.CurrentRefreshRate + ' Hz' } else { '' }
                    [string]$_.CurrentHorizontalResolution + ' × ' + $_.CurrentVerticalResolution + $hz
                }
            })
        }
        $sticks = @(Read-Class Win32_PhysicalMemory @('Capacity','ConfiguredClockSpeed'))
        $snapshot.modules = Combine @($sticks | ForEach-Object {
            if ($_.Capacity) {
                $speed = if ($_.ConfiguredClockSpeed) { ' @ ' + $_.ConfiguredClockSpeed + ' MHz (CIM)' } else { '' }
                (Format-GiB $_.Capacity) + ' GiB' + $speed
            }
        })
        $drives = @(Read-Class Win32_DiskDrive @('Model','Size','InterfaceType'))
        $snapshot.disks = Combine @($drives | ForEach-Object {
            $size = if ($_.Size) { ' ' + (Format-GiB $_.Size) + ' GiB' } else { '' }
            if ($_.Model) { [string]$_.Model + ' ' + $_.InterfaceType + $size }
        })
        $vol = Read-Class Win32_LogicalDisk @('DeviceID','Size','FreeSpace') | Where-Object DeviceID -eq $env:SystemDrive | Select-Object -First 1
        if ($vol -and $vol.Size) {
            $snapshot.systemVolume = Format-GiB $vol.Size
            if ($null -ne $vol.FreeSpace) { $snapshot.free = Format-GiB $vol.FreeSpace }
        }
        ConvertTo-Json -InputObject $snapshot -Compress
        """;

    internal static Dictionary<string, string> Parse(string json)
    {
        if (json.Length > 32_768) throw new InvalidDataException("硬件读取返回过大。");
        using var parsed = JsonDocument.Parse(json, new JsonDocumentOptions { MaxDepth = 3 });
        var output = new Dictionary<string, string>();
        if (parsed.RootElement.ValueKind != JsonValueKind.Object) throw new InvalidDataException("硬件读取格式不符。");
        foreach ((string key, _) in Fields)
        {
            if (!parsed.RootElement.TryGetProperty(key, out JsonElement raw) || raw.ValueKind != JsonValueKind.String) continue;
            string value = new((raw.GetString() ?? "").Where(c => !char.IsControl(c)
                && CharUnicodeInfo.GetUnicodeCategory(c) != UnicodeCategory.Format).Take(240).ToArray());
            if (!string.IsNullOrWhiteSpace(value)) output[key] = value.Trim();
        }
        if (output.Count == 0) throw new InvalidDataException("系统未提供可用的 CIM 数据。请检查 Windows 管理规范服务和权限。");
        return output;
    }

    internal static string Text(Dictionary<string, string> data, bool showChecks = true)
    {
        var text = new StringBuilder();
        foreach (var (key, label) in Fields)
        {
            if (!showChecks && !data.ContainsKey(key)) continue;
            text.AppendLine($"{label}    {data.GetValueOrDefault(key, "系统未提供")}");
        }
        if (!showChecks) return text.ToString();
        text.AppendLine().AppendLine("本地检查 · 根据当前读数");
        bool Number(string key, out double number) =>
            double.TryParse(data.GetValueOrDefault(key), NumberStyles.AllowDecimalPoint, CultureInfo.InvariantCulture, out number);
        if (Number("memory", out var ram) && ram > 0 && Number("available", out var available) && available <= ram)
            text.AppendLine($"可用内存占比 {available / ram:P0}" + (available / ram < 0.1
                ? "，建议在任务管理器检查内存占用后再复测。" : "。"));
        if (Number("systemVolume", out var total) && total > 0 && Number("free", out var free) && free <= total)
            text.AppendLine($"系统卷剩余 {free / total:P0}" + (free < 10 || free / total < .1
                ? "，请先检查可清理的文件，重要文件应另行备份。" : "。"));
        if (data.TryGetValue("gpu", out string? gpu) && (gpu.Contains("Basic Display", StringComparison.OrdinalIgnoreCase)
            || gpu.Contains("基本显示")))
            text.AppendLine("检测到通用显示适配器。建议核对系统更新和厂商驱动后再做图形测试。");
        text.AppendLine("容量按 1 GiB = 1024³ 字节换算。CIM 字段可能因权限、虚拟化或驱动限制而缺失。");
        return text.ToString();
    }
}
