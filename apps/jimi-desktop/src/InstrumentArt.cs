using System.Drawing.Drawing2D;
using static JimiMaster.NativeStyles;

namespace JimiMaster;

/// <summary>几何芯片插画与刻度盘。装饰电路不代表设备读数。</summary>
internal static class InstrumentArt
{
    internal static void Banner(Graphics g, float w, float h, bool speed, int? stage = null, int total = 4)
    {
        var state = g.Save();
        using var shape = Outline(0, 0, w, h, 21);
        g.SetClip(shape, CombineMode.Intersect);
        Fill(g, w, h);
        float k = Math.Min(h / 220f, Math.Clamp(w / 980f, .75f, 1.25f));
        float cx = w - Math.Clamp(w * .207f, 145, 248), cy = h / 2;
        var art = g.Save();
        g.TranslateTransform(cx, cy);
        g.ScaleTransform(k, k);
        for (int i = 0; i < 7; i++)
        {
            using var pen = new Pen(Color.FromArgb(26 - i * 2, 114, 209, 255), 1.3f);
            g.DrawEllipse(pen, -246 + i * 16, -193 + i * 16, 554 - i * 32, 530 - i * 32);
        }
        for (int i = -18; i <= 22; i++)
            for (int j = -10; j <= 10; j++)
                if ((i + j) % 2 == 0) g.Disc(Color.FromArgb(40, 225, 249, 255), i * 15, j * 15, .95f);
        if (speed) Speedometer(g, stage, total);
        else Processor(g);
        g.Restore(art);
        if (!speed)
        {
            // 左侧文字区保持干净，窄窗时收短装饰走线。
            using var fade = new LinearGradientBrush(new RectangleF(0, 0, w, h), Color.Black, Color.White, 0f)
            {
                InterpolationColors = new ColorBlend
                {
                    Colors = [Hex(Night?0x132D56:0x102C57),Hex(Night?0x153C79:0x0C408D),
                        Color.FromArgb(243,Night?Hex(0x15418B):Hex(0x0F499F)),Color.FromArgb(0,13,70,161),Color.FromArgb(0,13,70,161)],
                    Positions = [0, .41f, .51f, .64f, 1]
                }
            };
            g.FillRectangle(fade, 0, 0, w, h);
        }
        g.Restore(state);
    }

    internal static void Fill(Graphics g, float w, float h)
    {
        using var gradient = new LinearGradientBrush(new RectangleF(0, 0, w, h), Color.Black, Color.White, 0f)
        {
            InterpolationColors = new ColorBlend
            {
                Colors = Night ?
                [Hex(0x132D56), Hex(0x153C79), Hex(0x144DA4), Hex(0x206AC9)] :
                [Hex(0x102C57), Hex(0x0C408D), Hex(0x165CC7), Hex(0x228AF0)],
                Positions = [0, .41f, .73f, 1]
            }
        };
        g.FillRectangle(gradient, 0, 0, w, h);
    }

    private static void Processor(Graphics g)
    {
        var start = g.Save();
        g.TranslateTransform(4, -7);
        using var projection = new Matrix(1f, .44f, -.86f, .55f, 0, 0);
        g.MultiplyTransform(projection);
        for (int side = 0; side < 4; side++)
        {
            g.RotateTransform(90);
            for (int i = 0; i < 13; i++)
            {
                int y = 9 * (i - 6);
                int mid = 93 + (i * 7 + side * 11) % 4 * 12;
                int d = (i - 6) * 14;
                int end = mid + Math.Abs(d) + 23 + (i * 24 + side * 13) % 48;
                using var trace = new Pen(Color.FromArgb(i % 4 == 0 ? 155 : 91, 147, 222, 255), i % 3 == 1 ? 1.9f : 1.1f) { LineJoin = LineJoin.Round };
                g.DrawLines(trace, new Point[] { new(65, y), new(mid, y), new(mid + Math.Abs(d), y + d), new(end, y + d) });
                g.DrawEllipse(trace, end - 2, y + d - 2, 5, 5);
                if (i % 4 == 0) g.Disc(Hex(0xACF7FF), mid - 8, y, 2.1f);
            }
        }
        g.Restore(start);
        for (int altitude = 32; altitude >= 17; altitude -= 3)
        {
            var layer = g.Save();
            g.TranslateTransform(4, altitude);
            g.MultiplyTransform(projection);
            g.Box(Color.FromArgb(23, 1, 17, 53), -81, -81, 162, 162, 17);
            g.Restore(layer);
        }
        void Plate(float elevation, float size, float radius, int c1, int c2, int stroke)
        {
            var layer = g.Save();
            g.TranslateTransform(4, elevation);
            g.MultiplyTransform(projection);
            using var shape = Outline(-size / 2, -size / 2, size, size, radius);
            using var fill = new LinearGradientBrush(new RectangleF(-size / 2, -size / 2, size, size), Hex(c1), Hex(c2), 36f);
            g.FillPath(fill, shape);
            if (stroke != 0) { using var border = new Pen(Hex(stroke), 1.4f); g.DrawPath(border, shape); }
            g.Restore(layer);
        }
        for (int i = 21; i >= 12; i--) Plate(i, 151, 12, 0x2851AF, 0x032351, 0);
        Plate(12, 151, 12, 0x72C9FF, 0x0D489E, 0x7EDEFF);
        for (int i = 10; i >= 3; i--) Plate(i, 148, 11, 0x296EBE, 0x0D2D5E, 0);
        Plate(3, 148, 11, 0x083273, 0x0B4EAA, 0x4BB3FC);
        var lattice = g.Save();
        g.TranslateTransform(4, 5);
        g.MultiplyTransform(projection);
        for (int side = 0; side < 4; side++)
        {
            g.RotateTransform(90);
            for (int i = 0; i < 15; i++)
            {
                float y = i * 8.2f - 57.4f;
                g.Box(Hex(0x276CDC), 67, y + 2, 16, 4.6f, 1);
                g.Box(Hex(i % 3 == 0 ? 0xC9F7FF : 0x69CDFF), 67, y, 16, 4.3f, 1);
                g.Disc(Hex(0x55B6FE), 60, y, 1.1f);
            }
        }
        g.Restore(lattice);
        Plate(0, 121, 9, 0x235BA5, 0x134487, 0x6AB9F4);
        for (int i = -1; i >= -11; i--)
            Plate(i, 112, 9, i > -5 ? 0x1656AB : 0x57E5FF, i > -5 ? 0x0A428B : 0x3096DB, 0);
        Plate(-12, 112, 9, 0xE8FFFF, 0x75C6FF, 0xD0F7FF);
        Plate(-13, 105, 8, 0x88D8FF, 0x1665D9, 0x5CAAF4);
        Plate(-14, 93, 7, 0x1C68CB, 0x0C4398, 0xF4FFFF);
        var top = g.Save();
        g.TranslateTransform(4, -14);
        g.MultiplyTransform(projection);
        g.Disc(Hex(0xAAF3FF), -38, -38, 2);
        for (int i = 0; i < 4; i++)
        {
            g.RotateTransform(90);
            for (int j = 0; j < 11; j++) g.Disc(Color.FromArgb(140, 134, 210, 255), -35.5f + j * 7.1f, 39, .75f);
        }
        // EMIMAP 的折叠地图与方向箭头
        using var white = new SolidBrush(Color.White);
        using var aqua = new SolidBrush(Hex(0x6CD7FF));
        g.FillPolygon(aqua, new PointF[] { new(-24, -14), new(-7, -21), new(-7, 14), new(-24, 21) });
        g.FillPolygon(white, new PointF[] { new(-7, -21), new(8, -14), new(8, 21), new(-7, 14) });
        g.FillPolygon(aqua, new PointF[] { new(8, -14), new(24, -21), new(24, 14), new(8, 21) });
        using var blue = new SolidBrush(Hex(0x1464CF));
        g.FillPolygon(blue, new PointF[] { new(-17, 0), new(17, -11), new(4, 13), new(0, 3) });
        g.FillPolygon(white, new PointF[] { new(-17, 0), new(17, -11), new(0, 3) });
        g.Restore(top);
    }

    private static void Speedometer(Graphics g, int? stage, int total)
    {
        g.Disc(Color.FromArgb(70, 5, 25, 87), 0, 5, 96);
        g.Disc(Color.FromArgb(105, 15, 43, 113), 0, 0, 90);
        using var edge = new Pen(Color.FromArgb(135, 170, 229, 255), 1.1f);
        g.DrawEllipse(edge, -92, -92, 184, 184);
        double angle(int i) => (138 + i * 4.4) * Math.PI / 180;
        for (int i = 0; i <= 60; i++)
        {
            float x = (float)Math.Cos(angle(i)), y = (float)Math.Sin(angle(i));
            int r = i % 5 == 0 ? 65 : 72;
            using var pen = new Pen(i % 5 == 0 ? Color.White : Hex(0x83D0FF), i % 5 == 0 ? 2.7f : 1.2f);
            g.DrawLine(pen, r * x, r * y, 80 * x, 80 * y);
        }
        using var arc = new Pen(Hex(0x52E4F5), 4) { StartCap = LineCap.Round, EndCap = LineCap.Round };
        using var baseArc = new Pen(Color.FromArgb(100, 169, 215, 253), 4);
        g.DrawArc(baseArc, -59, -59, 118, 118, 138, 264);
        if (stage.HasValue) g.DrawArc(arc, -59, -59, 118, 118, 138, Math.Max(1, 264 * stage.Value / total));
        g.Glyph(Symbol.Pulse, -23, -29, 46, Color.White);
        g.TextLine(stage is null ? "EMIMAP" : stage + " / " + total, -51, 18, 102, 28, 15, Hex(0xCEEEFF), true, StringAlignment.Center, true);
    }
}
