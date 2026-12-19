using System.Diagnostics;

namespace JimiMaster;

internal sealed record NativeRates(double Cpu, double ParallelCpu, int Workers, double Memory, double? Write, double? Read)
{
    // Export only measured values and their context. Never serialize the report,
    // hardware snapshot, model response, local paths or environment variables.
    internal string ToPortableJson(DateTimeOffset completed, bool compatibility)
    {
        static bool Valid(double number) => number is >= 1e-6 and <= 1e9;
        long at = completed.ToUnixTimeMilliseconds();
        if (at < 1 || Workers is < 1 or > 8 || !Valid(Cpu) || !Valid(ParallelCpu) || !Valid(Memory) ||
            Write.HasValue != Read.HasValue || (Write.HasValue && !Valid(Write.Value)) || (Read.HasValue && !Valid(Read.Value)))
            throw new InvalidDataException("测试时间、并发数或读数无效，请重新测试。");
        return System.Text.Json.JsonSerializer.Serialize(new
        {
            format = "emimap.native-bench", version = 1, suite = "Jimi-1", at, workers = Workers, compatibility,
            rates = new { cpu = Cpu, parallel = ParallelCpu, memory = Memory, graphics = (double?)null, write = Write, read = Read },
        });
    }

    internal string Compare(NativeRates? earlier)
    {
        if (earlier is null) return "本次为会话基线，再次运行可比较变化。";
        static string Delta(double value, double before) => (value / before - 1).ToString("+0.0%;-0.0%;0.0%");
        string parallel = Workers == earlier.Workers ? Delta(ParallelCpu, earlier.ParallelCpu) : "并发数不同";
        return $"与本次会话的上次成绩对比\n单线程 {Delta(Cpu, earlier.Cpu)}      并行 {parallel}      内存复制 {Delta(Memory, earlier.Memory)}";
    }
}

internal sealed record NativeResult(NativeRates Rates, string Details);

internal static class NativeBenchmark
{
    private static uint Compute(uint seed, int iterations)
    {
        uint value = seed;
        for (uint i = 0; i < iterations; i++)
            value = unchecked((value ^ (value >> 13)) * 0x5bd1e995u + i);
        return value;
    }

    private static double Measure(Action action, double amount, CancellationToken token)
    {
        double[] rates = new double[3];
        for (int i = 0; i < rates.Length; ++i)
        {
            token.ThrowIfCancellationRequested();
            var timer = Stopwatch.StartNew();
            action();
            timer.Stop();
            if (timer.ElapsedTicks <= 0) throw new InvalidDataException("计时精度不足，请稍后重试。");
            rates[i] = amount / timer.Elapsed.TotalSeconds;
        }
        Array.Sort(rates);
        return rates[1];
    }

    internal static async Task<string> Run(IProgress<string> progress, CancellationToken token = default, bool withDisk = true) =>
        (await RunDetailed(progress, token, withDisk)).Details;

    internal static Task<NativeResult> RunDetailed(IProgress<string> progress, CancellationToken token = default, bool withDisk = true)
    {
        return Task.Run(() =>
        {
            const int iterations = 30_000_000;
            progress.Report("1/4  预热与单线程 CPU 负载…");
            uint warmup = Compute(0x4d2, iterations);
            uint value = 0;
            double cpu = Measure(() => value = Compute(0x4d2, iterations), iterations / 1e6, token);
            if (warmup != value) throw new InvalidDataException("CPU 校验失败");

            progress.Report("2/4  运行多线程 CPU 负载…");
            int workers = Math.Clamp(Environment.ProcessorCount, 1, 8);
            var proofs = new uint[workers];
            var options = new ParallelOptions { MaxDegreeOfParallelism = workers, CancellationToken = token };
            double multi = Measure(() => Parallel.For(0, workers, options,
                index => proofs[index] = Compute((uint)(0x4d2 + index), iterations)), iterations * workers / 1e6, token);
            if (proofs[0] != value) throw new InvalidDataException("并行 CPU 校验失败");

            progress.Report("3/4  测试连续内存复制…");
            token.ThrowIfCancellationRequested();
            const int mebibyte = 1024 * 1024;
            var source = new byte[32 * mebibyte];
            var target = new byte[source.Length];
            new Random(0x4d2).NextBytes(source);
            Buffer.BlockCopy(source, 0, target, 0, source.Length);
            double memory = Measure(() =>
            {
                for (int i = 0; i < 32; i++)
                {
                    token.ThrowIfCancellationRequested();
                    Buffer.BlockCopy(source, 0, target, 0, source.Length);
                }
            }, 1024, token);
            if (!target.AsSpan().SequenceEqual(source)) throw new InvalidDataException("复制校验失败");

            double? write = null, read = null;
            string disk = "临时卷测试      已跳过";
            if (withDisk)
            {
                progress.Report("4/4  写入并读取 32 MiB 临时文件…");
                try
                {
                    (write, read) = TestVolume(source, target, token);
                    disk = $"临时卷写入刷新  {write:N1} MiB/秒{Environment.NewLine}临时卷读取      {read:N1} MiB/秒";
                }
                catch (Exception error) when (error is IOException or UnauthorizedAccessException)
                {
                    disk = "临时卷测试      未完成。请检查可用空间、写入权限或磁盘状态。其余项目已保留。";
                }
            }
            token.ThrowIfCancellationRequested();
            var rates = new NativeRates(cpu, multi, workers, memory, write, read);
            return new NativeResult(rates, $"""
                基米大师 · 原生套件 Jimi-1 · {DateTimeOffset.Now:g}
                {Environment.OSVersion.VersionString}

                CPU 单线程       {cpu:N1} M 次/秒
                CPU 并行        {multi:N1} M 次/秒（{workers} 个任务）
                内存复制        {memory:N1} MiB/秒
                {disk}

                CPU 校验值      {value:X8} / {proofs.Aggregate(0u, (left, right) => left ^ right):X8}
                CPU 和内存取 3 轮中位数。临时卷读写各一次，读取包含系统缓存。
                原生负载与浏览器负载不同，请分开比较。
                """);
        }, token);
    }

    private static (double Write, double Read) TestVolume(byte[] source, byte[] target, CancellationToken token)
    {
        token.ThrowIfCancellationRequested();
        string file = Path.Combine(Path.GetTempPath(), $"jimi-bench-{Guid.NewGuid():N}.tmp");
        using var stream = new FileStream(file, FileMode.CreateNew, FileAccess.ReadWrite, FileShare.None, 4096,
            FileOptions.DeleteOnClose | FileOptions.SequentialScan);
        var timer = Stopwatch.StartNew();
        stream.Write(source);
        stream.Flush(flushToDisk: true);
        double write = 32 / timer.Elapsed.TotalSeconds;
        token.ThrowIfCancellationRequested();
        stream.Position = 0;
        Array.Clear(target);
        timer.Restart();
        stream.ReadExactly(target);
        double read = 32 / timer.Elapsed.TotalSeconds;
        if (!target.AsSpan().SequenceEqual(source)) throw new InvalidDataException("临时文件校验失败");
        if (!double.IsFinite(read) || !double.IsFinite(write)) throw new InvalidDataException("临时卷计时精度不足。");
        return (write, read);
    }
}
