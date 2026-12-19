package org.emimap.android;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.regex.Pattern;

/** In-memory, bounded UTF-8 capture. It never accepts a file path from web content. */
final class WebDocument {
  static final int CHUNK = 32768;
  static final int LIMIT = 8 * 1024 * 1024;
  private static final String PREFIX = "emimap-export://save/";
  private static final Pattern TOKEN = Pattern.compile("[0-9a-f]{32}");
  private static final Pattern FILE = Pattern.compile("EMIMAP-[A-Za-z0-9_-]{1,96}\\.(json|geojson|txt|md|html|ics)");
  final String name;
  final String type;
  private final int length;
  private final int bytes;
  private final ByteArrayOutputStream buffer;
  private int consumed;

  static String request(String url) {
    if (url == null || url.length() != PREFIX.length() + 32 || !url.startsWith(PREFIX)) return null;
    String id = url.substring(PREFIX.length());
    return TOKEN.matcher(id).matches() ? id : null;
  }

  static String mime(String name) {
    if (name == null || !FILE.matcher(name).matches()) return null;
    if (name.endsWith(".geojson")) return "application/geo+json";
    if (name.endsWith(".json")) return "application/json";
    if (name.endsWith(".md")) return "text/markdown";
    if (name.endsWith(".html")) return "text/html";
    if (name.endsWith(".ics")) return "text/calendar";
    return "text/plain";
  }

  static String[] accept(String[] requested) {
    java.util.Set<String> types = new java.util.LinkedHashSet<>();
    types.add("application/json");
    types.add("text/plain");
    if (requested != null) for (String input : requested) {
      if (input == null) continue;
      for (String raw : input.split(",")) {
        String type = raw.trim().toLowerCase(java.util.Locale.ROOT);
        if (type.equals("text/markdown") || type.equals(".md")) types.add("text/markdown");
        if (type.equals("text/calendar") || type.equals(".ics")) types.add("text/calendar");
        if (type.equals("text/html") || type.equals(".html") || type.equals(".htm")) types.add("text/html");
        if (type.equals("application/geo+json") || type.equals(".geojson")) {
          types.add("application/geo+json");
          types.add("application/octet-stream"); // Some Android providers don't know .geojson.
        }
      }
    }
    return types.toArray(new String[0]);
  }

  WebDocument(String name, int length, int bytes) {
    type = mime(name);
    if (type == null || length < 1 || bytes < length || bytes > LIMIT || bytes > length * 3) {
      throw new IllegalArgumentException("不支持的文件名或大小");
    }
    this.name = name;
    this.length = length;
    this.bytes = bytes;
    buffer = new ByteArrayOutputStream(bytes);
  }

  void append(String text) {
    int need = Math.min(CHUNK, length - consumed);
    // A chunk can end one code unit early when the next character is a surrogate pair.
    if (text == null || need == 0 || (text.length() != need &&
      !(need == CHUNK && length - consumed > CHUNK && text.length() == CHUNK - 1)) ||
      !StandardCharsets.UTF_8.newEncoder().canEncode(text)) throw new IllegalArgumentException("无效分段");
    byte[] data = text.getBytes(StandardCharsets.UTF_8);
    int next = consumed + text.length();
    int remaining = bytes - buffer.size() - data.length;
    if (remaining < length - next || remaining > (length - next) * 3) {
      throw new IllegalArgumentException("数据长度不符");
    }
    buffer.write(data, 0, data.length);
    consumed = next;
  }

  int offset() {
    return consumed;
  }

  boolean complete() {
    return consumed == length && buffer.size() == bytes;
  }

  void write(OutputStream target) throws IOException {
    if (!complete()) throw new IOException("文件尚未就绪");
    buffer.writeTo(target);
  }

  // Only a validated request ID and native counters become part of a script.
  // Do not interpolate filenames, the document body, destinations, or arbitrary URLs.
  static String script(String id, int offset) {
    if (!TOKEN.matcher(id).matches() || offset < -1 || offset >= LIMIT) throw new IllegalArgumentException();
    return "(function(){var d=document.querySelector('dialog[open][data-emimap-export=\"" +
      id + "\"]');return d && typeof d.readExport==='function' ? d.readExport(" +
      offset + "," + CHUNK + ") : null;})()";
  }
}
