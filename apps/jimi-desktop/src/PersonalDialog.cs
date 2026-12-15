using static JimiMaster.NativeStyles;

namespace JimiMaster;

// 每次独立确认。没有服务器密钥、自动请求或写入磁盘的配置。
internal sealed class PersonalDialog : Form
{
    private readonly TextBox root = new() { Text = PersonalAssistant.Local, MaxLength = 512 };
    private readonly TextBox model = new() { PlaceholderText = "填写模型名称", MaxLength = 120 };
    private readonly TextBox key = new() { UseSystemPasswordChar = true, PlaceholderText = "本机接口留空", MaxLength = 512 };
    private readonly List<(string Name, ConfigChoice Box)> fields = new();
    private readonly ToolTip hints = new() { InitialDelay = 350, AutoPopDelay = 18000 };
    private string report = "";
    private bool Local => root.Text.Trim().TrimEnd('/') == PersonalAssistant.Local;

    internal Uri? Approved { get; private set; }
    internal async Task<string> Ask(CancellationToken token)
    {
        var text = await PersonalAssistant.Interpret(Approved!, key.Text.Trim(), model.Text.Trim(), report, token);
        return PersonalAssistant.Report(report, text);
    }

    internal PersonalDialog(WindowsSnapshot snapshot)
    {
        SuspendLayout();
        AutoScaleDimensions = new SizeF(96F, 96F);
        AutoScaleMode = AutoScaleMode.Dpi;
        Text = "个人 AI · 解读硬件";
        Font = UiFont(10);
        BackColor = Paper;
        var available = Screen.FromPoint(Cursor.Position).WorkingArea;
        ClientSize = new Size(Math.Clamp(available.Width - 112, 566, 768), Math.Clamp(available.Height - 97, 475, 673));
        MinimumSize = new Size(588, 487);
        StartPosition = FormStartPosition.CenterParent;
        MinimizeBox = false;
        var page = new SurfacePanel
        {
            Dock = DockStyle.Fill,
            BackColor = Paper,
            Scene = (g, w, h) =>
            {
                g.Box(Tint, 24, 17, 46, 46, 14);
                g.Glyph(Symbol.Spark, 34, 26, 26, Blue);
                g.TextLine("个人 AI 解读", 85, 10, w - 106, 35, 22, Ink, true);
                g.TextLine("直连你的模型，密钥仅用于本次请求。远程费用由你承担。", 86, 43, w - 108, 24, 13, Secondary);
                g.Glyph(Symbol.Shield, 26, h - 46, 18, Good);
                g.TextLine(Local ? "直连本机模型" : "直连个人 HTTPS 接口", 53, h - 57, w - 347, 40, 13, Secondary);
            }
        };
        var credentials = new SurfacePanel
        {
            Card = true,
            BackColor = Paper,
            Scene = (g, w, h) =>
            {
                g.TextLine("OpenAI 兼容接口根地址", 22, 10, w - 178, 27, 13.5f, Ink, true);
                g.TextLine("模型名称", 22, 83, w / 2 - 24, 28, 13.5f, Ink, true);
                g.TextLine("个人密钥", w / 2 + 8, 83, w / 2 - 30, 28, 13.5f, Ink, true);
            }
        };
        var endpoint = Inputs.Wrap(credentials, root, "接口根地址");
        var modelRow = Inputs.Wrap(credentials, model, "模型名称");
        var secret = Inputs.Wrap(credentials, key, "个人密钥");
        var reset = new AppButton("使用本机地址", Symbol.Device, Tone.Ghost, 135, () => { root.Text = PersonalAssistant.Local; model.Focus(); });
        credentials.Controls.Add(reset);
        root.TextChanged += (_, _) =>
        {
            // 防止换域名后把前一个服务的密钥发给新服务。
            key.Clear();
            key.Enabled = !Local;
            key.PlaceholderText = Local ? "本机接口留空" : "填写自己的密钥";
            page.Invalidate();
        };
        key.Enabled = !Local;
        credentials.Arrange = (w, h) =>
        {
            endpoint.Place(21, 39, w - 42, 39);
            reset.Place(w - 154, 6, 135, 30);
            modelRow.Place(21, 112, w / 2 - 29, 39);
            secret.Place(w / 2 + 8, 112, w / 2 - 29, 39);
        };
        var options = new SurfacePanel
        {
            Card = true,
            BackColor = Paper,
            Scene = (g, w, h) =>
            {
                g.TextLine("允许发送的配置", 23, 11, 183, 32, 16, Ink, true);
                g.TextLine($"已选 {fields.Count(x => x.Box.Checked)} / {fields.Count}", 172, 12, 130, 31, 13, Secondary);
                g.Rule(22, 55, w - 22, 55);
            }
        };
        var scroller = new Panel { AutoScroll = true, BackColor = Surface, AccessibleName = "选择本次发送的硬件字段" };
        var run = new AppButton("确认发送并解读", Symbol.Spark, Tone.Solid, 174);
        var cancel = new AppButton("取消", Symbol.None, Tone.Edge, 83) { DialogResult = DialogResult.Cancel };
        var clear = new AppButton("清空选择", Symbol.None, Tone.Ghost, 90, () =>
        {
            foreach (var item in fields) item.Box.Checked = false;
        });
        foreach (string name in snapshot.Fields.Keys)
        {
            string label = HardwareReport.Label(name), value = snapshot.Fields[name];
            var option = new ConfigChoice(label, value) { Checked = name is "cpu" or "threads" or "cores" or "memory" or "gpu" or "available" };
            hints.SetToolTip(option, label + Environment.NewLine + value);
            option.CheckedChanged += (_, _) =>
            {
                run.Enabled = fields.Any(x => x.Box.Checked);
                options.Invalidate();
            };
            fields.Add((name, option));
            scroller.Controls.Add(option);
        }
        options.Controls.AddRange([clear, scroller]);
        options.Arrange = (w, h) =>
        {
            clear.Place(w - 110, 11, 89, 33);
            scroller.Place(16, 58, w - 32, h - 74);
            int row = Unit(scroller, 37);
            int width = scroller.Width - (fields.Count * row > scroller.Height ? SystemInformation.VerticalScrollBarWidth : 0);
            scroller.SuspendLayout();
            for (int i = 0; i < fields.Count; i++) fields[i].Box.SetBounds(0, i * row + scroller.AutoScrollPosition.Y, width, row);
            scroller.ResumeLayout();
        };
        page.Controls.AddRange([credentials, options, run, cancel]);
        page.Arrange = (w, h) =>
        {
            credentials.Place(23, 82, w - 46, 171);
            options.Place(23, 265, w - 46, h - 341);
            run.Place(w - 199, h - 60, 176, 43);
            cancel.Place(w - 294, h - 60, 84, 43);
        };
        run.Click += (_, _) =>
        {
            try
            {
                var selected = fields.Where(x => x.Box.Checked).ToDictionary(x => x.Name, x => snapshot.Fields[x.Name]);
                if (selected.Count == 0) throw new ArgumentException("请至少选择一个字段。");
                report = (snapshot.Compatibility ? "以下读数来自兼容环境，不代表真机。\n" : "") + HardwareReport.Text(selected, false);
                Approved = PersonalAssistant.Endpoint(root.Text, key.Text.Trim(), model.Text.Trim());
                if (!Local && MessageBox.Show(this,
                    $"将向 {Approved.GetLeftPart(UriPartial.Authority)} 发送以下内容。\n\n{report}\n确认直连并使用你的个人额度？",
                    "确认远程解读", MessageBoxButtons.OKCancel, MessageBoxIcon.Information, MessageBoxDefaultButton.Button2) != DialogResult.OK) return;
                DialogResult = DialogResult.OK;
            }
            catch (ArgumentException e) { MessageBox.Show(this, e.Message, "请检查设置"); }
        };
        CancelButton = cancel;
        Controls.Add(page);
        Shown += (_, _) => { FitScreen(this); model.Focus(); };
        ResumeLayout(true);
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing) hints.Dispose();
        base.Dispose(disposing);
    }
}

internal sealed class ConfigChoice : CheckBox
{
    private readonly string label, value;

    internal ConfigChoice(string label, string value)
    {
        this.label = label;
        this.value = value;
        SetStyle(ControlStyles.UserPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.AllPaintingInWmPaint | ControlStyles.Opaque, true);
        Text = AccessibleName = label + "    " + value;
        AutoSize = false;
        Cursor = Cursors.Hand;
        TabStop = true;
        CheckedChanged += (_, _) => Invalidate();
        GotFocus += (_, _) => Invalidate();
        LostFocus += (_, _) => Invalidate();
    }
    protected override void OnPaint(PaintEventArgs e)
    {
        PaintControl(this, e.Graphics, Surface, g =>
        {
            Render(g);
            var state = g.Save();
            float s = ScaleOf(this), w = Width / s, h = Height / s;
            g.ScaleTransform(s, s);
            g.Clear(Surface);
            if (Focused) g.Box(Tint, 1, 1, w - 2, h - 2, 7);
            g.Box(Checked ? Blue : Surface, 10, h / 2 - 8, 16, 16, 4, Checked ? Blue : Faint);
            if (Checked) g.Glyph(Symbol.Check, 11, h / 2 - 7, 14, Night ? Paper : Color.White);
            g.TextLine(label, 41, 0, 151, h, 13.5f, Secondary);
            g.TextLine(value, 197, 0, w - 207, h, 13.5f, Ink);
            g.Restore(state);
        });
    }
}
