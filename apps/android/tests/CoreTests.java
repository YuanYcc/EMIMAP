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
    for (String path : new String[] { "/library", "/hub", "/console", "/discover" }) {
      check(Sites.destination(site, path).equals(site + path));
    }
    for (String path : new String[] { null, "/library#id", "/map?next=", "/admin", "//other.test" }) {
      check(!Sites.allowedPath(path));
    }
    checkExports();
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

  private static void checkExports() throws Exception {
    String id = "e9fe5a335c24ba06f6bafbb5208b1643";
    String target = "emimap-export://save/" + id;
    check(WebDocument.request(target).equals(id));
    check(WebDocument.script(id, -1).contains("readExport(-1,32768)"));
    expectInvalid(() -> WebDocument.script("unsafe", 0));
    expectInvalid(() -> WebDocument.script(id, -2));
    check(WebDocument.accept(new String[] { "*/*", "application/pdf" }).length == 2);
    check(java.util.Arrays.asList(WebDocument.accept(new String[] { ".json, TEXT/HTML" })).contains("text/html"));
    check(java.util.Arrays.asList(WebDocument.accept(new String[] { ".geojson" })).contains("application/geo+json"));
    for (String raw : new String[] { null, target + "/", target + "?x=1", target + "#a", "emimap-export://save/1", "https://save/" + id }) {
      check(WebDocument.request(raw) == null);
    }
    for (String ext : new String[] { "md", "json", "geojson", "html", "txt" }) {
      check(WebDocument.mime("EMIMAP-data-1." + ext) != null);
    }
    for (String name : new String[] { "", "file.json", "EMIMAP-../pass.txt", "EMIMAP-x.cmd", "EMIMAP-.txt", "EMIMAP-\u202efile.txt", "EMIMAP-a.json\n" }) {
      check(WebDocument.mime(name) == null);
    }
    String text = "东京🌐 <B>\r\nMarkdown 和书签";
    byte[] bytes = text.getBytes(java.nio.charset.StandardCharsets.UTF_8);
    WebDocument doc = new WebDocument("EMIMAP-data.json", text.length(), bytes.length);
    doc.append(text);
    check(doc.complete());
    java.io.ByteArrayOutputStream output = new java.io.ByteArrayOutputStream();
    doc.write(output);
    check(java.util.Arrays.equals(bytes, output.toByteArray()));
    expectInvalid(() -> doc.append("x"));
    expectInvalid(() -> new WebDocument("EMIMAP-a.exe", 20, 20));
    expectInvalid(() -> new WebDocument("EMIMAP-a.md", 20, 19));
    expectInvalid(() -> new WebDocument("EMIMAP-a.md", 0, 0));
    expectInvalid(() -> new WebDocument("EMIMAP-a.md", 42, 8388609));
    expectInvalid(() -> new WebDocument("EMIMAP-a.md", 2, 2).append("中a"));
    expectInvalid(() -> new WebDocument("EMIMAP-a.md", 1, 2).append("a"));
    expectInvalid(() -> new WebDocument("EMIMAP-a.md", 2, 4).append("\ud83d!"));
    expectInvalid(() -> new WebDocument("EMIMAP-a.md", 300, 300).append(""));
    expectInvalid(() -> new WebDocument("EMIMAP-a.md", 300, 300).append("x"));
    String pad = String.join("", java.util.Collections.nCopies(WebDocument.CHUNK - 1, "a"));
    WebDocument edge = new WebDocument("EMIMAP-route.geojson", pad.length() + 2, pad.length() + 4);
    edge.append(pad);
    check(!edge.complete());
    check(edge.offset() == WebDocument.CHUNK - 1);
    edge.append("🌐");
    check(edge.complete());
    WebDocument max = new WebDocument("EMIMAP-library.json", 8388608, 8388608);
    while (!max.complete()) max.append(pad + "c");
    check(max.offset() == 8388608);
  }

  private static void expectInvalid(Runnable action) {
    try {
      action.run();
      throw new AssertionError("accepted invalid export");
    } catch (IllegalArgumentException expected) {
      passed++;
    }
  }
}
