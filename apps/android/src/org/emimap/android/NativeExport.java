package org.emimap.android;

/** A single Android-1 run for the local library. No user strings or device data. */
final class NativeExport {
  private NativeExport() {}

  // Missing worker count in pre-0.5 history is represented by zero locally.
  static boolean canCompare(int metric, int workers, int prior) {
    return metric != 1 || (workers > 0 && workers == prior);
  }

  static String encode(long at, int workers, double[] rates) {
    if (at < 1 || at > 253402300799999L || workers < 0 || workers > 4 ||
      rates == null || rates.length != 5) throw new IllegalArgumentException();
    boolean any = false;
    for (double v : rates) {
      if (v == 0) continue;
      if (!Double.isFinite(v) || v < 1e-6 || v > 1e9) throw new IllegalArgumentException();
      any = true;
    }
    if (!any) throw new IllegalArgumentException();
    return "{\"format\":\"emimap.native-bench\",\"version\":1,\"suite\":\"" + BenchEngine.SUITE +
      "\",\"at\":" + at + ",\"workers\":" + (workers == 0 ? "null" : Integer.toString(workers)) +
      ",\"compatibility\":null,\"rates\":{\"cpu\":" + rate(rates[0]) + ",\"parallel\":" + rate(rates[1]) +
      ",\"memory\":" + rate(rates[2]) + ",\"graphics\":" + rate(rates[3]) +
      ",\"write\":" + rate(rates[4]) + ",\"read\":null}}";
  }

  private static String rate(double v) {
    return v == 0 ? "null" : Double.toString(v);
  }
}
