using JimiMaster;
using System.Text.Json;

static void Check(bool ok, string test)
{
    if (!ok) throw new Exception(test);
    Console.WriteLine("PASS  " + test);
}
static bool Rejects(Action run)
{
    try { run(); return false; }
    catch (Exception e) when (e is ArgumentException or InvalidDataException) { return true; }
}

if (args is ["--script"]) { Console.WriteLine(HardwareReport.Script); return; }
var sample = new NativeRates(120.25, 320.5, 8, 2200, 498.75, 2010);
var at = DateTimeOffset.FromUnixTimeMilliseconds(1782921600000);
if (args is ["--sample"]) { Console.WriteLine(sample.ToPortableJson(at, false)); return; }
using (var doc = JsonDocument.Parse(sample.ToPortableJson(at, true)))
{
    var root = doc.RootElement;
    Check(root.EnumerateObject().Count() == 7 && root.GetProperty("format").GetString() == "emimap.native-bench" &&
          root.GetProperty("version").GetInt32() == 1 && root.GetProperty("suite").GetString() == "Jimi-1" &&
          root.GetProperty("compatibility").GetBoolean() && root.GetProperty("workers").GetInt32() == 8 &&
          root.GetProperty("at").GetInt64() == at.ToUnixTimeMilliseconds(), "performance-only export preserves workload, environment class and time");
    var rates = root.GetProperty("rates");
    Check(rates.EnumerateObject().Count() == 6 && rates.GetProperty("cpu").GetDouble() == 120.25 &&
          rates.GetProperty("parallel").GetDouble() == 320.5 && rates.GetProperty("memory").GetDouble() == 2200 &&
          rates.GetProperty("graphics").ValueKind == JsonValueKind.Null &&
          rates.GetProperty("read").GetDouble() == 2010 && rates.GetProperty("write").GetDouble() == 498.75, "portable measurements match displayed units");
}
foreach (var bad in new[] {sample with { Read = null }, sample with { Cpu = double.NaN }, sample with { ParallelCpu = -1 },
         sample with { Write = double.PositiveInfinity }, sample with { Memory = 1e15 }, sample with { Workers = 9 }})
    Check(Rejects(() => bad.ToPortableJson(at, false)), "refuse inconsistent measurement");
Check((sample with { Read = null, Write = null }).ToPortableJson(at, false).Contains("\"read\":null"), "skipped volume remains missing");
if (args is ["--local", var model])
{
    string text = await PersonalAssistant.Interpret(PersonalAssistant.Endpoint(PersonalAssistant.Local, "", model),
        "", model, "测试数据\n物理内存 GiB  8.00\n逻辑处理器  4\n系统卷可用 GiB  5.00", CancellationToken.None);
    Check(text.Length > 10, "user's local model, synthetic fields");
    Console.WriteLine(text);
    return;
}
var snapshot = HardwareReport.Parse("""
    {"cpu":"Example\nCPU","serial":"PRIVATE","name":"PRIVATE","memory":"8.00","available":"0.35","systemVolume":"160.00","free":"0.00","gpu":"Microsoft Basic Display Adapter"}
    """);
string report = HardwareReport.Text(snapshot);
Check(snapshot.Count == 6 && snapshot["cpu"] == "ExampleCPU" && !report.Contains("PRIVATE"), "hardware allowlist and control characters");
Check(report.Contains("系统未提供") && report.Contains("通用显示") && report.Contains("可清理") && report.Contains("任务管理器"), "local checks");
Check(!HardwareReport.Text(snapshot, false).Contains("系统未提供"), "personal prompt omits missing fields");
Check(Rejects(() => HardwareReport.Parse("{}")) && Rejects(() => HardwareReport.Parse("[]")), "blocked reads");
Check(Rejects(() => PersonalAssistant.Endpoint("http://invalid.test/v1", "sample", "m")), "no cleartext keys");
Check(Rejects(() => PersonalAssistant.Endpoint("https://invalid.test/v1", "", "m")), "no hosted credentials");
Check(Rejects(() => PersonalAssistant.Endpoint(PersonalAssistant.Local, "sample", "m")), "no cloud key for local provider");
Check(PersonalAssistant.Endpoint(PersonalAssistant.Local, "", "model").AbsolutePath == "/v1/chat/completions", "Ollama v1");
Check(PersonalAssistant.Parse("""{"choices":[{"message":{"content":"<think>excluded</think>可见文本"}}]}""") == "可见文本", "visible reply only");
Check(Rejects(() => PersonalAssistant.Parse("""{"choices":[]}""")), "malformed response");
Check(PersonalAssistant.Parse("""{"choices":[{"message":{"content":"**核对字段**"}}]}""") == "核对字段", "no markdown markers in Windows plain-text display");
var interpreted = PersonalAssistant.Report("物理内存 GiB    17.59", "约 17.59 GB");
Check(interpreted.StartsWith("本次发送的原始读数") && interpreted.Contains("17.59 GB") && interpreted.Contains("单位不等同"), "preserve units with warning for model discrepancy");
Check(!PersonalAssistant.Report("可用内存 GiB    5.2", "剩余 5.2 GiB").Contains("单位不等同"), "keep matching units");
var progress = new Progress<string>(Console.WriteLine);
var initial = Directory.GetFiles(Path.GetTempPath(), "jimi-bench-*.tmp");
var first = await NativeBenchmark.RunDetailed(progress);
string actual = first.Details;
Check(first.Rates is { Cpu: > 0, ParallelCpu: > 0, Memory: > 0, Read: > 0, Write: > 0 }, "typed measurements for all five displayed fields");
Check(first.Rates.Compare(null).Contains("基线") && first.Rates.Compare(first.Rates).Contains("0.0%"), "benchmark session comparison");
Check(first.Rates.Compare(first.Rates with { Workers = 30 }).Contains("并发数不同"), "different parallelism is never compared");
Console.WriteLine(actual);
Check(actual.Contains("临时卷写入刷新") && !actual.Contains(Path.GetTempPath(), StringComparison.Ordinal), "measured I/O without local paths");
Check(Directory.GetFiles(Path.GetTempPath(), "jimi-bench-*.tmp").Except(initial).Count() == 0, "temporary files removed");
Check((await NativeBenchmark.Run(progress, withDisk: false)).Contains("已跳过"), "opt out of disk test");
bool cancelled = false;
try { await NativeBenchmark.Run(progress, new CancellationToken(true)); }
catch (OperationCanceledException) { cancelled = true; }
Check(cancelled, "cancelled before benchmark");
string histories = OperationHistory.Format(new[] {
    """{"at":"2026-03-06T10:09:00+00:00","action":"首次","status":"完成","other":"NEVER"}""",
    "bad",
    """{"at":"2026-03-07T10:09:00+00:00","action":"第二次","status":"取消"}""",
});
Check(histories.StartsWith("2026-03-07") && histories.Contains("第二次") && histories.Contains("首次")
    && histories.Contains("略过") && !histories.Contains("NEVER"), "safe readable operation history");

var local = Directory.CreateTempSubdirectory("jimi-path-");
try
{
    string tool = Path.Combine(local.FullName, "git.exe");
    File.WriteAllText(tool, "example file, must never be executed");
    string env = string.Join(Path.PathSeparator, new[] { "relative", "//example.test/folder", local.FullName, local.FullName });
    string checks = LocalTools.Inspect(env);
    Check(checks.Contains(tool) && checks.Contains("未在检查路径中找到") && !checks.Contains("example.test"), "read-only path inspection with installed and missing tools");
    Check(LocalTools.Inspect(null).Contains("未在检查路径中找到"), "empty PATH");
}
finally { local.Delete(true); }
var filtered = OperationHistory.Read(new[] { "{\"at\":\"2026-03-07T10:09:00+00:00\",\"action\":\"最近记录\",\"status\":\"取消\"}", "broken" });
Check(filtered.Items.Count == 1 && filtered.Skipped == 1 && filtered.Summary("取消").Contains("最近记录") &&
      !filtered.Summary("完成").Contains("最近记录"), "history filters and damaged rows");
