using System.ComponentModel;
using System.Drawing.Drawing2D;
using static JimiMaster.NativeStyles;

namespace JimiMaster;

internal sealed class SurfacePanel : Panel
{
    [DesignerSerializationVisibility(DesignerSerializationVisibility.Hidden)]
    internal bool Card { get; init; }
    [DesignerSerializationVisibility(DesignerSerializationVisibility.Hidden)]
    internal bool Bar { get; init; }
    [DesignerSerializationVisibility(DesignerSerializationVisibility.Hidden)]
    internal Action<Graphics, float, float>? Scene { get; init; }
    [DesignerSerializationVisibility(DesignerSerializationVisibility.Hidden)]
    internal Action<float, float>? Arrange { get; set; }

    internal SurfacePanel()
    {
        SetStyle(ControlStyles.ResizeRedraw | ControlStyles.OptimizedDoubleBuffer | ControlStyles.AllPaintingInWmPaint, true);
        TabStop = false;
    }

    protected override void OnLayout(LayoutEventArgs levent)
    {
        base.OnLayout(levent);
        float scale = ScaleOf(this);
        if (ClientSize.Width >= 4 && ClientSize.Height >= 4) Arrange?.Invoke(ClientSize.Width / scale, ClientSize.Height / scale);
    }

    protected override void OnPaint(PaintEventArgs e)
    {
        base.OnPaint(e);
        if (Card || Scene != null) PaintControl(this, e.Graphics, BackColor, PaintPanel);
    }

    private void PaintPanel(Graphics g)
    {
        var state = g.Save();
        Render(g);
        float scale = ScaleOf(this), w = Width / scale, h = Height / scale;
        g.ScaleTransform(scale, scale);
        if (Card && w > 20 && h > 20)
        {
            g.Box(Color.FromArgb(Night ? 18 : 7, 5, 25, 55), 1, 3, w - 2, h - 3, 18);
            g.Box(Surface, .5f, .5f, w - 1, h - 3, 18, Border);
        }
        if (w > 20 && h > 20) Scene?.Invoke(g, w, h);
        g.Restore(state);
    }
}

internal enum Tone { Soft, Solid, Ghost, Glass, White, Edge, Tab, Icon, Stop }

internal class AppButton : Button
{
    private bool hover, down;
    [DesignerSerializationVisibility(DesignerSerializationVisibility.Hidden)]
    internal Symbol Symbol { get; set; }
    [DesignerSerializationVisibility(DesignerSerializationVisibility.Hidden)]
    internal Tone Tone { get; set; }
    [DesignerSerializationVisibility(DesignerSerializationVisibility.Hidden)]
    internal bool Selected { get; set; }
    [DesignerSerializationVisibility(DesignerSerializationVisibility.Hidden)]
    internal bool Compact { get; set; }
    [DesignerSerializationVisibility(DesignerSerializationVisibility.Hidden)]
    internal bool HideGlyph { get; set; }
    internal int DesiredWidth { get; }

    internal AppButton(string text, Symbol glyph, Tone tone, int width, Action? onClick = null)
    {
        SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.ResizeRedraw |
                 ControlStyles.OptimizedDoubleBuffer | ControlStyles.Opaque, true);
        Text = text;
        AccessibleName = text;
        Symbol = glyph;
        Tone = tone;
        DesiredWidth = width;
        TabStop = true;
        AutoSize = false;
        FlatStyle = FlatStyle.Flat;
        FlatAppearance.BorderSize = 0;
        BackColor = Color.White;
        UseVisualStyleBackColor = false;
        Cursor = Cursors.Hand;
        Size = new Size(width, 40);
        Margin = new Padding(0, 0, 8, 8);
        if (onClick != null) Click += (_, _) => onClick();
    }
    protected override void OnTextChanged(EventArgs e) { base.OnTextChanged(e); AccessibleName = Text; Invalidate(); }
    protected override void OnMouseEnter(EventArgs e) { base.OnMouseEnter(e); hover = true; Invalidate(); }
    protected override void OnMouseLeave(EventArgs e) { base.OnMouseLeave(e); hover = down = false; Invalidate(); }
    protected override void OnMouseDown(MouseEventArgs e) { base.OnMouseDown(e); down = true; Invalidate(); }
    protected override void OnMouseUp(MouseEventArgs e) { base.OnMouseUp(e); down = false; Invalidate(); }
    protected override void OnGotFocus(EventArgs e) { base.OnGotFocus(e); Invalidate(); }
    protected override void OnLostFocus(EventArgs e) { base.OnLostFocus(e); down = false; Invalidate(); }

    protected override void OnPaint(PaintEventArgs e)
    {
        PaintControl(this, e.Graphics, Surface, PaintButton);
    }

    private void PaintButton(Graphics g)
    {
        var state = g.Save();
        Render(g);
        float scale = ScaleOf(this), w = Width / scale, h = Height / scale;
        g.ScaleTransform(scale, scale);
        // Flat 按钮在部分显卡或兼容环境不会替派生类清空缓冲区。
        // 画出按钮实际位置下的渐变，消除滚动、主题切换和禁用时的残影。
        if (Tone is Tone.White or Tone.Glass && Parent is Control pane)
        {
            g.TranslateTransform(-Left / scale, -Top / scale);
            InstrumentArt.Fill(g, pane.Width / scale, pane.Height / scale);
            g.TranslateTransform(Left / scale, Top / scale);
        }
        else g.Clear(Parent is SurfacePanel { Card: false, Bar: false } ? Paper : Surface);
        if (down && Enabled) g.TranslateTransform(0, 1);
        bool hot = (hover || down) && Enabled;
        var fg = Ink;
        Color bg = Color.Transparent;
        Color? border = null;
        float size = Tone == Tone.Ghost ? 13 : 14;
        bool bold = Tone is Tone.Solid or Tone.White || Selected;
        switch (Tone)
        {
            case Tone.Tab:
                fg = Selected || hot ? Blue : Secondary;
                bg = Selected ? Tint : hot ? Shade : Color.Transparent;
                break;
            case Tone.Icon:
                bg = hot ? Tint : Color.Transparent; fg = hot ? Blue : Secondary; break;
            case Tone.Solid:
                bg = Hex(hot ? 0x0753BD : 0x1166E0); fg = Color.White; break;
            case Tone.Soft:
                bg = hot ? (Night ? Hex(0x25487C) : Hex(0xDCEBFF)) : Tint; fg = Blue; break;
            case Tone.Edge:
                bg = hot ? Tint : Surface; fg = hot ? Blue : Ink; border = hot ? Blue : Border; break;
            case Tone.Ghost:
                bg = hot ? Tint : Color.Transparent; fg = Blue; break;
            case Tone.White:
                bg = hot ? Hex(0xDEF2FF) : Color.White; fg = Hex(0x105BC5); break;
            case Tone.Glass:
                bg = Color.FromArgb(hot ? 76 : 45, Color.White); fg = Color.White;
                border = Color.FromArgb(88, Color.White); break;
            case Tone.Stop:
                bg = hot ? Red : Surface; fg = hot ? Surface : Red; border = Red; break;
        }
        if (!Enabled)
        {
            if (Tone is Tone.White or Tone.Glass) { fg = Color.FromArgb(180, Color.White); bg = Color.FromArgb(25, Color.White); }
            else { fg = Faint; bg = Shade; border = Border; }
        }
        g.Box(bg, 1, 1, w - 2, h - 2, Math.Min(11, h * .31f), border);
        if (Focused && ShowFocusCues)
        {
            using var path = Outline(3, 3, w - 6, h - 6, 8);
            using var focusPen = new Pen(fg, 1.2f) { DashStyle = DashStyle.Dot };
            g.DrawPath(focusPen, path);
        }
        bool textOnly = Symbol == Symbol.None || HideGlyph;
        bool iconOnly = !textOnly && (Compact || Tone == Tone.Icon || Text.Length == 0);
        bool trailing = Symbol is Symbol.Next or Symbol.Arrow;
        float icon = Tone == Tone.Icon ? 20 : Tone == Tone.Ghost ? 16 : 18;
        float gap = textOnly ? 0 : 7;
        if (Symbol == Symbol.Down)
        {
            g.Glyph(Symbol, w - 34, (h - 16) / 2, 16, fg);
            g.TextLine(Text, 14, 0, w - 53, h, 14, fg);
        }
        else if (iconOnly) g.Glyph(Symbol, (w - icon) / 2, (h - icon) / 2, icon, fg);
        else if (textOnly) g.TextLine(Text, 3, 0, w - 6, h, size, fg, bold, StringAlignment.Center);
        else
        {
            float label = Math.Min(w - icon - gap - 4, Text.Sum(c => c < 128 ? size * .56f : size) + 3);
            float left = (w - label - gap - icon) / 2;
            g.Glyph(Symbol, trailing ? left + label + gap : left, (h - icon) / 2, icon, fg);
            g.TextLine(Text, trailing ? left : left + gap + icon, 0, label + 2, h, size, fg, bold, StringAlignment.Center);
        }
        g.Restore(state);
    }
}
