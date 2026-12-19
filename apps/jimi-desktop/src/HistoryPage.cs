using static JimiMaster.NativeStyles;

namespace JimiMaster;

internal sealed partial class MainForm
{
    private HistoryView recent = new([], 0);
    private readonly ListBox historyRows = new()
    {
        BorderStyle = BorderStyle.None,
        IntegralHeight = false,
        DrawMode = DrawMode.OwnerDrawFixed,
        AccessibleName = "本机操作记录",
        FormattingEnabled = true
    };
    private readonly List<AppButton> filters = new();
    private string? stateFilter;
    private string? historyError;
    private SurfacePanel historyBody = null!;

    private void BuildHistory()
    {
        var page = UtilityHeader("操作历史", "仅显示本机最近 150 条操作的时间、名称和状态。");
        var reload = new AppButton("刷新历史", Symbol.Refresh, Tone.Solid, 130, RefreshHistory);
        var open = new AppButton("打开快照目录", Symbol.Drive, Tone.Edge, 154, () =>
        {
            try
            {
                Directory.CreateDirectory(SystemTasks.DataDirectory);
                System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(SystemTasks.DataDirectory) { UseShellExecute = true });
            }
            catch (Exception error) { ActionDialog.Inform(this, "打开快照目录", error.Message); }
        });
        historyBody = new SurfacePanel
        {
            Card = true,
            Scene = (g, w, h) =>
            {
                g.Rule(22, 66, w - 22, 66);
                if (historyRows.Items.Count == 0)
                {
                    g.Glyph(Symbol.History, w / 2 - 19, h / 2 - 33, 38, Blue);
                    g.TextLine(historyError ?? "暂无符合条件的记录", 30, h / 2 + 11, w - 60, 43, 15, Secondary, false, StringAlignment.Center);
                }
                string note = $"共 {historyRows.Items.Count} 条" + (recent.Skipped > 0 ? "    已略过 " + recent.Skipped + " 条不完整记录" : "");
                g.TextLine(note, 24, h - 45, w - 50, 32, 12.5f, Faint);
            }
        };
        var copy = new AppButton("复制记录", Symbol.Copy, Tone.Ghost, 110, () => CopyOutput(recent.Summary(stateFilter)));
        foreach (string label in new[] { "全部", "完成", "失败", "取消" })
        {
            var button = new AppButton(label, Symbol.None, Tone.Tab, 76, () =>
            {
                stateFilter = label == "全部" ? null : label;
                FilterHistory();
            });
            filters.Add(button);
            historyBody.Controls.Add(button);
        }
        historyRows.Format += (_, e) =>
        {
            if (e.ListItem is HistoryEntry row) e.Value = $"{row.Time:g} {row.Action} {row.State}";
        };
        historyRows.DrawItem += DrawHistory;
        historyBody.Controls.AddRange([historyRows, copy]);
        historyBody.Arrange = (w, h) =>
        {
            for (int i = 0; i < filters.Count; i++) filters[i].Place(19 + 80 * i, 14, 75, 37);
            copy.Place(w - 129, 14, 109, 37);
            historyRows.ItemHeight = Unit(historyRows, h < 405 ? 46 : 52);
            historyRows.Place(18, 69, w - 36, h - 119);
        };
        page.Controls.AddRange([reload, open, historyBody]);
        page.Arrange = (w, h) =>
        {
            float top = CompactTools(h) ? 74 : 95;
            reload.Place(w - 324, top / 2 - 21, 130, 42);
            open.Place(w - 182, top / 2 - 21, 154, 42);
            historyBody.Place(28, top, w - 56, h - top);
        };
        Register(page);
    }

    private void RefreshHistory()
    {
        try
        {
            historyError = null;
            string path = Path.Combine(SystemTasks.DataDirectory, "history.jsonl");
            recent = OperationHistory.Read(File.Exists(path) ? File.ReadLines(path) : Array.Empty<string>());
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            historyError = "无法读取本机历史文件，请检查权限。";
            recent = new([], 0);
        }
        FilterHistory();
    }

    private void FilterHistory()
    {
        foreach (var b in filters) b.Selected = b.Text == (stateFilter ?? "全部");
        historyRows.BeginUpdate();
        historyRows.Items.Clear();
        historyRows.Items.AddRange(recent.Items.Where(item => stateFilter == null || item.State == stateFilter).ToArray());
        historyRows.EndUpdate();
        historyRows.Visible = historyRows.Items.Count > 0;
        historyRows.AccessibleDescription = historyError ?? $"当前筛选有 {historyRows.Items.Count} 条记录";
        historyBody.Invalidate(true);
    }

    private void DrawHistory(object? sender, DrawItemEventArgs e)
    {
        if (e.Index < 0 || e.Index >= historyRows.Items.Count || historyRows.Items[e.Index] is not HistoryEntry entry) return;
        var g = e.Graphics;
        var saved = g.Save();
        Render(g);
        float scale = ScaleOf(historyRows), w = e.Bounds.Width / scale, h = e.Bounds.Height / scale;
        g.TranslateTransform(e.Bounds.Left, e.Bounds.Top);
        g.ScaleTransform(scale, scale);
        bool selected = e.State.HasFlag(DrawItemState.Selected);
        g.Box(selected ? Tint : Surface, 0, 0, w, h, selected ? 8 : 0);
        var color = entry.State switch { "失败" => Red, "完成" => Good, "取消" => Warning, _ => Secondary };
        g.TextLine(entry.Time.ToString("yyyy-MM-dd"), 13, 0, 105, h, 13, Secondary, false, StringAlignment.Near, true);
        g.TextLine(entry.Time.ToString("HH:mm:ss"), 123, 0, 88, h, 13, Secondary, false, StringAlignment.Near, true);
        g.TextLine(entry.Action, 232, 0, w - 368, h, 14, Ink, true);
        g.Disc(color, w - 90, h / 2, 4);
        g.TextLine(entry.State, w - 75, 0, 72, h, 13, color, true);
        if (!selected) g.Rule(12, h - 1, w - 12, h - 1);
        g.Restore(saved);
    }
}
