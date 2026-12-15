using System.Diagnostics.CodeAnalysis;
using static JimiMaster.NativeStyles;

namespace JimiMaster;

// 官方多行 Edit 只显示纯文本，不把外部进程、文件或模型输出解释成 RTF 或链接。
internal sealed class Readout : TextBox
{
    internal Readout(string description)
    {
        AccessibleName = description;
        WordWrap = true; ReadOnly = true; Multiline = true;
        BorderStyle = BorderStyle.None;
        Font = UiFont(10.8f);
        BackColor = Surface; ForeColor = Ink;
        ScrollBars = ScrollBars.Vertical;
    }

    [AllowNull]
    public override string Text
    {
        get => base.Text;
        set
        {
            base.Text = (value ?? "").ReplaceLineEndings("\r\n");
            if (IsHandleCreated) { Select(0, 0); ScrollToCaret(); }
        }
    }
}

internal static class Inputs
{
    internal static SurfacePanel Wrap(Control parent, Control input, string title)
    {
        var frame = new SurfacePanel
        {
            BackColor = Surface,
            AccessibleName = title,
            Scene = (g, w, h) =>
            g.Box(Surface, .7f, .7f, w - 1.4f, h - 1.4f, 10, input.Focused ? Blue : Border)
        };
        input.AccessibleName = title;
        input.BackColor = Surface;
        input.ForeColor = Ink;
        input.Font = UiFont(10.5f);
        if (input is TextBox text) text.BorderStyle = BorderStyle.None;
        input.GotFocus += (_, _) => frame.Invalidate();
        input.LostFocus += (_, _) => frame.Invalidate();
        frame.Arrange = (w, h) =>
        {
            var height = input.PreferredSize.Height;
            input.SetBounds(Unit(frame, 10), (frame.ClientSize.Height - height) / 2,
                Math.Max(0, frame.ClientSize.Width - Unit(frame, 20)), height);
        };
        frame.Controls.Add(input);
        parent.Controls.Add(frame);
        return frame;
    }
}

// 保留系统菜单的方向键、回车、Esc 和屏幕阅读器支持。
internal sealed class ChoiceButton<T> : AppButton where T : class
{
    private readonly Func<T, string> display;
    private readonly string empty;
    private readonly ContextMenuStrip menu = new();
    internal T? SelectedItem { get; private set; }
    internal IReadOnlyList<T> Items { get; private set; } = Array.Empty<T>();
    internal event EventHandler? SelectionChanged;
    internal ChoiceButton(string empty, Func<T, string> display) : base(empty, Symbol.Down, Tone.Edge, 207)
    {
        this.display = display;
        this.empty = empty;
        AccessibleRole = AccessibleRole.DropList;
        Click += (_, _) => ShowChoices();
        KeyDown += (_, e) =>
        {
            if (e.KeyCode == Keys.Down) { ShowChoices(); e.Handled = true; }
        };
    }
    private void SelectValue(T? value)
    {
        SelectedItem = value;
        Text = value == null ? empty : display(value);
        AccessibleName = empty + "    " + Text;
        SelectionChanged?.Invoke(this, EventArgs.Empty);
    }
    internal void SetChoices(IReadOnlyList<T> choices, bool first = false)
    {
        Items = choices;
        SelectValue(first ? Items.FirstOrDefault() : null);
    }
    private void ShowChoices()
    {
        if (Items.Count == 0) return;
        foreach (var prior in menu.Items.Cast<ToolStripItem>().ToArray()) prior.Dispose();
        menu.Items.Clear();
        menu.BackColor = Surface;
        menu.Font = Font;
        menu.MinimumSize = new Size(Width, 0);
        foreach (var choice in Items)
        {
            var item = new ToolStripMenuItem(display(choice))
            {
                Checked = EqualityComparer<T>.Default.Equals(choice, SelectedItem),
                BackColor = Surface,
                ForeColor = Ink,
                Padding = new Padding(7),
                AutoToolTip = false
            };
            item.Click += (_, _) => SelectValue(choice);
            menu.Items.Add(item);
        }
        menu.Show(this, 0, Height);
    }
    protected override void Dispose(bool disposing) { if (disposing) menu.Dispose(); base.Dispose(disposing); }
}
