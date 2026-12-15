using System.Drawing.Drawing2D;
using System.Globalization;
using static JimiMaster.NativeStyles;

namespace JimiMaster;

internal sealed partial class MainForm
{
    private bool scanned;
    private DateTimeOffset captured;
    private AppButton reportAction = null!, aiAction = null!, scanAction = null!;
    private SurfacePanel hardwareCard = null!, usageCard = null!;

    private Task Scan(bool detailed)
    {
        return Inspect("配置快照", async token =>
        {
            var state = await Task.Run(() => WindowsSnapshot.Read(token, detailed), token);
            token.ThrowIfCancellationRequested();
            captured = DateTimeOffset.Now;
            snapshot = state;
            scanned = detailed;
            return $"读取时间  {captured:g}\n{state.Describe(detailed)}\n\n" + HardwareReport.Text(state.Fields);
        });
    }

    private string Field(string key, string fallback = "未提供") => snapshot?.Fields.GetValueOrDefault(key, fallback) ?? "读取中";
    private static string Friendly(string s) => s.Replace("(R)", "").Replace("(TM)", "").Replace("  ", " ").Trim();

    private void BuildDevice()
    {
        var page = new SurfacePanel();
        var banner = new SurfacePanel
        {
            Scene = (g, w, h) =>
            {
                InstrumentArt.Banner(g, w, h, false);
                float left = 33;
                float line = w < 890 ? w * .516f : w * .562f;
                float mid = h / 2;
                bool small = h < 191;
                if (!small)
                {
                    g.Box(Color.FromArgb(32, Color.White), left, mid - 80, 148, 26, 13, Color.FromArgb(48, Color.White));
                    g.Disc(Hex(0x68E9CB), left + 15, mid - 67, 3.7f);
                    g.TextLine(compatibility ? "兼容环境 · 本机读取" : "Windows · 本机读取", left + 27, mid - 81, 120, 28, 12, Hex(0xE5F5FF));
                }
                string name = snapshot?.Fields.ContainsKey("device") == true ? Field("device") : Friendly(Field("cpu", "本机设备"));
                float px = name.Length > 39 ? 23 : name.Length > 28 ? 26 : 30;
                if (w < 856) px = Math.Min(px, 23);
                g.TextLine(name, left, mid - (small ? 63 : 50), line, small ? 33 : 48, small ? Math.Min(px, 22) : px, Color.White, true);
                var threads = Field("threads", "");
                g.TextLine(Field("os", "Windows") + (threads.Length == 0 ? "" : "    /    " + threads + " 个逻辑处理器"),
                    left + 1, mid - (small ? 30 : 0), line, 27, small ? 13 : 14, Hex(0xD4E7FF));
            }
        };
        scanAction = ActionButton(banner, "详细检测", Symbol.Refresh, Tone.White, 128, () => Scan(true));
        aiAction = ActionButton(banner, "个人 AI 解读", Symbol.Spark, Tone.Glass, 148, Interpret);
        hints.SetToolTip(scanAction, "查询 Windows CIM，检查显卡、驱动、内存条和存储设备");
        hints.SetToolTip(aiAction, "选择字段，再确认是否发送到本人指定的接口");
        banner.Arrange = (w, h) =>
        {
            float y = h / 2 + (h < 191 ? 10 : 40);
            scanAction.Place(32, y, 130, 43);
            aiAction.Place(172, y, 151, 43);
        };
        hardwareCard = new SurfacePanel { Card = true, AccessibleName = "硬件信息", Scene = DrawInformation };
        reportAction = new AppButton("查看报告", Symbol.Next, Tone.Ghost, 103, () => ShowReport("配置快照"));
        hardwareCard.Controls.Add(reportAction);
        hardwareCard.Arrange = (w, h) => reportAction.Place(w - 125, 13, 105, 37);
        usageCard = new SurfacePanel { Card = true, AccessibleName = "资源占用", Scene = DrawUsage };
        var refresh = ActionButton(usageCard, "更新余量", Symbol.Refresh, Tone.Ghost, 104, RefreshUsage);
        usageCard.Arrange = (w, h) => refresh.Place(w - 122, 13, 105, 37);

        var benchEntry = new SurfacePanel
        {
            Card = true,
            Scene = (g, w, h) =>
            {
                g.Box(Tint, 21, h / 2 - 23, 46, 46, 13);
                g.Glyph(Symbol.Speed, 32, h / 2 - 12, 24, Blue);
                g.TextLine("性能测试", 82, h / 2 - 27, w - 174, 29, 16, Ink, true);
                g.TextLine(lastRates == null ? "计算、内存与磁盘" : $"上次单线程  {lastRates.Cpu:0.0} M/s", 82, h / 2 + 2, w - 152, 25, 13, Secondary);
            }
        };
        var jump = new AppButton("前往测试", Symbol.Arrow, Tone.Soft, 46, () => SelectPage(1)) { Compact = true };
        benchEntry.Controls.Add(jump);
        hints.SetToolTip(jump, "打开原生性能测试");
        benchEntry.Arrange = (w, h) => jump.Place(w - 69, h / 2 - 22, 44, 44);
        page.Controls.AddRange([banner, hardwareCard, usageCard, benchEntry]);
        page.Arrange = (w, h) =>
        {
            float edge = w < 880 ? 20 : 28;
            float gap = h < 515 ? 10 : w < 880 ? 13 : 19;
            float size = w - 2 * edge;
            float start = h < 515 ? 10 : 20;
            float top = h < 574 ? Math.Clamp(h - 300, 134, 179) : Math.Clamp(h * .345f, 196, 236);
            float offset = start + top + gap;
            float left = (size - gap) * (w < 910 ? .555f : .575f);
            float right = size - left - gap;
            float rest = h - offset;
            float bench = Math.Clamp(rest * .255f, 68, 110);
            banner.Place(edge, start, size, top);
            hardwareCard.Place(edge, offset, left, rest);
            usageCard.Place(edge + left + gap, offset, right, rest - bench - gap + 1);
            benchEntry.Place(edge + left + gap, h - bench, right, bench);
            jump.TabIndex = 0;
        };
        Register(page);
    }

    private WindowsSnapshot? live;
    private DateTimeOffset refreshed;
    private async Task RefreshUsage()
    {
        // 手动更新本机余量不重新执行 PowerShell，也不覆盖送给用户模型的配置快照。
        await Execute("读取资源余量", null, async () =>
        {
            live = await Task.Run(() => WindowsSnapshot.Read(CancellationToken.None, false));
            refreshed = DateTimeOffset.Now;
            return "";
        });
    }

    private void UpdateDevice()
    {
        if (captured >= refreshed) live = null;
        scanAction.Text = scanned ? "重新检测" : "详细检测";
        aiAction.Enabled = !busy && snapshot != null;
        reportAction.Enabled = sections.ContainsKey("配置快照");
        hardwareCard.AccessibleDescription = snapshot == null ? "正在读取" : HardwareReport.Text(snapshot.Fields);
        var usage = live ?? snapshot;
        usageCard.AccessibleDescription = usage == null ? "正在读取" : $"可用内存 {usage.Fields.GetValueOrDefault("available", "未知")} GiB，系统卷可用 {usage.Fields.GetValueOrDefault("free", "未知")} GiB。";
    }

    private void DrawInformation(Graphics g, float w, float h)
    {
        g.Header("硬件信息", Symbol.Cpu);
        var rows = new (string Key, string Label, Symbol Icon, string Unit)[]{
            ("cpu","处理器",Symbol.Cpu,""),
            ("gpu","显示适配器",Symbol.Video,""),
            ("memory","物理内存",Symbol.Ram," GiB"),
            ("systemVolume","系统卷容量",Symbol.Drive," GiB"),
            ("os","操作系统",Symbol.Device,"")
        };
        float dy = (h - 109) / rows.Length;
        float x = w > 480 ? 158 : 144;
        int i = 0;
        foreach (var (key, label, symbol, unit) in rows)
        {
            float y = 57 + i * dy;
            if (i++ > 0) g.Rule(25, y, w - 25, y);
            g.Glyph(symbol, 25, y + dy / 2 - 9, 18, Faint);
            g.TextLine(label, 54, y, x - 59, dy, 13.5f, Secondary);
            bool has = snapshot?.Fields.ContainsKey(key) == true;
            string content = has ? Friendly(Field(key)) + unit :
                snapshot == null ? "读取中" : key == "gpu" && !scanned ? "详细检测后查看" : "系统未提供";
            if (w < 441 && key == "os") content = content.Replace("Microsoft ", "");
            g.TextLine(content, x, y, w - 20 - x, dy, 14, has ? Ink : Faint, has && key == "memory");
        }
        string source = snapshot == null ? "读取中" : !scanned ? "Windows 本机接口" :
            snapshot.NativeFields.Length == snapshot.Fields.Count ? "本机接口 · CIM 不可用" :
            snapshot.NativeFields.Length == 0 ? "Windows CIM" : "CIM 与本机接口";
        g.Rule(25, h - 50, w - 25, h - 50);
        g.TextLine(source, 25, h - 49, w - 163, 44, 12, Faint);
        if (snapshot != null) g.TextLine(captured.ToString("HH:mm:ss") + "  读取", w - 146, h - 49, 121, 44, 12, Faint, false, StringAlignment.Far);
    }

    private void DrawUsage(Graphics g, float w, float h)
    {
        g.Header("资源占用", Symbol.Pulse);
        var current = live ?? snapshot;
        var time = live == null ? captured : refreshed;
        var map = current?.Fields;
        bool Read(string key, out double n) => double.TryParse(map?.GetValueOrDefault(key), NumberStyles.AllowDecimalPoint, CultureInfo.InvariantCulture, out n);
        void Gauge(float x, string title, string totalKey, string freeKey, Color color)
        {
            double total = 0, free = 0;
            bool have = Read(totalKey, out total) && total > 0 && Read(freeKey, out free) && free <= total && free >= 0;
            double rate = have ? 1 - free / total : 0;
            int diameter = (int)Math.Clamp(Math.Min(w * .30f, h - 145), 52, 110);
            float center = 55 + (h - 138) / 2;
            if (h < 212) center = 48 + (h - 120) / 2;
            float r = diameter / 2;
            float thickness = diameter > 80 ? 9 : 6;
            using var track = new Pen(Night ? Hex(0x284262) : Hex(0xEAF0F8), thickness);
            g.DrawEllipse(track, x - r, center - r, diameter, diameter);
            if (have && rate > 0)
            {
                using var fill = new Pen(rate > .9 ? Hex(0xF39847) : color, thickness) { StartCap = LineCap.Round, EndCap = LineCap.Round };
                g.DrawArc(fill, x - r, center - r, diameter, diameter, -90, (float)(360 * rate));
            }
            g.TextLine(have ? Math.Round(rate * 100) + "%" : "—", x - r, center - 19, diameter, 38, diameter > 84 ? 23 : diameter > 60 ? 17 : 14, Ink, true, StringAlignment.Center, true);
            g.TextLine(title, x - w / 4, center + r + 10, w / 2, 23, 14, Ink, true, StringAlignment.Center);
            string note = have ? "可用 " + free.ToString("0.#") + " GiB" : "系统未提供";
            g.TextLine(note, x - w / 4, center + r + 35, w / 2, 21, 12.5f, Secondary, false, StringAlignment.Center);
        }
        Gauge(w * .26f, "物理内存", "memory", "available", Hex(0x2585F9));
        Gauge(w * .74f, "系统卷", "systemVolume", "free", Hex(0x1DB4AD));
        if (h > 254 && current != null) g.TextLine("更新于 " + time.ToString("HH:mm:ss"), 12, h - 34, w - 24, 24, 12, Faint, false, StringAlignment.Center);
    }
}
