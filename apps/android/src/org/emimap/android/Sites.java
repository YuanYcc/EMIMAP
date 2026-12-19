package org.emimap.android;

import java.net.URI;
import java.util.Locale;

final class Sites {

  private Sites() {}

  // A suggested address is never a verified connection.
  static String suggestedAddress(String saved) {
    return saved.isEmpty() ? "https://agentmapqa.xyz" : saved;
  }

  // The Next.js 16 bundle targets Chromium 111 or newer. Unknown vendor
  // version schemes are not evidence that a provider is out of date.
  static int olderEngine(String version) {
    if (version == null || !version.matches("[1-9][0-9]{1,2}\\.[0-9]+(?:\\.[0-9]+){0,2}")) return 0;
    int major = Integer.parseInt(version.substring(0, version.indexOf('.')));
    return major < 111 ? major : 0;
  }

  static String origin(String raw) {
    URI uri = URI.create(raw.trim());
    if (
      !"https".equalsIgnoreCase(uri.getScheme()) ||
      uri.getHost() == null ||
      uri.getRawUserInfo() != null ||
      uri.getRawQuery() != null ||
      uri.getRawFragment() != null ||
      uri.getPort() > 65535 ||
      uri.getPort() == 0 ||
      raw.length() > 300 ||
      !("".equals(uri.getRawPath()) || "/".equals(uri.getRawPath()))
    ) throw new IllegalArgumentException("仅支持 HTTPS 站点根地址");
    return (
      "https://" +
      uri.getHost().toLowerCase(Locale.ROOT) +
      (uri.getPort() < 0 || uri.getPort() == 443 ? "" : ":" + uri.getPort())
    );
  }

  static boolean isWebLink(String raw) {
    if (raw == null || raw.length() > 8192) return false;
    try {
      URI uri = URI.create(raw);
      return (
        "https".equalsIgnoreCase(uri.getScheme()) &&
        uri.getHost() != null &&
        uri.getRawUserInfo() == null &&
        uri.getPort() <= 65535 &&
        uri.getPort() != 0
      );
    } catch (IllegalArgumentException ignored) {
      return false;
    }
  }

  static boolean sameOrigin(String origin, String destination) {
    if (!isWebLink(destination)) return false;
    try {
      URI url = URI.create(destination);
      if (
        url.getRawAuthority() == null ||
        !"https".equalsIgnoreCase(url.getScheme()) ||
        url.getRawUserInfo() != null
      ) return false;
      return origin.equals(origin("https://" + url.getRawAuthority()));
    } catch (IllegalArgumentException ignored) {
      return false;
    }
  }

  static boolean allowedPath(String path) {
    return "/".equals(path) || "/map".equals(path) || "/andmore".equals(path) ||
      "/library".equals(path) || "/hub".equals(path) || "/console".equals(path) ||
      "/discover".equals(path);
  }

  static String destination(String site, String path) {
    if (!allowedPath(path)) throw new IllegalArgumentException("无效的网页路径");
    return origin(site) + path;
  }

  static String rankSystem(String os) {
    switch (os) {
      case "Windows":
      case "Android":
      case "macOS":
      case "iOS / iPadOS":
      case "Linux":
        return os;
      default:
        return "其他系统";
    }
  }

  static String rankRate(int score) {
    if (score <= 0) throw new IllegalArgumentException("无效成绩");
    return String.format(Locale.ROOT, "%.3f M 次/秒", score / 1000.0);
  }

  static URI model(String root) {
    String address = root.trim();
    URI uri = URI.create(address);
    if (
      !"https".equalsIgnoreCase(uri.getScheme()) ||
      uri.getHost() == null ||
      uri.getUserInfo() != null ||
      uri.getRawQuery() != null ||
      uri.getRawFragment() != null ||
      address.length() > 400 ||
      uri.getPort() > 65535 ||
      uri.getPort() == 0
    ) throw new IllegalArgumentException("请填写 HTTPS 模型接口根地址");
    return URI.create(address.replaceAll("/+$", "") + "/chat/completions");
  }
}
