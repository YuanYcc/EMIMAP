package org.emimap.android;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.util.Arrays;
import java.util.Locale;
import java.util.Random;
import java.util.concurrent.CancellationException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.atomic.AtomicBoolean;

/** Independent Android workloads. No result from this suite is submitted to CPU-1. */
final class BenchEngine {

  static final String SUITE = "Android-1";
  static final String[] NAMES = { "CPU 单线程", "CPU 并行", "内存复制", "离屏图形", "临时文件写入" };
  static final String[] UNITS = { "M 次/秒", "M 次/秒", "MiB/秒", "帧/秒", "MiB/秒" };
  static final int MIB = 1 << 20;
  static final int ITERATIONS = 5000000;
  static final int WORKERS = Math.max(1, Math.min(4, Runtime.getRuntime().availableProcessors()));
  private static volatile int checksum;
  private final AtomicBoolean cancelled = new AtomicBoolean();

  interface Operation {
    double run() throws Exception;
  }

  boolean cancelled() {
    return cancelled.get();
  }

  void stop() {
    cancelled.set(true);
  }

  void check() {
    if (cancelled.get() || Thread.currentThread().isInterrupted()) throw new CancellationException();
  }

  static String pretty(int i, double rate) {
    return rate > 0 && Double.isFinite(rate)
      ? String.format(Locale.CHINA, "%,.1f %s", rate, UNITS[i])
      : "未完成";
  }

  static String compare(double rate, double last) {
    if (rate <= 0 || last <= 0 || !Double.isFinite(rate) || !Double.isFinite(last)) return "";
    return String.format(Locale.CHINA, "较上次 %+.1f%%", (rate / last - 1) * 100);
  }

  static double perSecond(double n, long start) {
    long elapsed = System.nanoTime() - start;
    if (elapsed <= 0) throw new IllegalStateException("计时精度不足");
    return (n * 1_000_000_000.0) / elapsed;
  }

  private double median(Operation op) throws Exception {
    double[] values = new double[3];
    for (int i = 0; i < 3; i++) {
      check();
      values[i] = op.run();
    }
    Arrays.sort(values);
    return values[1];
  }

  int compute(int seed) {
    int x = seed;
    for (int i = 0; i < ITERATIONS; i++) {
      x = (x ^ (x >>> 13)) * 0x5bd1e995 + i;
      if ((i & 65535) == 0) check();
    }
    return x;
  }

  private double cpu() throws Exception {
    int warmup = compute(77);
    return median(() -> {
      long start = System.nanoTime();
      int actual = compute(77);
      double rate = perSecond(ITERATIONS / 1e6, start);
      if (actual != warmup) throw new IllegalStateException("计算校验失败");
      checksum = actual;
      return rate;
    });
  }

  private double parallel() throws Exception {
    final int workers = WORKERS;
    ExecutorService pool = Executors.newFixedThreadPool(workers);
    try {
      int control = compute(77);
      return median(() -> {
        Future<?>[] jobs = new Future<?>[workers];
        int[] results = new int[workers];
        long start = System.nanoTime();
        for (int n = 0; n < workers; n++) {
          final int id = n;
          jobs[n] = pool.submit(() -> results[id] = compute(77 + id));
        }
        int proof = 0;
        for (int n = 0; n < workers; n++) {
          jobs[n].get();
          proof ^= results[n];
        }
        double rate = perSecond((workers * ITERATIONS) / 1e6, start);
        if (results[0] != control) throw new IllegalStateException("并行运算校验失败");
        checksum = proof;
        return rate;
      });
    } finally {
      pool.shutdownNow();
    }
  }

  private double memory() throws Exception {
    byte[] src = new byte[8 * MIB],
      dest = new byte[src.length];
    Arrays.fill(src, (byte) 73);
    System.arraycopy(src, 0, dest, 0, src.length);
    return median(() -> {
      long start = System.nanoTime();
      for (int i = 0; i < 16; i++) {
        check();
        System.arraycopy(src, 0, dest, 0, src.length);
      }
      double rate = perSecond(128, start);
      if (!Arrays.equals(src, dest)) throw new IOException("复制校验失败");
      return rate;
    });
  }

  private double storage(File directory) throws Exception {
    if (directory.getUsableSpace() < 64L * MIB) throw new IOException("可用空间不足");
    byte[] src = new byte[MIB],
      dest = new byte[MIB];
    new Random(337).nextBytes(src);
    File temp = File.createTempFile("emimap-test-", ".tmp", directory);
    try {
      double rate;
      try (FileOutputStream out = new FileOutputStream(temp)) {
        long start = System.nanoTime();
        for (int i = 0; i < 8; i++) {
          check();
          out.write(src);
        }
        out.getFD().sync();
        rate = perSecond(8, start);
      }
      try (FileInputStream in = new FileInputStream(temp)) {
        for (int i = 0; i < 8; i++) {
          check();
          int n = 0;
          while (n < dest.length) {
            int read = in.read(dest, n, dest.length - n);
            if (read <= 0) throw new IOException("写入长度校验失败");
            n += read;
          }
          if (!Arrays.equals(src, dest)) throw new IOException("写入回读校验失败");
        }
      }
      return rate;
    } finally {
      if (!temp.delete() && temp.exists()) throw new IOException("临时文件清理失败");
    }
  }

  double measure(int metric, File cache, Operation graphics) throws Exception {
    check();
    switch (metric) {
      case 0:
        return cpu();
      case 1:
        return parallel();
      case 2:
        return memory();
      case 3:
        return graphics.run();
      case 4:
        return storage(cache);
      default:
        throw new IllegalArgumentException("未知项目");
    }
  }
}
