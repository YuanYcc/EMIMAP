package org.emimap.android;

import java.io.File;
import java.nio.file.Files;
import java.util.concurrent.CancellationException;

public final class CoreTests {

  private static int passed = 0;

  private static void check(boolean ok) {
    if (!ok) throw new AssertionError("failed after " + passed + " checks");
    passed++;
  }

  public static void main(String[] args) throws Exception {
    String site = "https://map.example.org";
    check(Sites.origin("  HTTPS://MAP.EXAMPLE.ORG:443/ ").equals(site));
    check(Sites.origin(site + ":8443/").equals(site + ":8443"));
    check(Sites.sameOrigin(site, site + "/map?countries=CN,JP"));
    check(!Sites.sameOrigin(site, site + ".example.org/map"));
    check(!Sites.sameOrigin(site, "https://map.example.org@evil.example/"));
    check(!Sites.sameOrigin(site, null));
    check(!Sites.sameOrigin(site, site + ":8443/"));
    check(!Sites.isWebLink("file:///data/foo"));
    check(!Sites.isWebLink("javascript:void(0)"));
    check(
      Sites.model(site + "/v1/")
        .toString()
        .equals(site + "/v1/chat/completions")
    );
    for (String raw : new String[] {
      "http://map.example.org",
      "https://user@map.example.org",
      site + "?key=",
      site + "#x",
      site + ":0",
      site + ":65536",
      "content://docs",
      "https://org\\host",
    }) {
      try {
        Sites.origin(raw);
        throw new AssertionError(raw);
      } catch (IllegalArgumentException ok) {
        passed++;
      }
      try {
        Sites.model(raw);
        throw new AssertionError(raw);
      } catch (IllegalArgumentException ok) {
        passed++;
      }
    }
    try {
      Sites.origin(site + "/web");
      throw new AssertionError();
    } catch (IllegalArgumentException ok) {
      passed++;
    }
    check(Sites.destination(site, "/andmore").equals(site + "/andmore"));
    check(Sites.destination(site, "/map").equals(site + "/map"));
    check(Sites.rankSystem("Android").equals("Android"));
    check(Sites.rankSystem("other\\ninput").equals("其他系统"));
    check(Sites.rankRate(143210).equals("143.210 M 次/秒"));
    try {
      Sites.destination(site, "//other.example.org");
      throw new AssertionError();
    } catch (IllegalArgumentException expected) {
      passed++;
    }
    try {
      Sites.rankRate(0);
      throw new AssertionError();
    } catch (IllegalArgumentException expected) {
      passed++;
    }
    File temp = Files.createTempDirectory("android-1-qa").toFile();
    try {
      BenchEngine bench = new BenchEngine();
      check(bench.compute(77) == -576372053);
      for (int i : new int[] { 0, 1, 2, 4 }) {
        double score = bench.measure(i, temp, () -> {
          throw new AssertionError();
        });
        check(score > 0 && Double.isFinite(score));
        System.out.println(BenchEngine.NAMES[i] + " " + BenchEngine.pretty(i, score));
      }
      check(temp.list().length == 0);
      check(BenchEngine.compare(125, 100).contains("+25.0%"));
      check(BenchEngine.compare(0, 100).isEmpty());
      check(BenchEngine.pretty(0, Double.NaN).equals("未完成"));
      bench.stop();
      for (int i = 0; i < BenchEngine.NAMES.length; ++i) {
        try {
          bench.measure(i, temp, () -> {
            throw new AssertionError();
          });
          throw new AssertionError();
        } catch (CancellationException ok) {
          passed++;
        }
      }
      check(temp.list().length == 0);
    } finally {
      Files.delete(temp.toPath());
    }
    System.out.println("JVM checks passed: " + passed);
  }
}
