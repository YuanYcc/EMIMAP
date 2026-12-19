using static JimiMaster.NativeStyles;

namespace JimiMaster;

internal sealed partial class MainForm
{
    private NativeRates? lastRates, previousRates;
    private bool measuredDisk, benchCancelled;
    private DateTimeOffset completed;
    private int? benchStage;
    private AppButton startTest = null!, diskChoice = null!, rateDetails = null!, exportRates = null!, graphics = null!;
    private readonly bool winSatAvailable = File.Exists(Path.Combine(Environment.SystemDirectory, "WinSAT.exe"));
    private SurfacePanel testHeader = null!, ratesPanel = null!, optionsPanel = null!;

    private void BuildPerformance()
    {
        var page = new SurfacePanel();
        testHeader = new SurfacePanel { Scene = DrawTestHeader, AccessibleName = "原生性能测试" };
        startTest = ActionButton(testHeader, "开始测试", Symbol.Play, Tone.White, 142, () => Inspect("原生基准测试", RunBenchmark));
        rateDetails = new AppButton("完整报告", Symbol.Note, Tone.Glass, 128, () => ShowReport("原生基准测试"));
        exportRates = new AppButton("导出读数", Symbol.Download, Tone.Glass, 130, ExportRates);
        hints.SetToolTip(exportRates, "仅保存本次测试读数 JSON，可在 EMIMAP 项目资料库导入比较");
        testHeader.Controls.AddRange([rateDetails, exportRates]);
        testHeader.Arrange = (w, h) =>
        {
            float y = h / 2 + (h < 165 ? 10 : 26);
            startTest.Place(32, y, 140, 43);
            rateDetails.Place(182, y, 131, 43);
            exportRates.Place(323, y, 130, 43);
        };
        ratesPanel = new SurfacePanel { Card = true, Scene = DrawRates, AccessibleName = "性能测试结果" };
        optionsPanel = new SurfacePanel { Card = true, Scene = DrawOptions, AccessibleName = "测试选项" };
        diskChoice = new AppButton("已开启", Symbol.Check, Tone.Soft, 96, () =>
        {
            includeDisk = !includeDisk;
            UpdatePerformance();
            optionsPanel.Invalidate(true);
        });
        optionsPanel.Controls.Add(diskChoice);
        hints.SetToolTip(diskChoice, "切换 32 MiB 临时文件读写测试");
        graphics = ActionButton(optionsPanel, "WinSAT 图形测试", Symbol.Video, Tone.Edge, 196, () =>
            Inspect("WinSAT 图形测试", SystemTasks.GraphicsAssessment));
        optionsPanel.Arrange = (w, h) =>
        {
            diskChoice.Place(w - 116, h < 338 ? 48 : 66, 96, 37);
            graphics.Place(23, h - (h < 338 ? 54 : 69), w - 46, h < 338 ? 39 : 45);
        };
        page.Controls.AddRange([testHeader, ratesPanel, optionsPanel]);
        page.Arrange = (w, h) =>
        {
            float edge = w < 880 ? 20 : 28;
            float gap = h < 515 ? 10 : w < 880 ? 13 : 19;
            float width = w - 2 * edge;
            float start = h < 515 ? 10 : 20;
            float top = Math.Clamp(h - 300, 134, Math.Clamp(h * .31f, 169, 217));
            float y = start + top + gap;
            float right = Math.Clamp(width * .335f, 263, 420);
            testHeader.Place(edge, start, width, top);
            ratesPanel.Place(edge, y, width - right - gap, h - y);
            optionsPanel.Place(w - edge - right, y, right, h - y);
        };
        Register(page);
    }

    private void DrawTestHeader(Graphics g, float w, float h)
    {
        var current = benchStage ?? (lastRates == null ? null : (measuredDisk ? 4 : 3));
        int total = (benchStage != null || lastRates == null ? includeDisk : measuredDisk) ? 4 : 3;
        InstrumentArt.Banner(g, w, h, true, current, total);
        float mid = h / 2, line = w * .62f;
        string headline = benchStage switch
        {
            1 => "测试单线程性能",
            2 => "测试并行性能",
            3 => "测试内存复制",
            4 => "读写临时文件",
            _ => benchCancelled ? "测试已停止" : lastRates == null ? "原生性能测试" : "测试已完成"
        };
        string detail = benchStage != null ? "可随时停止，上一次的结果会保留。" :
            lastRates == null ? "接通电源并关闭高负载程序，获得更稳定的结果。" :
            (benchCancelled ? "上次结果" : "本机实测") + "   /   " + completed.ToString("HH:mm:ss") + "   /   " + (previousRates == null ? "再测一次可对比变化" : "与上次结果对比");
        bool small = h < 165;
        g.TextLine(headline, 32, mid - (small ? 63 : 77), line, small ? 33 : 48, small ? 23 : 30, Color.White, true);
        g.TextLine(detail, 34, mid - 29, line, 29, small ? 13 : 14, Hex(0xDDEEFF));
    }

    private async Task<string> RunBenchmark(CancellationToken token)
    {
        benchCancelled = false;
        var progress = new Progress<string>(message =>
        {
            if (!busy || running?.Token != token || token.IsCancellationRequested) return;
            if (message.Length > 0 && message[0] is >= '1' and <= '4') benchStage = message[0] - '0';
            status.Text = includeDisk ? message : message.Replace("/4", "/3");
            testHeader.Invalidate(true);
        });
        var result = await NativeBenchmark.RunDetailed(progress, token, includeDisk);
        token.ThrowIfCancellationRequested();
        previousRates = lastRates;
        lastRates = result.Rates;
        measuredDisk = includeDisk;
        completed = DateTimeOffset.Now;
        return (compatibility ? "兼容环境实测，不能代表 Windows 真机。\n\n" : "") +
            result.Details + "\n\n" + lastRates.Compare(previousRates);
    }

    private void ExportRates()
    {
        if (busy || lastRates == null) return;
        try
        {
            if (!ActionDialog.Confirm(this, "导出原生读数", $"测试时间 {completed:G}\n\nJSON 仅包含时间、测试套件、是否为兼容环境、并发数和读数。可在 EMIMAP 的项目资料库导入比较。无需上传或登录。", "选择保存位置")) return;
            string json = lastRates.ToPortableJson(completed, compatibility);
            using var dialog = new SaveFileDialog
            {
                Title = "保存原生读数",
                Filter = "EMIMAP JSON|*.json",
                FileName = $"EMIMAP-Jimi-{completed:yyyyMMdd-HHmmss}.json",
            };
            if (dialog.ShowDialog(this) != DialogResult.OK) return;
            File.WriteAllText(dialog.FileName, json, new System.Text.UTF8Encoding(false));
            status.Text = "已保存读数 JSON，可在项目资料库导入比较";
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or ArgumentException or InvalidDataException)
        {
            ActionDialog.Inform(this, "导出失败", e.Message);
        }
    }

    private void UpdatePerformance()
    {
        startTest.Text = lastRates == null ? "开始测试" : "再次测试";
        diskChoice.Enabled = !busy;
        graphics.Enabled = !busy && winSatAvailable;
        graphics.Text = winSatAvailable ? "WinSAT 图形测试" : "未检测到 WinSAT";
        diskChoice.Symbol = includeDisk ? Symbol.Check : Symbol.None;
        diskChoice.Tone = includeDisk ? Tone.Soft : Tone.Edge;
        diskChoice.Text = includeDisk ? "已开启" : "已关闭";
        diskChoice.AccessibleName = "临时卷读写" + diskChoice.Text;
        rateDetails.Enabled = lastRates != null && !busy;
        exportRates.Enabled = lastRates != null && !busy;
        ratesPanel.AccessibleDescription = sections.GetValueOrDefault("原生基准测试", "尚无结果。");
    }

    private void DrawRates(Graphics g, float w, float h)
    {
        g.Header("实测结果", Symbol.Chart);
        g.TextLine(compatibility ? "兼容环境 · 本次会话" : "仅保存在本次会话", w - 205, 14, 180, 36, 12.5f, Secondary, false, StringAlignment.Far);
        bool compact = w < 545;
        float left = compact ? 17 : 25;
        float a = w * .48f, b = w * .724f, c = w - left;
        float labelWidth = compact ? 82 : 129;
        g.Box(Shade, 14, 61, w - 28, 36, 8);
        void Header(string text, float x) => g.TextLine(text, x - labelWidth, 61, labelWidth, 36, 13, Secondary, false, StringAlignment.Far);
        g.TextLine("测试项目", left + 4, 61, 130, 36, 13, Secondary);
        Header("本次", a); Header("上次", b); Header("变化", c - 4);
        float dy = (h - 108) / 5;
        int index = 0;
        void Row(Symbol icon, string title, string unit, double? value, double? earlier, bool disk = false, bool comparable = true)
        {
            float y = 99 + index++ * dy;
            if (index > 1) g.Rule(left, y, w - left, y);
            float offset = compact ? left + 2 : left + 32;
            if (!compact) g.Glyph(icon, left, y + dy / 2 - 9, 18, Faint);
            float maxWidth = a - labelWidth - offset + 9;
            if (dy < 43)
            {
                g.TextLine(title, offset, y + dy / 2 - 16, maxWidth, 17, 12.5f, Ink, true);
                g.TextLine(unit, offset, y + dy / 2, maxWidth, 14, 11, Secondary);
            }
            else
            {
                g.TextLine(title, offset, y + dy / 2 - 19, maxWidth, 21, compact ? 13 : 14, Ink, true);
                g.TextLine(unit, offset, y + dy / 2 + 2, maxWidth, 18, 12, Secondary);
            }
            string noResult = lastRates == null ? "待测试" : disk && !measuredDisk ? "已跳过" : "未完成";
            g.TextLine(value?.ToString("N1") ?? noResult, a - labelWidth, y, labelWidth, dy,
                value.HasValue ? (compact ? 14 : 16) : 13, value.HasValue ? Blue : Faint, value.HasValue, StringAlignment.Far, value.HasValue);
            g.TextLine(earlier?.ToString("N1") ?? "—", b - labelWidth, y, labelWidth, dy, compact ? 13 : 14, Secondary, false, StringAlignment.Far, true);
            bool compare = comparable && earlier > 0 && value.HasValue;
            double change = compare ? value!.Value / earlier!.Value - 1 : 0;
            var tint = Math.Abs(change) < .0005 ? Faint : change > 0 ? Good : Warning;
            string text = compare ? change.ToString("+0.0%;-0.0%;0.0%") : comparable ? "—" : "并发数不同";
            g.TextLine(text, c - 4 - labelWidth, y, labelWidth, dy, compact ? 12 : 13, tint, compare, StringAlignment.Far, comparable);
        }
        var last = lastRates; var previous = previousRates;
        Row(Symbol.Cpu, "CPU 单线程", "M 次/秒", last?.Cpu, previous?.Cpu);
        Row(Symbol.Cards, last == null ? "CPU 并行" : "CPU 并行 ×" + last.Workers, "M 次/秒", last?.ParallelCpu, previous?.ParallelCpu,
            comparable: previous == null || previous.Workers == last?.Workers);
        Row(Symbol.Ram, "内存复制", "MiB/s", last?.Memory, previous?.Memory);
        Row(Symbol.Drive, "临时卷写入", "MiB/s", last?.Write, previous?.Write, true);
        Row(Symbol.Drive, "临时卷读取", "MiB/s", last?.Read, previous?.Read, true);
    }

    private void DrawOptions(Graphics g, float w, float h)
    {
        g.Header("测试设置", Symbol.Speed);
        float span = w - 46;
        if (h < 338)
        {
            g.TextLine("临时卷读写", 24, 47, span - 100, 37, 14, Ink, true);
            g.TextLine("读写 32 MiB，完成后清理。", 24, 87, span, 21, 13, Secondary);
            g.TextLine("读取包含系统缓存。", 24, 108, span, 21, 13, Secondary);
            g.Rule(23, 137, w - 23, 137);
            g.TextLine("计量方法", 24, 141, span, 27, 14, Ink, true);
            g.TextLine("CPU 和内存取三轮中位数。", 24, 169, span, 23, 13, Secondary);
            g.TextLine("与浏览器成绩分开比较。", 24, 192, span, 23, 13, Secondary);
            return;
        }
        g.TextLine("临时卷读写", 24, 65, span - 100, 37, 14.5f, Ink, true);
        g.TextLine("写入 32 MiB，读取后自动清理。", 24, 106, span, 24, 13, Secondary);
        g.TextLine("结果包含系统缓存影响。", 24, 130, span, 24, 13, Secondary);
        g.Rule(23, 167, w - 23, 167);
        g.TextLine("计量方法", 24, 177, span, 34, 14.5f, Ink, true);
        g.TextLine("CPU 和内存取三轮中位数。", 24, 213, span, 23, 13, Secondary);
        g.TextLine("原生和浏览器成绩分开比较。", 24, 236, span, 23, 13, Secondary);
        if (h > 381) g.TextLine(winSatAvailable ? "图形测试由系统 WinSAT 提供。" : "此系统未提供图形测试组件。", 24, h - 107, span, 28, 12.5f, Faint);
    }
}
