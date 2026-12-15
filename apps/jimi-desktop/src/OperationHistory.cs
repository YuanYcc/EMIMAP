using System.Text.Json;

namespace JimiMaster;

internal static class OperationHistory
{
    // 读取旧版 JSONL，不展示日志中没有约定的字段。损坏的单条记录不会影响其余历史。
    internal static string Format(IEnumerable<string> records)
    {
        var rows = new List<string>();
        int skipped = 0;
        foreach (string line in records.TakeLast(150).Reverse())
        {
            if (line.Length > 4096) { skipped++; continue; }
            try
            {
                using var item = JsonDocument.Parse(line, new JsonDocumentOptions { MaxDepth = 4 });
                var root = item.RootElement;
                var at = root.GetProperty("at").GetDateTimeOffset();
                string? action = root.GetProperty("action").GetString(), state = root.GetProperty("status").GetString();
                if (string.IsNullOrWhiteSpace(action) || string.IsNullOrWhiteSpace(state) || action.Length > 80 || state.Length > 48
                    || action.Any(char.IsControl) || state.Any(char.IsControl)) { skipped++; continue; }
                rows.Add($"{at.LocalDateTime:yyyy-MM-dd  HH:mm:ss}      {state}      {action}");
            }
            catch (Exception e) when (e is InvalidOperationException or JsonException or FormatException or KeyNotFoundException)
            { skipped++; }
        }
        if (skipped > 0) rows.Add($"已略过 {skipped} 条不完整记录。");
        return rows.Count == 0 ? "当前没有操作记录。" : string.Join(Environment.NewLine + Environment.NewLine, rows);
    }
}
