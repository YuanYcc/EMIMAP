namespace JimiMaster;

// 每次独立确认。没有服务器密钥、自动请求或写入磁盘的配置。
internal sealed class PersonalDialog : Form
{
    private readonly TextBox root = new() { Text = PersonalAssistant.Local, Dock = DockStyle.Fill, MaxLength = 512 };
    private readonly TextBox model = new() { PlaceholderText = "填写自己已安装的模型名", Dock = DockStyle.Fill, MaxLength = 120 };
    private readonly TextBox key = new() { UseSystemPasswordChar = true, PlaceholderText = "本机 Ollama 留空", Dock = DockStyle.Fill, MaxLength = 512 };
    private readonly string report;
    internal Uri? Approved { get; private set; }
    internal Task<string> Ask(CancellationToken token) =>
        PersonalAssistant.Interpret(Approved!, key.Text.Trim(), model.Text.Trim(), report, token);

    internal PersonalDialog(Dictionary<string, string> snapshot)
    {
        report = HardwareReport.Text(snapshot, false);
        Text = "个人 AI · 解读硬件";
        Font = new Font("Microsoft YaHei UI", 10);
        ClientSize = new Size(670, 550);
        MinimumSize = new Size(540, 460);
        StartPosition = FormStartPosition.CenterParent;
        MinimizeBox = false;
        var layout = new TableLayoutPanel
        {
            Dock = DockStyle.Fill, ColumnCount = 2, RowCount = 6, Padding = new Padding(16),
            BackColor = Color.White,
        };
        layout.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
        layout.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100));
        for (int i = 0; i < 6; i++) layout.RowStyles.Add(new RowStyle(i == 4 ? SizeType.Percent : SizeType.AutoSize, 100));
        var note = new Label { Dock = DockStyle.Fill, AutoSize = true, Padding = new Padding(0, 0, 0, 12),
            Text = "请核对以下字段。仅在确认后直连所填的个人模型，费用由你承担。\n支持本机 Ollama 和 OpenAI 兼容接口。密钥只用于本次请求。" };
        layout.Controls.Add(note, 0, 0);
        layout.SetColumnSpan(note, 2);
        void Field(int row, string label, Control input)
        {
            layout.Controls.Add(new Label { Text = label, AutoSize = true, Anchor = AnchorStyles.Left }, 0, row);
            input.AccessibleName = label;
            layout.Controls.Add(input, 1, row);
        }
        Field(1, "接口根地址", root);
        Field(2, "模型名称", model);
        Field(3, "个人密钥", key);
        var preview = new RichTextBox { Text = report, DetectUrls = false, Dock = DockStyle.Fill,
            ReadOnly = true, BackColor = Color.FromArgb(244, 248, 253), Margin = new Padding(3, 12, 3, 12) };
        layout.Controls.Add(preview, 0, 4);
        layout.SetColumnSpan(preview, 2);
        var actions = new FlowLayoutPanel { FlowDirection = FlowDirection.RightToLeft, Dock = DockStyle.Fill, AutoSize = true };
        var run = new Button { Text = "确认发送以上配置", AutoSize = true };
        var cancel = new Button { Text = "取消", DialogResult = DialogResult.Cancel, AutoSize = true };
        run.Click += (_, _) =>
        {
            try
            {
                Approved = PersonalAssistant.Endpoint(root.Text, key.Text.Trim(), model.Text.Trim());
                DialogResult = DialogResult.OK;
            }
            catch (ArgumentException e) { MessageBox.Show(this, e.Message, "请检查设置"); }
        };
        actions.Controls.AddRange([run, cancel]);
        layout.Controls.Add(actions, 0, 5);
        layout.SetColumnSpan(actions, 2);
        CancelButton = cancel;
        Controls.Add(layout);
    }
}
