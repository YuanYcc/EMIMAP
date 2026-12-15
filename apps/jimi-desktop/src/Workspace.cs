using System.Drawing.Drawing2D;

namespace JimiMaster;

internal sealed partial class MainForm
{
    private static readonly Color Rail = Color.FromArgb(16, 37, 65);
    private static readonly Color Paper = Color.FromArgb(244, 247, 251);
    private static readonly Color Line = Color.FromArgb(212, 225, 240);
    private static readonly Color Muted = Color.FromArgb(79, 101, 129);
    private readonly Panel navigation = new() { Dock = DockStyle.Left, BackColor = Rail, Width = 170 };
    private readonly Panel pages = new() { Dock = DockStyle.Fill, BackColor = Paper };
    private readonly List<Button> links = new();
    private readonly List<Control> views = new();
    private readonly ComboBox reports = new() { DropDownStyle = ComboBoxStyle.DropDownList, AccessibleName = "选择已完成的报告", Width = 178 };
    private readonly ProgressBar progress = new() { Dock = DockStyle.Top, Height = 3, Visible = false, Style = ProgressBarStyle.Marquee };
    private readonly TableLayoutPanel measurements = new() { Dock = DockStyle.Fill, ColumnCount = 4, RowCount = 1, Margin = Padding.Empty };
    private readonly List<(Label Title, Label Value, Label Unit)> readings = new();
    private readonly bool compatibility = WindowsSnapshot.InCompatibilityLayer();
    private NativeRates? lastRates;
    private int currentPage;

    private void BuildWorkspace()
    {
        AutoScaleDimensions = new SizeF(96F, 96F);
        AutoScaleMode = AutoScaleMode.Dpi;
        ClientSize = new Size(1100, 706);
        MinimumSize = new Size(744, 540);
        BackColor = Paper;
        Font = UiFont(10);
        var icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        if (icon != null) Icon = icon;
        var brand = new PictureBox { Location = new Point(18, 22), Size = new Size(35, 35), Image = Icon?.ToBitmap(), SizeMode = PictureBoxSizeMode.Zoom };
        navigation.Controls.AddRange([
            brand,
            new Label { Text = "基米大师", AutoSize = true, Font = new Font(Font.FontFamily, 15, FontStyle.Bold), ForeColor = Color.White, Location = new Point(58, 23) },
            new Label { Text = "EMIMAP   /   0.4", AutoSize = true, Font = new Font(Font.FontFamily, 9, FontStyle.Bold), ForeColor = Color.FromArgb(149, 184, 225), Location = new Point(20, 67) },
            new Label { Text = "Windows  x64\n" + (compatibility ? "兼容环境" : "本机工具"), ForeColor = Color.FromArgb(180, 206, 236), Dock = DockStyle.Bottom, Padding = new Padding(18, 0, 4, 0), Height = 70 },
        ]);
        var footer = new Panel { Dock = DockStyle.Bottom, Height = 54, BackColor = Color.White, Padding = new Padding(12, 8, 26, 8) };
        status.Dock = DockStyle.Fill;
        status.ForeColor = Muted;
        status.TextAlign = ContentAlignment.MiddleLeft;
        status.Padding = new Padding(14, 0, 0, 0);
        stop.FlatStyle = FlatStyle.Flat;
        stop.ForeColor = Accent;
        stop.FlatAppearance.BorderColor = Line;
        footer.Controls.AddRange([status, stop]);
        Controls.AddRange([pages, progress, footer, navigation]);
        for (int i = 0; i < 4; ++i)
        {
            measurements.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 25));
            var tile = new Panel { Dock = DockStyle.Fill, BackColor = Color.White, Padding = new Padding(13, 9, 8, 9),
                Margin = new Padding(0, 0, i == 3 ? 0 : 10, 14) };
            var title = new Label { Dock = DockStyle.Top, ForeColor = Muted, Height = 20, Font = new Font(Font.FontFamily, 9), AutoEllipsis = true };
            var value = new Label { Dock = DockStyle.Fill, ForeColor = Dark, Font = new Font(Font.FontFamily, 15, FontStyle.Bold),
                AutoEllipsis = true, TextAlign = ContentAlignment.MiddleLeft };
            var unit = new Label { Dock = DockStyle.Bottom, ForeColor = Muted, Height = 19, Font = new Font(Font.FontFamily, 8.5f), AutoEllipsis = true };
            tile.Controls.AddRange([value, title, unit]);
            readings.Add((title, value, unit));
            measurements.Controls.Add(tile, i, 0);
        }
        SetReadings("逻辑线程", Environment.ProcessorCount.ToString(), "当前进程可用",
            "系统架构", System.Runtime.InteropServices.RuntimeInformation.OSArchitecture.ToString(), "系统报告",
            "测试轮次", "3", "CPU 与内存中位数",
            "并行上限", "8", "按可用线程分配");
    }

    // 避免只支持西文的等宽字体。在非中文 Windows 上优先选用已安装的中文字体。
    internal static Font UiFont(float size)
    {
        foreach (string name in new[] { "Microsoft YaHei UI", "Microsoft YaHei", "Noto Sans CJK SC", "DengXian", "SimSun" })
        {
            try { using var family = new FontFamily(name); return new Font(family, size); }
            catch (ArgumentException) { }
        }
        return new Font(SystemFonts.MessageBoxFont!.FontFamily, size);
    }

    private void SetReadings(params string[] cells)
    {
        for (int i = 0; i < readings.Count; i++)
        {
            var (title, value, note) = readings[i];
            title.Text = cells[i * 3];
            value.Text = cells[i * 3 + 1];
            note.Text = cells[i * 3 + 2];
        }
    }

    private void ShowHardware(WindowsSnapshot state)
    {
        string Get(string name) => state.Fields.GetValueOrDefault(name, "—");
        SetReadings("逻辑处理器", Get("threads"), "系统报告",
            "物理内存", Get("memory"), "GiB",
            "可用内存", Get("available"), "GiB",
            "系统卷剩余", Get("free"), "GiB");
    }

    private void ShowRates(NativeRates rates) =>
        SetReadings("单线程", rates.Cpu.ToString("0.0"), "百万次 / 秒",
            $"并行 · {rates.Workers} 任务", rates.ParallelCpu.ToString("0.0"), "百万次 / 秒",
            "内存复制", rates.Memory.ToString("0.0"), "MiB / 秒",
            "临时卷写入", rates.Write?.ToString("0.0") ?? "—", rates.Write.HasValue ? "MiB / 秒" : "未测得");

    private async Task<string> RunBenchmark(CancellationToken token)
    {
        var reporter = new Progress<string>(msg => { if (busy && running?.Token == token && !token.IsCancellationRequested) status.Text = msg; });
        var measured = await NativeBenchmark.RunDetailed(reporter, token, includeDisk.Checked);
        token.ThrowIfCancellationRequested();
        var comparison = measured.Rates.Compare(lastRates);
        lastRates = measured.Rates;
        ShowRates(measured.Rates);
        return (compatibility ? "兼容环境实测，不能代表 Windows 真机。\n" : "") + measured.Details + "\n\n" + comparison;
    }

    private void SelectPage(int index)
    {
        currentPage = index;
        for (int i = 0; i < links.Count; i++)
        {
            links[i].BackColor = i == index ? Color.FromArgb(24, 93, 185) : Rail;
            links[i].ForeColor = i == index ? Color.White : Color.FromArgb(192, 215, 242);
            views[i].Visible = i == index;
        }
        views[index].BringToFront();
    }

    protected override bool ProcessCmdKey(ref Message msg, Keys keys)
    {
        if (keys == (Keys.Control | Keys.Tab) || keys == (Keys.Control | Keys.Shift | Keys.Tab))
        {
            int step = (keys & Keys.Shift) == 0 ? 1 : -1;
            SelectPage((currentPage + step + links.Count) % links.Count);
            links[currentPage].Focus();
            return true;
        }
        return base.ProcessCmdKey(ref msg, keys);
    }

    private (FlowLayoutPanel Buttons, RichTextBox Output) AddPage(string label, string detail)
    {
        int index = views.Count;
        var link = new NavigationButton(index)
        {
            Text = label, FlatStyle = FlatStyle.Flat, Location = new Point(11, 116 + index * 56), Size = new Size(148, 46),
            TextAlign = ContentAlignment.MiddleLeft, Padding = new Padding(39, 0, 0, 0), Cursor = Cursors.Hand,
        };
        link.FlatAppearance.BorderSize = 0;
        link.FlatAppearance.MouseOverBackColor = Color.FromArgb(42, 88, 146);
        link.Click += (_, _) => SelectPage(index);
        links.Add(link);
        navigation.Controls.Add(link);

        var grid = new TableLayoutPanel { Dock = DockStyle.Fill, ColumnCount = 1, RowCount = 4,
            Padding = new Padding(24, 21, 24, 18), Visible = index == 0 };
        grid.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100));
        grid.RowStyles.Add(new RowStyle(SizeType.AutoSize));
        grid.RowStyles.Add(new RowStyle(SizeType.AutoSize));
        grid.RowStyles.Add(new RowStyle(SizeType.Absolute, index == 0 ? 112 : 0));
        grid.RowStyles.Add(new RowStyle(SizeType.Percent, 100));
        var intro = new TableLayoutPanel { ColumnCount = 1, RowCount = 2, AutoSize = true, Dock = DockStyle.Fill, Margin = new Padding(0, 0, 0, 10) };
        intro.Controls.Add(new Label { Text = label, AutoSize = true, Font = new Font(Font.FontFamily, 18, FontStyle.Bold), ForeColor = Dark, Margin = new Padding(0, 0, 0, 6) });
        intro.Controls.Add(new Label { Text = detail, AutoSize = true, Dock = DockStyle.Fill, ForeColor = Muted });
        var buttons = new FlowLayoutPanel { Dock = DockStyle.Fill, AutoSize = true, WrapContents = true, Margin = new Padding(0, 0, 0, 12) };
        toolbars.Add(buttons);
        var output = new RichTextBox
        {
            Dock = DockStyle.Fill, ReadOnly = true, WordWrap = true, BorderStyle = BorderStyle.None,
            BackColor = Color.White, ForeColor = Dark, Font = new Font(Font.FontFamily, 10.5f), DetectUrls = false, AccessibleName = label + "输出",
        };
        var body = new Panel { Dock = DockStyle.Fill, BackColor = Color.White, Margin = Padding.Empty, Padding = new Padding(18, 12, 18, 14) };
        var row = new Panel { Dock = DockStyle.Top, Height = 43 };
        var heading = new Label { Text = index == 0 ? "本机报告" : "操作结果", Font = new Font(Font.FontFamily, 11, FontStyle.Bold),
            ForeColor = Dark, AutoSize = true, Location = new Point(0, 5) };
        row.Controls.Add(heading);
        if (index == 0)
        {
            // 低高度或高缩放的设备给可滚动报告留足空间，即使工具栏换行也能看到结果。
            var expand = new Button { Text = "收起概览", Location = new Point(88, 0), AutoSize = true,
                ForeColor = Accent, BackColor = Color.White, FlatStyle = FlatStyle.Flat, Cursor = Cursors.Hand };
            expand.FlatAppearance.BorderSize = 0;
            bool? requested = null;
            void Reflow()
            {
                float scale = DeviceDpi / 96f;
                bool show = requested ?? grid.ClientSize.Height >= 525 * scale;
                float height = show ? (float)Math.Round(112 * scale) : 0;
                if (grid.RowStyles[2].Height != height) grid.RowStyles[2].Height = height;
                measurements.Visible = show;
                expand.Text = show ? "收起概览" : "展开概览";
            }
            grid.SizeChanged += (_, _) => Reflow();
            expand.Click += (_, _) => { requested = grid.RowStyles[2].Height == 0; Reflow(); };
            grid.DpiChangedAfterParent += (_, _) => Reflow();
            row.Controls.Add(expand);
            var picker = new FlowLayoutPanel { FlowDirection = FlowDirection.RightToLeft, Dock = DockStyle.Right, Width = 200 };
            picker.Controls.Add(reports);
            reports.Visible = false;
            reports.SelectedIndexChanged += (_, _) =>
            {
                if (reports.SelectedItem is not string key || !sections.TryGetValue(key, out string? text)) return;
                output.Text = text;
                if (key == "原生基准测试" && lastRates != null) ShowRates(lastRates);
                else if (snapshot != null) ShowHardware(snapshot);
                else if (lastRates != null) ShowRates(lastRates);
            };
            row.Controls.Add(picker);
            grid.Controls.Add(measurements, 0, 2);
        }
        body.Controls.Add(output);
        body.Controls.Add(row);
        grid.Controls.Add(intro, 0, 0);
        grid.Controls.Add(buttons, 0, 1);
        grid.Controls.Add(body, 0, 3);
        views.Add(grid);
        pages.Controls.Add(grid);
        output.Text = index switch
        {
            0 => (compatibility ? "当前是兼容环境，结果仅供交互验证。\n\n" : "") +
                "读取硬件  ·  查看处理器、显卡、内存、磁盘与驱动。缺失的项目会单独标明。\n\n" +
                "运行原生测试  ·  接通电源，关闭高负载程序。再次测试可对比本次会话中的上一次结果。\n\n" +
                "个人 AI 解读  ·  读取硬件后，自选要发送的配置字段并核对个人接口。",
            1 => "先读取并选择网卡，再核对当前 DNS。修改配置前会请求确认并保存恢复快照。\n\n远程连接期间请慎重操作，以免网络中断。",
            2 => "检查开发工具可查看已安装程序的位置。输入需求可从本机规则获取建议。\n\n安装软件前，请核对软件 ID 与来源。",
            _ => "刷新可查看最近 150 条本机操作记录。历史仅记录时间、操作名称和状态。"
        };
        return (buttons, output);
    }

    private void ShowSection(string action)
    {
        reports.BeginUpdate();
        try
        {
            reports.Items.Clear();
            foreach (string name in sections.Keys) reports.Items.Add(name);
            reports.Visible = true;
            reports.SelectedItem = action;
        }
        finally { reports.EndUpdate(); }
    }

    private sealed class NavigationButton(int index) : Button
    {
        protected override void OnPaint(PaintEventArgs e)
        {
            base.OnPaint(e);
            Graphics g = e.Graphics;
            var state = g.Save();
            g.SmoothingMode = SmoothingMode.AntiAlias;
            float scale = DeviceDpi / 96f;
            g.TranslateTransform(14 * scale, Height / 2f - 9 * scale);
            g.ScaleTransform(scale, scale);
            using var pen = new Pen(ForeColor, 1.6f) { LineJoin = LineJoin.Round, StartCap = LineCap.Round, EndCap = LineCap.Round };
            switch (index)
            {
                case 0:
                    g.DrawRectangle(pen, 1, 2, 17, 12);
                    g.DrawLine(pen, 5, 17, 14, 17);
                    g.DrawLine(pen, 9.5f, 14, 9.5f, 17);
                    break;
                case 1:
                    g.DrawEllipse(pen, 1, 1, 17, 17);
                    g.DrawEllipse(pen, 6, 1, 7, 17);
                    g.DrawLine(pen, 1, 9.5f, 18, 9.5f);
                    break;
                case 2:
                    g.DrawLines(pen, new PointF[] { new(2, 4), new(7, 9), new(2, 14) });
                    g.DrawLine(pen, 9, 14, 17, 14);
                    break;
                default:
                    g.DrawEllipse(pen, 1, 1, 17, 17);
                    g.DrawLines(pen, new PointF[] { new(9, 5), new(9, 10), new(13, 12) });
                    break;
            }
            g.Restore(state);
        }
    }
}
