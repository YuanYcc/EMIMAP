using static JimiMaster.NativeStyles;

namespace JimiMaster;

internal sealed partial class MainForm
{
    private void ShowReport(string section)
    {
        if (!sections.ContainsKey(section)) return;
        // 打开时冻结已完成的结果，后台操作结束不会替换当前正在阅读或复制的内容。
        var reports = new Dictionary<string, string>(sections);
        using var window = new Form();
        window.SuspendLayout();
        window.AutoScaleDimensions = new SizeF(96F, 96F);
        window.AutoScaleMode = AutoScaleMode.Dpi;
        window.Text = "检测报告 · 基米大师";
        window.Icon = Icon;
        window.Font = UiFont(10);
        window.ClientSize = new Size(Math.Min(824, Math.Max(600, (int)(Width / ScaleOf(this)) - 100)), Math.Min(676, Math.Max(433, (int)(Height / ScaleOf(this)) - 94)));
        window.MinimumSize = new Size(565, 412);
        window.StartPosition = FormStartPosition.CenterParent;
        window.MinimizeBox = false;
        window.BackColor = Paper;

        var page = new SurfacePanel
        {
            Dock = DockStyle.Fill,
            Scene = (g, w, h) =>
            {
                g.TextLine("检测报告", 25, 16, 195, 37, 23, Ink, true);
                g.TextLine("本次会话的最近成功结果", 26, 53, w - 52, 23, 13, Secondary);
                g.Glyph(Symbol.Shield, 25, h - 46, 18, Good);
                g.TextLine("分享前请核对设备信息和个人模型输出", 51, h - 57, w - 192, 39, 13, Secondary);
            }
        };
        var body = new SurfacePanel { Card = true };
        var content = new Readout("报告内容");
        body.Controls.Add(content);
        body.Arrange = (w, h) => content.Place(23, 18, w - 46, h - 40);
        var buttons = new Dictionary<string, AppButton>();
        var copied = new AppButton("复制本页", Symbol.Copy, Tone.Edge, 118);
        var close = new AppButton("关闭", Symbol.None, Tone.Solid, 94) { DialogResult = DialogResult.Cancel };
        void Pick(string title)
        {
            section = title;
            foreach (var entry in buttons)
            {
                entry.Value.Selected = entry.Key == title;
                entry.Value.Invalidate();
            }
            content.AccessibleName = title;
            content.Text = reports[title].TrimEnd();
            content.Select(0, 0);
            content.ScrollToCaret();
            copied.Text = "复制本页";
        }
        copied.Click += (_, _) => copied.Text = CopyOutput(reports[section]) ? "已复制" : "请重试";
        foreach (string title in reports.Keys)
        {
            var (label, glyph) = title switch
            {
                "配置快照" => ("设备配置", Symbol.Device),
                "原生基准测试" => ("性能测试", Symbol.Speed),
                "WinSAT 图形测试" => ("图形测试", Symbol.Video),
                _ => ("个人 AI", Symbol.Spark)
            };
            var button = new AppButton(label, glyph, Tone.Tab, 130, () => Pick(title));
            buttons.Add(title, button);
            page.Controls.Add(button);
        }
        page.Controls.AddRange([body, copied, close]);
        page.Arrange = (w, h) =>
        {
            float x = 23, step = Math.Min((w - 46) / buttons.Count, 134);
            foreach (var button in buttons.Values) { button.Place(x, 87, step - 6, 39); x += step; }
            copied.Place(w - 148, 24, 125, 41);
            body.Place(22, 137, w - 44, h - 211);
            close.Place(w - 117, h - 58, 94, 39);
        };
        window.CancelButton = close;
        window.Controls.Add(page);
        Pick(section);
        window.ResumeLayout(true);
        window.Shown += (_, _) => FitScreen(window);
        window.ShowDialog(this);
    }
}
