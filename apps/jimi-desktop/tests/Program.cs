using JimiMaster;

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
var progress = new Progress<string>(Console.WriteLine);
var initial = Directory.GetFiles(Path.GetTempPath(), "jimi-bench-*.tmp");
string actual = await NativeBenchmark.Run(progress);
Console.WriteLine(actual);
Check(actual.Contains("临时卷写入刷新") && !actual.Contains(Path.GetTempPath(), StringComparison.Ordinal), "measured I/O without local paths");
Check(Directory.GetFiles(Path.GetTempPath(), "jimi-bench-*.tmp").Except(initial).Count() == 0, "temporary files removed");
Check((await NativeBenchmark.Run(progress, withDisk:false)).Contains("已跳过"), "opt out of disk test");
bool cancelled = false;
try { await NativeBenchmark.Run(progress, new CancellationToken(true)); }
catch (OperationCanceledException) { cancelled = true; }
Check(cancelled, "cancelled before benchmark");
