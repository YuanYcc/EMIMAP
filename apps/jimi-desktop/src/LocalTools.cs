using System.Text;

namespace JimiMaster;

internal static class LocalTools
{
    internal static string Inspect(string? path)
    {
        // 仅读取绝对路径中的文件，不启动找到的应用，避免调用命令行或执行同名文件。
        string[] tools = ["git.exe", "node.exe", "python.exe", "dotnet.exe", "cargo.exe", "winget.exe"];
        var dirs = (path ?? string.Empty).Split(Path.PathSeparator, StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries)
            .Select(part => part.Trim('"'))
            .Where(part => part.Length > 0 && !part.Any(char.IsControl) && Path.IsPathFullyQualified(part)
                && !part.StartsWith(@"\\", StringComparison.Ordinal) && !part.StartsWith("//", StringComparison.Ordinal))
            .Distinct(StringComparer.OrdinalIgnoreCase).Take(512).ToArray();
        var text = new StringBuilder("当前进程 PATH  ·  仅读取本地文件位置\n\n");
        foreach (string name in tools)
        {
            var found = dirs.Select(folder => Path.Combine(folder, name)).FirstOrDefault(File.Exists);
            text.AppendLine(name).AppendLine(found ?? "未在检查路径中找到").AppendLine();
        }
        text.Append("文件存在不能证明工具可以运行。已忽略相对路径和 UNC 路径，最多检查 512 个目录。");
        return text.ToString();
    }
}
