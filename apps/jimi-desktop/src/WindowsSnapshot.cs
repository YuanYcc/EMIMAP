using System.ComponentModel;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Text.Json;
using Microsoft.Win32;

namespace JimiMaster;

/// <summary>优先保留 CIM 结果，只有缺项才读取本机 API，所有路径共用相同的硬件白名单。</summary>
internal sealed record WindowsSnapshot(Dictionary<string, string> Fields, string[] NativeFields, bool Compatibility)
{
    [StructLayout(LayoutKind.Sequential)]
    private struct MemoryStatus
    {
        internal uint Length;
        public uint MemoryLoad;
        public ulong TotalPhysical, AvailablePhysical, TotalPageFile, AvailablePageFile;
        public ulong TotalVirtual, AvailableVirtual, AvailableExtendedVirtual;
    }

    [DllImport("kernel32.dll")]
    [DefaultDllImportSearchPaths(DllImportSearchPath.System32)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool GlobalMemoryStatusEx(ref MemoryStatus status);

    [DllImport("kernel32.dll")]
    [DefaultDllImportSearchPaths(DllImportSearchPath.System32)]
    private static extern uint GetActiveProcessorCount(ushort groupNumber);

    internal static bool InCompatibilityLayer()
    {
        if (!NativeLibrary.TryLoad("ntdll.dll", typeof(WindowsSnapshot).Assembly, DllImportSearchPath.System32, out var lib)) return false;
        try { return NativeLibrary.TryGetExport(lib, "wine_get_version", out _); }
        finally { NativeLibrary.Free(lib); }
    }

    private static bool MissingSource(Exception error) => error is Win32Exception or IOException or
        UnauthorizedAccessException or InvalidOperationException or InvalidDataException or JsonException or
        System.Security.SecurityException or TimeoutException or DllNotFoundException or EntryPointNotFoundException;

    private static string GiB(double bytes) => (bytes / 1_073_741_824d).ToString("0.00", CultureInfo.InvariantCulture);

    internal static async Task<WindowsSnapshot> Read(CancellationToken token, bool includeCim = true)
    {
        Dictionary<string, string> data;
        try { data = includeCim ? await SystemTasks.ReadHardware(token).ConfigureAwait(false) : new(); }
        catch (Exception e) when (MissingSource(e)) { data = new(); }
        token.ThrowIfCancellationRequested();
        var added = new List<string>();
        void Add(string key, string? value)
        {
            if (string.IsNullOrWhiteSpace(value) || data.ContainsKey(key)) return;
            data[key] = value.Length <= 240 ? value.Trim() : value[..240].Trim();
            added.Add(key);
        }
        void Optional(Action read)
        {
            token.ThrowIfCancellationRequested();
            try { read(); }
            catch (Exception e) when (MissingSource(e)) { /* 缺项留空 */ }
        }
        Add("os", RuntimeInformation.OSDescription + " · " + RuntimeInformation.OSArchitecture);
        if (!data.ContainsKey("threads")) Optional(() =>
        {
            uint count = GetActiveProcessorCount(ushort.MaxValue);
            if (count > 0) Add("threads", count.ToString(CultureInfo.InvariantCulture));
        });
        if (!data.ContainsKey("cpu")) Optional(() =>
        {
            using var processor = Registry.LocalMachine.OpenSubKey(@"HARDWARE\DESCRIPTION\System\CentralProcessor\0", false);
            Add("cpu", processor?.GetValue("ProcessorNameString") as string);
        });
        if (!data.ContainsKey("memory") || !data.ContainsKey("available")) Optional(() =>
        {
            var memory = new MemoryStatus { Length = (uint)Marshal.SizeOf<MemoryStatus>() };
            if (!GlobalMemoryStatusEx(ref memory) || memory.TotalPhysical == 0) return;
            Add("memory", GiB(memory.TotalPhysical));
            Add("available", GiB(memory.AvailablePhysical));
        });
        if (!data.ContainsKey("systemVolume") || !data.ContainsKey("free")) Optional(() =>
        {
            var root = Path.GetPathRoot(Environment.SystemDirectory);
            if (string.IsNullOrEmpty(root)) return;
            var volume = new DriveInfo(root);
            if (!volume.IsReady || volume.TotalSize <= 0) return;
            Add("systemVolume", GiB(volume.TotalSize));
            Add("free", GiB(volume.AvailableFreeSpace));
        });
        token.ThrowIfCancellationRequested();
        var clean = HardwareReport.Parse(JsonSerializer.Serialize(data));
        return new WindowsSnapshot(clean, added.Where(clean.ContainsKey).ToArray(), InCompatibilityLayer());
    }

    internal string Describe(bool scanned = true)
    {
        string source = NativeFields.Length == 0 ? "Windows CIM" :
            (!scanned ? "基础字段来自 Windows 本机接口" : NativeFields.Length == Fields.Count ? "未获得 CIM 数据，以下字段来自 Windows 本机接口" : "本机接口补充了以下 CIM 缺项") +
            "  " + string.Join("、", NativeFields.Select(HardwareReport.Label));
        return (Compatibility ? "兼容环境报告，不能代表 Windows 真机。\n" : "") + source;
    }
}
