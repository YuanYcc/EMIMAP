using System.Drawing.Drawing2D;
using static JimiMaster.NativeStyles;

namespace JimiMaster;

internal sealed partial class MainForm
{
    private readonly Panel pages = new() { Dock = DockStyle.Fill, AutoScroll = true };
    private readonly List<AppButton> links = new();
    private readonly List<Control> views = new();
    private readonly List<AppButton> actions = new();
    private readonly ToolTip hints = new() { InitialDelay = 550, ReshowDelay = 160 };
    private readonly bool compatibility = WindowsSnapshot.InCompatibilityLayer();
    private int currentPage;
    private AppButton appearance = null!, save = null!;
    private Bitmap? brand;

    private void BuildWorkspace()
    {
        AutoScaleDimensions = new SizeF(96F, 96F);
        AutoScaleMode = AutoScaleMode.Dpi;
        var area = Screen.FromPoint(Cursor.Position).WorkingArea;
        ClientSize = new Size(Math.Min(1170, Math.Max(area.Width - 72, 780)), Math.Min(768, Math.Max(590, area.Height - 66)));
        MinimumSize = new Size(766, 550);
        DoubleBuffered = true;
        Font = UiFont(10);
        var icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        if (icon != null) Icon = icon;
        using (var stream = typeof(MainForm).Assembly.GetManifestResourceStream("JimiMaster.Icon.png"))
            if (stream != null) { using var original = new Bitmap(stream); brand = new Bitmap(original); }
        var header = new SurfacePanel
        {
            Dock = DockStyle.Top,
            Height = 76,
            Bar = true,
            Scene = (g, w, h) =>
            {
                g.Clear(Surface);
                if (brand != null) g.DrawImage(brand, 26, 18, 40, 40);
                g.TextLine("基米大师", 78, 10, 110, 33, 20, Ink, true);
                g.TextLine("E M I M A P", 79, 40, 100, 19, 10, Faint, true, StringAlignment.Near, true);
                g.Rule(0, h - 1, w, h - 1);
            }
        };
        var sections = new (string Name, Symbol Glyph, int Width)[] {
            ("设备概览", Symbol.Device,121), ("性能测试",Symbol.Speed,121),
            ("网络与 DNS",Symbol.Net,135), ("开发助手",Symbol.Terminal,121), ("操作历史",Symbol.History,121)
        };
        foreach (var section in sections)
        {
            int id = links.Count;
            var link = new AppButton(section.Name, section.Glyph, Tone.Tab, section.Width, () => SelectPage(id));
            hints.SetToolTip(link, section.Name + "  Ctrl+" + (id + 1));
            header.Controls.Add(link);
            links.Add(link);
        }
        appearance = new AppButton("切换外观", Symbol.Moon, Tone.Icon, 40, () => { Night = !Night; ApplyPalette(); });
        save = new AppButton("导出报告", Symbol.Download, Tone.Edge, 125, () =>
        {
            try { SaveReport(); }
            catch (Exception e) { MessageBox.Show(this, e.Message, "导出失败"); }
        });
        hints.SetToolTip(appearance, "切换浅色或深色");
        hints.SetToolTip(save, "导出当前会话的检测和跑分报告");
        header.Controls.AddRange([appearance, save]);
        header.Arrange = (w, h) =>
        {
            bool compact = w < 1010;
            float buttonWidth = compact ? 43 : 125;
            save.Compact = compact;
            save.Place(w - 25 - buttonWidth, 17, buttonWidth, 42);
            appearance.Place(w - 77 - buttonWidth, 17, 40, 42);
            float space = w - 88 - buttonWidth - 188;
            float step = Math.Min(126, space / 5);
            float x = 184 + Math.Max(0, space - step * 5) / 2;
            for (int i = 0; i < links.Count; i++)
            {
                var link = links[i];
                link.HideGlyph = step < 111;
                link.Place(x + i * step, 17, step - 3, 42);
            }
        };
        var footer = new SurfacePanel
        {
            Dock = DockStyle.Bottom,
            Height = 47,
            Scene = (g, w, h) =>
            {
                g.Glyph(Symbol.Shield, w - 191, 13, 18, Good);
                g.TextLine(compatibility ? "兼容环境 · 本机处理" : "Windows · 本机处理", w - 163, 5, 154, 34, 13, Secondary);
                g.Disc(busy ? Blue : Good, 32, 22, 4);
            }
        };
        footer.Controls.AddRange([status, stop]);
        footer.Arrange = (w, h) =>
        {
            status.Place(47, 0, w - 368, 43);
            stop.Place(w - 294, 3, 84, 36);
        };
        Controls.AddRange([pages, header, footer]);
        BuildDevice();
        BuildPerformance();
        pages.SizeChanged += (_, _) => FitViews();
        DpiChanged += (_, _) => BeginInvoke(() => { FitScreen(this); FitViews(); });
        FormClosed += (_, _) => { hints.Dispose(); brand?.Dispose(); };
    }

    private void FinishWorkspace()
    {
        ApplyPalette();
        SelectPage(0);
        Shown += async (_, _) =>
        {
            FitScreen(this);
            FitViews();
            await Scan(false);
        };
    }

    private void FitViews()
    {
        if (views.Count == 0 || pages.ClientSize.Width < 200) return;
        int minimum = Unit(pages, 428);
        int width = pages.Width - (pages.Height < minimum ? SystemInformation.VerticalScrollBarWidth : 0);
        pages.SuspendLayout();
        pages.AutoScroll = pages.Height < minimum;
        pages.AutoScrollMinSize = pages.AutoScroll ? new Size(0, minimum) : Size.Empty;
        foreach (var view in views)
            view.Bounds = new Rectangle(0, pages.AutoScrollPosition.Y, width, Math.Max(pages.Height, minimum));
        pages.ResumeLayout();
    }

    private void SelectPage(int index)
    {
        currentPage = index;
        pages.AutoScrollPosition = Point.Empty;
        for (int i = 0; i < links.Count; i++)
        {
            links[i].Selected = i == index;
            links[i].Invalidate();
            views[i].Visible = i == index;
        }
        if (index == 4) RefreshHistory();
        views[index].BringToFront();
        FitViews();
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
        if ((keys & Keys.Modifiers) == Keys.Control && (keys & Keys.KeyCode) is >= Keys.D1 and <= Keys.D5)
        {
            SelectPage((int)(keys & Keys.KeyCode) - (int)Keys.D1);
            links[currentPage].Focus();
            return true;
        }
        return base.ProcessCmdKey(ref msg, keys);
    }

    private void ApplyPalette()
    {
        BackColor = Paper;
        status.ForeColor = Secondary;
        appearance.Symbol = Night ? Symbol.Sun : Symbol.Moon;
        void Colorize(Control parent)
        {
            foreach (Control c in parent.Controls)
            {
                if (c is AppButton) continue;
                c.BackColor = c is TextBoxBase or ComboBox or FlowLayoutPanel or ListBox || c.Parent is SurfacePanel { Card: true } && c is SurfacePanel ? Surface : Paper;
                c.ForeColor = c == status ? Secondary : Ink;
                Colorize(c);
            }
        }
        Colorize(this);
        Invalidate(true);
    }
    private void RefreshWorkspace()
    {
        foreach (var action in actions) action.Enabled = !busy;
        save.Enabled = !busy && sections.Count > 0;
        UpdateDevice();
        UpdatePerformance();
        UpdateUtilities();
        Invalidate(true);
    }

    private void Register(Control view)
    {
        view.Visible = false;
        views.Add(view);
        pages.Controls.Add(view);
    }
    private AppButton ActionButton(Control parent, string label, Symbol glyph, Tone tone, int width, Func<Task> action)
    {
        var button = new AppButton(label, glyph, tone, width);
        button.Click += async (_, _) =>
        {
            if (busy) return;
            try { await action(); }
            catch (Exception e) { MessageBox.Show(this, e.Message, label, MessageBoxButtons.OK, MessageBoxIcon.Warning); }
        };
        parent.Controls.Add(button);
        actions.Add(button);
        return button;
    }

    private bool CopyOutput(string text)
    {
        if (text.Length == 0) return false;
        try { Clipboard.SetText(text); status.Text = "已复制到系统剪贴板"; return true; }
        catch (System.Runtime.InteropServices.ExternalException) { status.Text = "剪贴板暂不可用，请选中文字后重试"; return false; }
    }
}
