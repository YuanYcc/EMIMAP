using System.Drawing.Drawing2D;
using System.Drawing.Text;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;

namespace JimiMaster;

/// <summary>只在原生程序内绘制界面。布局以 96 dpi 逻辑像素计，保留系统按钮的键盘和辅助功能。</summary>
internal static class NativeStyles
{
    internal static bool Night { get; set; }
    internal static Color Hex(int rgb) => Color.FromArgb(255, Color.FromArgb(rgb));
    internal static Color Ink => Hex(Night ? 0xEDF5FF : 0x152643);
    internal static Color Secondary => Hex(Night ? 0xB3C6DF : 0x50647F);
    internal static Color Faint => Hex(Night ? 0x94ACC8 : 0x627895);
    internal static Color Border => Hex(Night ? 0x2A405C : 0xE1E9F3);
    internal static Color Paper => Hex(Night ? 0x0C1626 : 0xF1F5FB);
    internal static Color Surface => Hex(Night ? 0x152338 : 0xFFFFFF);
    internal static Color Shade => Hex(Night ? 0x1B2C44 : 0xF5F8FC);
    internal static Color Blue => Hex(Night ? 0x78B9FF : 0x1466DD);
    internal static Color Tint => Hex(Night ? 0x1A3961 : 0xEAF3FF);
    internal static Color Good => Hex(Night ? 0x54DABD : 0x007D68);
    internal static Color Warning => Hex(Night ? 0xFFC67A : 0xA75A02);
    internal static Color Red => Hex(Night ? 0xFF998C : 0xB53937);

    private static readonly string Face = Available("Microsoft YaHei UI", "Microsoft YaHei", "Noto Sans CJK SC", "DengXian", "SimSun");
    private static readonly string Latin = Available("Segoe UI", "Inter", "DejaVu Sans", "Arial");
    private static string Available(params string[] names)
    {
        foreach (string name in names)
        {
            try { using var family = new FontFamily(name); return family.Name; }
            catch (ArgumentException) { }
        }
        return SystemFonts.MessageBoxFont!.FontFamily.Name;
    }

    internal static Font UiFont(float points) => new(Face, points);
    private static readonly bool Compatibility = WindowsSnapshot.InCompatibilityLayer();

    // 部分兼容层的 GDI+ 忽略 AntiAlias。仅对低 DPI 的小区域启用二倍采样。
    internal static void PaintControl(Control owner, Graphics target, Color background, Action<Graphics> scene)
    {
        int width = owner.Width, height = owner.Height;
        if (!Compatibility || owner.DeviceDpi >= 144 || width < 1 || height < 1 || width * height > 440_000)
        {
            scene(target);
            return;
        }
        using var frame = new Bitmap(width * 2, height * 2, System.Drawing.Imaging.PixelFormat.Format32bppPArgb);
        using (var raster = Graphics.FromImage(frame))
        {
            raster.Clear(background);
            raster.ScaleTransform(2, 2);
            scene(raster);
        }
        // 该环境的 DrawImage 缩放同样只取最近像素，按四个样本的均值合并。
        using var result = new Bitmap(width, height, PixelFormat.Format32bppPArgb);
        var src = frame.LockBits(new Rectangle(0, 0, width * 2, height * 2), ImageLockMode.ReadOnly, frame.PixelFormat);
        var dst = result.LockBits(new Rectangle(0, 0, width, height), ImageLockMode.WriteOnly, result.PixelFormat);
        try
        {
            var first = new int[width * 2]; var second = new int[width * 2]; var row = new int[width];
            for (int y = 0; y < height; y++)
            {
                Marshal.Copy(src.Scan0 + 2 * y * src.Stride, first, 0, width * 2);
                Marshal.Copy(src.Scan0 + (2 * y + 1) * src.Stride, second, 0, width * 2);
                for (int x = 0; x < width; x++)
                {
                    int a = first[2 * x], b = first[2 * x + 1], c = second[2 * x], d = second[2 * x + 1];
                    int rb = ((a & 0xff00ff) + (b & 0xff00ff) + (c & 0xff00ff) + (d & 0xff00ff) + 0x20002) >> 2;
                    int green = ((a & 0xff00) + (b & 0xff00) + (c & 0xff00) + (d & 0xff00) + 0x200) >> 2;
                    row[x] = unchecked((int)0xff000000) | (rb & 0xff00ff) | (green & 0xff00);
                }
                Marshal.Copy(row, 0, dst.Scan0 + y * dst.Stride, width);
            }
        }
        finally { frame.UnlockBits(src); result.UnlockBits(dst); }
        target.DrawImageUnscaled(result, 0, 0);
    }

    internal static void Render(Graphics g)
    {
        g.SmoothingMode = SmoothingMode.AntiAlias;
        g.InterpolationMode = InterpolationMode.HighQualityBicubic;
        g.TextRenderingHint = TextRenderingHint.AntiAliasGridFit;
    }
    internal static float ScaleOf(Control c) => c.DeviceDpi / 96f;
    internal static int Unit(Control c, float px) => (int)Math.Round(px * ScaleOf(c));
    internal static void FitScreen(Form form)
    {
        if (form.WindowState != FormWindowState.Normal) return;
        Rectangle area = Screen.FromControl(form).WorkingArea;
        int margin = Unit(form, 8);
        area.Inflate(-margin, -margin);
        var size = new Size(Math.Min(form.Width, area.Width), Math.Min(form.Height, area.Height));
        form.MinimumSize = new Size(Math.Min(form.MinimumSize.Width, area.Width), Math.Min(form.MinimumSize.Height, area.Height));
        form.Bounds = new Rectangle(
            Math.Clamp(form.Left, area.Left, area.Right - size.Width),
            Math.Clamp(form.Top, area.Top, area.Bottom - size.Height),
            size.Width, size.Height);
    }

    internal static void Place(this Control c, float x, float y, float w, float h)
    {
        c.SetBounds(Unit(c, x), Unit(c, y), Math.Max(0, Unit(c, w)), Math.Max(0, Unit(c, h)));
    }

    // DrawString 的像素字体与缩放矩阵共用一套单位，避免高分屏重复放大。
    internal static void TextLine(this Graphics g, string text, float x, float y, float w, float h, float px,
        Color color, bool bold = false, StringAlignment align = StringAlignment.Near, bool latin = false)
    {
        if (w <= 1 || h <= 1 || text.Length == 0) return;
        using var font = new Font(latin ? Latin : Face, px, bold ? FontStyle.Bold : FontStyle.Regular, GraphicsUnit.Pixel);
        using var brush = new SolidBrush(color);
        using var format = new StringFormat(StringFormat.GenericTypographic)
        {
            Alignment = align,
            LineAlignment = StringAlignment.Center,
            Trimming = StringTrimming.EllipsisCharacter,
            FormatFlags = StringFormatFlags.NoWrap
        };
        g.DrawString(text, font, brush, new RectangleF(x, y, w, h), format);
    }
    internal static GraphicsPath Outline(float x, float y, float w, float h, float radius)
    {
        var path = new GraphicsPath();
        float diameter = Math.Min(Math.Min(w, h), radius * 2);
        if (diameter < 1) path.AddRectangle(new RectangleF(x, y, w, h));
        else
        {
            path.AddArc(x, y, diameter, diameter, 180, 90);
            path.AddArc(x + w - diameter, y, diameter, diameter, 270, 90);
            path.AddArc(x + w - diameter, y + h - diameter, diameter, diameter, 0, 90);
            path.AddArc(x, y + h - diameter, diameter, diameter, 90, 90);
            path.CloseFigure();
        }
        return path;
    }
    internal static void Box(this Graphics g, Color color, float x, float y, float w, float h, float radius, Color? border = null)
    {
        if (w <= 0 || h <= 0) return;
        using var path = Outline(x, y, w, h, radius);
        using var brush = new SolidBrush(color);
        g.FillPath(brush, path);
        if (border.HasValue)
        {
            using var pen = new Pen(border.Value, 1);
            g.DrawPath(pen, path);
        }
    }
    internal static void Disc(this Graphics g, Color color, float x, float y, float radius)
    {
        using var brush = new SolidBrush(color);
        g.FillEllipse(brush, x - radius, y - radius, radius * 2, radius * 2);
    }
    internal static void Rule(this Graphics g, float x, float y, float endX, float endY, Color? color = null)
    {
        using var pen = new Pen(color ?? Border, 1);
        g.DrawLine(pen, x, y, endX, endY);
    }
    internal static void Header(this Graphics g, string title, Symbol icon)
    {
        g.Glyph(icon, 24, 22, 21, Blue);
        g.TextLine(title, 56, 14, 192, 36, 17, Ink, true);
    }
    internal static void Glyph(this Graphics g, Symbol icon, float x, float y, float size, Color color)
    {
        if (icon == Symbol.None) return;
        var state = g.Save();
        g.TranslateTransform(x, y);
        g.ScaleTransform(size / 24, size / 24);
        using var p = new Pen(color, 1.8f) { StartCap = LineCap.Round, EndCap = LineCap.Round, LineJoin = LineJoin.Round };
        void Stroke(params int[] v)
        {
            Point[] points = new Point[v.Length / 2];
            for (int i = 0; i < points.Length; i++) points[i] = new Point(v[i * 2], v[i * 2 + 1]);
            g.DrawLines(p, points);
        }
        void Rect(float left, float top, float width, float height, float r = 2)
        {
            using var b = Outline(left, top, width, height, r);
            g.DrawPath(p, b);
        }
        switch (icon)
        {
            case Symbol.Device:
                Rect(2, 3, 20, 14); Stroke(8, 21, 16, 21); Stroke(12, 17, 12, 21); break;
            case Symbol.Speed:
                g.DrawArc(p, 2, 3, 20, 20, 150, 240); Stroke(12, 13, 18, 7); g.Disc(color, 12, 13, 2.2f); Stroke(4, 18, 20, 18); break;
            case Symbol.Net:
                g.DrawEllipse(p, 2, 2, 20, 20); g.DrawEllipse(p, 7, 2, 10, 20); Stroke(2, 12, 22, 12); break;
            case Symbol.Terminal:
                Rect(2, 4, 20, 16); Stroke(6, 9, 9, 12, 6, 15); Stroke(12, 15, 17, 15); break;
            case Symbol.History:
                g.DrawArc(p, 3, 3, 18, 18, 215, 323); Stroke(3, 3, 3, 8, 8, 8); Stroke(12, 7, 12, 12, 16, 14); break;
            case Symbol.Download:
                Stroke(4, 15, 4, 20, 20, 20, 20, 15); Stroke(12, 3, 12, 15); Stroke(7, 10, 12, 15, 17, 10); break;
            case Symbol.Sun:
                g.DrawEllipse(p, 7, 7, 10, 10);
                for (int i = 0; i < 8; i++) { g.RotateAt(45, 12, 12); Stroke(12, 1, 12, 3); }
                break;
            case Symbol.Moon:
                g.DrawBezier(p, 11, 2, 0, 3, -1, 20, 12, 21); g.DrawBezier(p, 12, 21, 17, 21, 20, 18, 21, 15);
                g.DrawBezier(p, 21, 15, 11, 16, 7, 8, 11, 2); break;
            case Symbol.Refresh:
                g.DrawArc(p, 3, 3, 18, 18, 200, 126); g.DrawArc(p, 3, 3, 18, 18, 20, 126);
                Stroke(21, 3, 21, 8, 16, 8); Stroke(3, 21, 3, 16, 8, 16); break;
            case Symbol.Spark:
                Stroke(10, 3, 12, 10, 19, 12, 12, 14, 10, 21, 8, 14, 2, 12, 8, 10, 10, 3); Stroke(19, 2, 19, 8); Stroke(16, 5, 22, 5); break;
            case Symbol.Cpu:
                Rect(5, 5, 14, 14); Rect(9, 9, 6, 6, 1);
                for (int i = 0; i < 4; i++) { Stroke(9, 2, 9, 5); Stroke(15, 2, 15, 5); g.RotateAt(90, 12, 12); }
                break;
            case Symbol.Ram:
                Rect(1.5f, 6, 21, 12); Stroke(5, 10, 5, 14); Stroke(9, 10, 9, 14); Stroke(13, 10, 13, 14);
                Stroke(5, 18, 5, 20); Stroke(9, 18, 9, 20); Stroke(13, 18, 13, 20); Stroke(17, 18, 17, 20); break;
            case Symbol.Drive:
                Rect(2, 12, 20, 8); Stroke(2, 13, 6, 4, 18, 4, 22, 13);
                g.Disc(color, 17, 16, 1); g.Disc(color, 13, 16, 1); break;
            case Symbol.Cards:
                Rect(2, 3, 8, 8); Rect(14, 3, 8, 8); Rect(2, 15, 8, 6); Rect(14, 15, 8, 6); break;
            case Symbol.Board:
                Rect(3, 3, 18, 18); Rect(7, 7, 6, 6, 1); Stroke(17, 7, 17, 17, 7, 17); break;
            case Symbol.Video:
                Rect(2, 5, 20, 14); g.DrawEllipse(p, 5, 9, 6, 6); Stroke(15, 10, 18, 10); Stroke(15, 14, 18, 14); break;
            case Symbol.Check: Stroke(4, 12, 9, 17, 20, 6); break;
            case Symbol.Shield:
                Stroke(12, 2, 21, 6, 21, 11, 19, 17, 12, 22, 5, 17, 3, 11, 3, 6, 12, 2); Stroke(8, 11, 11, 14, 16, 9); break;
            case Symbol.Arrow: Stroke(5, 12, 20, 12); Stroke(14, 6, 20, 12, 14, 18); break;
            case Symbol.Down: Stroke(6, 9, 12, 15, 18, 9); break;
            case Symbol.Next: Stroke(9, 6, 15, 12, 9, 18); break;
            case Symbol.Stop: Rect(5, 5, 14, 14); break;
            case Symbol.Play: Stroke(6, 3, 21, 12, 6, 21, 6, 3); break;
            case Symbol.Chart: Stroke(4, 19, 4, 11); Stroke(12, 19, 12, 4); Stroke(20, 19, 20, 8); break;
            case Symbol.Pulse: Stroke(1, 12, 6, 12, 9, 4, 14, 20, 17, 12, 23, 12); break;
            case Symbol.Note: Rect(4, 2, 16, 20); Stroke(8, 8, 16, 8); Stroke(8, 12, 16, 12); Stroke(8, 16, 13, 16); break;
            case Symbol.Copy: Rect(8, 8, 13, 13); Stroke(5, 15, 3, 15, 3, 3, 15, 3, 15, 5); break;
        }
        g.Restore(state);
    }
    private static void RotateAt(this Graphics g, float angle, float x, float y)
    {
        g.TranslateTransform(x, y); g.RotateTransform(angle); g.TranslateTransform(-x, -y);
    }
}
internal enum Symbol
{
    None, Device, Speed, Net, Terminal, History, Download, Sun, Moon, Refresh, Spark,
    Cpu, Ram, Drive, Cards, Board, Video, Check, Shield, Arrow, Next, Down, Stop, Play, Chart, Pulse, Note, Copy
}
