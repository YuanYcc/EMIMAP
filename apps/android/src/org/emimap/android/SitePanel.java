package org.emimap.android;

import static org.emimap.android.UiActivity.*;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Bundle;
import android.text.InputType;
import android.view.View;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.io.IOException;
import java.net.HttpURLConnection;
import java.net.URL;
import java.time.Instant;
import java.util.HashSet;
import java.util.Locale;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import org.json.JSONArray;
import org.json.JSONObject;

/** Native health and ranking requests are read-only. No device fields or model settings are available here. */
final class SitePanel {

  private static final int WEB = 21,
    CLEAR = 22;
  private final UiActivity ui;
  private final SharedPreferences prefs;
  private final ExecutorService io;
  private final Runnable render;
  private volatile HttpURLConnection network;
  private volatile int revision;
  private boolean waiting;
  private boolean editing;
  private String pending;
  private String[] scores;
  private String updated = "";
  private String message = "";

  SitePanel(UiActivity ui, SharedPreferences prefs, ExecutorService io, Runnable render, Bundle state) {
    this.ui = ui;
    this.prefs = prefs;
    this.io = io;
    this.render = render;
    pending = state == null ? null : state.getString("pendingUrl");
  }

  boolean busy() {
    return waiting;
  }

  void save(Bundle state) {
    state.putString("pendingUrl", pending);
  }

  void close() {
    revision++;
    waiting = false;
    HttpURLConnection current = network;
    if (current != null) current.disconnect();
  }

  void display(LinearLayout content) {
    String saved = prefs.getString("server", "");
    ui.place(content, ui.label("在线工作台", 24, ui.ink, true), 16);
    if (saved.isEmpty() || editing) {
      ui.note(
        content,
        "连接可信的 EMIMAP 站点，查看地图、国家简报和在线榜单。手机配置与原生成绩保留在本机。",
        8
      );
      address(content, saved);
    } else {
      LinearLayout top = ui.panel(content);
      ui.place(top, ui.label(saved, 15, ui.ink, true), 0);
      if (!message.isEmpty()) ui.note(top, message, 6);
      ui.place(
        top,
        ui.action("更换或移除站点", false, () -> {
          if (!waiting) {
            editing = true;
            render.run();
          }
        }),
        10
      );
      ranking(content, saved);
      shortcuts(content, saved);
    }
    privacy(content);
  }

  private void address(LinearLayout content, String saved) {
    LinearLayout card = ui.panel(content);
    ui.place(card, ui.label("服务器地址", 16, ui.ink, true), 0);
    EditText input = ui.input(
      card,
      "https://你的站点",
      Sites.suggestedAddress(saved),
      InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI
    );
    TextView help = ui.note(card, "可改用自己的 HTTPS 站点。点击验证后才连接，成功后保存地址。", 9);
    TextView save = ui.place(card, ui.action("验证并保存", true, () -> {}), 14);
    save.setOnClickListener(v -> {
      if (waiting) {
        close();
        input.setEnabled(true);
        save.setText("验证并保存");
        help.setText("已取消验证，原设置保留。");
        return;
      }
      String url;
      try {
        url = Sites.origin(input.getText().toString());
      } catch (IllegalArgumentException e) {
        help.setText("请使用 HTTPS 根地址，不能带路径、凭据或查询参数。");
        return;
      }
      input.setEnabled(false);
      save.setText("取消验证");
      help.setText("正在检查站点…");
      execute(url, "/api/health", true, (success, rows) -> {
        input.setEnabled(true);
        save.setText("验证并保存");
        if (!success) {
          help.setText("站点未通过健康检查。请核对 HTTPS 证书、服务版本与网络连接，原设置保留。");
          return;
        }
        prefs.edit().putString("server", url).apply();
        scores = null;
        message = "健康检查通过 · " + ui.time(System.currentTimeMillis());
        editing = false;
        render.run();
      });
    });
    if (!saved.isEmpty()) {
      ui.place(
        card,
        ui.action("保留当前站点", false, () -> {
          if (!waiting) {
            editing = false;
            render.run();
          }
        }),
        8
      );
      ui.place(
        card,
        ui.action("移除服务器地址", false, () -> {
          if (!waiting) {
            prefs.edit().remove("server").apply();
            scores = null;
            editing = false;
            message = "";
            render.run();
          }
        }),
        8
      );
      ui.note(card, "移除地址后不会自动访问该站点。站点存储可单独清除。", 10);
    }
  }

  private void ranking(LinearLayout content, String site) {
    LinearLayout card = ui.panel(content);
    ui.place(card, ui.label("在线榜单 · CPU-1", 16, ui.ink, true), 0);
    ui.note(card, "只读浏览器单线程成绩，最多 20 条。用时和线程数由客户端报告，原生测试单独计算。", 8);
    TextView action = ui.place(
      card,
      ui.action(scores == null ? "读取在线榜单" : "刷新榜单", true, () -> {}),
      12
    );
    TextView status = ui.note(card, "", 8);
    status.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
    LinearLayout list = ui.place(card, ui.column(), 0);
    showRanks(list, status);
    action.setOnClickListener(v -> {
      if (waiting) {
        close();
        showRanks(list, status);
        action.setText("重新读取榜单");
        return;
      }
      status.setText("正在读取公开成绩…");
      action.setText("取消读取");
      execute(site, "/api/bench/leaderboard", false, (success, rows) -> {
        action.setText(success ? "刷新榜单" : "重新读取榜单");
        if (success) {
          scores = rows;
          updated = ui.time(System.currentTimeMillis());
          showRanks(list, status);
        } else {
          status.setText(
            "无法读取榜单，请检查连接或站点版本。" + (scores == null ? "" : "保留 " + updated + " 的结果。")
          );
        }
      });
    });
  }

  private void showRanks(LinearLayout list, TextView status) {
    list.removeAllViews();
    if (scores == null) {
      status.setText("仅在手动读取时连接，不上传设备配置。");
      return;
    }
    status.setText("获取于 " + updated + (scores.length == 0 ? " · 当前没有公开成绩" : ""));
    for (int i = 0; i < scores.length; i += 2) {
      ui.divide(list, 0);
      ui.pair(list, scores[i], scores[i + 1]);
    }
  }

  private interface Reply {
    void deliver(boolean success, String[] rows);
  }

  private void execute(String site, String path, boolean health, Reply reply) {
    waiting = true;
    final int id = ++revision;
    io.execute(() -> {
      HttpURLConnection connection = null;
      String[] result = null;
      try {
        if (id != revision) return;
        connection = (HttpURLConnection) new URL(Sites.origin(site) + path).openConnection();
        network = connection;
        if (id != revision) return;
        connection.setUseCaches(false);
        connection.setConnectTimeout(7000);
        connection.setReadTimeout(9000);
        connection.setInstanceFollowRedirects(false);
        connection.setRequestProperty("Accept", "application/json");
        connection.setRequestProperty("User-Agent", "EMIMAPAndroid/0.5");
        if (
          connection.getResponseCode() != 200 ||
          !String.valueOf(connection.getContentType()).toLowerCase(Locale.ROOT).startsWith("application/json")
        ) throw new IOException();
        String raw = PersonalModel.read(connection.getInputStream(), 32768);
        if (health) {
          JSONObject state = new JSONObject(raw);
          if (
            state.optBoolean("ok") && "healthy".equals(state.getJSONObject("data").optString("status"))
          ) result = new String[0];
        } else result = readScores(new JSONArray(raw));
      } catch (Exception ignored) {
        // Do not expose raw responses or transport details in the UI.
      } finally {
        if (connection != null) connection.disconnect();
        network = null;
      }
      String[] rows = result;
      ui.runOnUiThread(() -> {
        if (id != revision || ui.isDestroyed()) return;
        waiting = false;
        reply.deliver(rows != null, rows);
      });
    });
  }

  private String[] readScores(JSONArray array) throws Exception {
    if (array.length() > 20) throw new IOException();
    HashSet<UUID> ids = new HashSet<>();
    String[] rows = new String[array.length() * 2];
    int previous = Integer.MAX_VALUE;
    int rank = 0;
    for (int i = 0; i < array.length(); i++) {
      JSONObject entry = array.getJSONObject(i);
      int value = entry.getInt("cpuSingleScore");
      int cores = entry.getInt("logicalCores");
      if (
        !(entry.get("cpuSingleScore") instanceof Integer) ||
        !(entry.get("logicalCores") instanceof Integer) ||
        cores < 1 ||
        cores > 1024 ||
        value > previous ||
        !ids.add(UUID.fromString(entry.getString("id")))
      ) throw new IOException();
      Instant.parse(entry.getString("createdAt"));
      if (i == 0 || value != previous) rank = i + 1;
      previous = value;
      rows[2 * i] = "#" + rank + "  " + Sites.rankSystem(entry.getString("osInfo"));
      rows[2 * i + 1] = Sites.rankRate(value) + "\n" + cores + " 逻辑线程";
    }
    return rows;
  }

  private void shortcuts(LinearLayout content, String site) {
    LinearLayout card = ui.panel(content);
    ui.place(card, ui.label("站点工具", 16, ui.ink, true), 0);
    CheckBox browser = ui.place(card, new CheckBox(ui), 8);
    browser.setText("使用系统浏览器打开网页");
    browser.setTextColor(ui.muted);
    browser.setTextSize(13);
    browser.setChecked(prefs.getBoolean("useBrowser", false));
    browser.setOnCheckedChangeListener((v, b) -> prefs.edit().putBoolean("useBrowser", b).apply());
    ui.place(card, ui.action("全球地图与国家简报", false, () -> website(site, "/map")), 8);
    ui.place(card, ui.action("项目资料库", false, () -> website(site, "/library")), 8);
    ui.place(card, ui.action("项目控制台", false, () -> website(site, "/console")), 8);
    ui.place(card, ui.action("网址与书签", false, () -> website(site, "/hub")), 8);
    ui.place(card, ui.action("资源检索", false, () -> website(site, "/discover")), 8);
    ui.place(card, ui.action("浏览器跑分与榜单", false, () -> website(site, "/andmore")), 8);
    ui.place(card, ui.action("打开工作台", false, () -> website(site, "/")), 8);
    ui.note(card, "系统浏览器和应用内网页分别保存登录、收藏与历史。网页备份可通过系统文件选择器保存和导入。", 10);
  }

  private void privacy(LinearLayout content) {
    LinearLayout card = ui.panel(content);
    ui.place(card, ui.label("隐私与许可", 16, ui.ink, true), 0);
    ui.note(
      card,
      "网页无法直接读取原生配置。个人 AI 费用由你的模型提供商收取。EMIMAP 原创代码采用 MIT 许可。",
      9
    );
    ui.place(
      card,
      ui.action("清除应用内站点数据", false, () ->
        new AlertDialog.Builder(ui)
          .setTitle("清除网页数据？")
          .setMessage(
            "将退出网页登录并清除应用内的网页缓存、匿名标识和站点存储，可能无法再次访问匿名收藏。请先导出。原生测试历史和系统浏览器数据保留。"
          )
          .setNegativeButton("取消", null)
          .setPositiveButton("确认清除", (d, i) -> {
            try {
              ui.startActivityForResult(new Intent(ui, OnlineActivity.class).putExtra("clear", true), CLEAR);
            } catch (RuntimeException error) {
              ui.toast("网页数据未清除，请检查系统网页组件");
            }
          })
          .show()
      ),
      12
    );
    ui.place(
      card,
      ui.action("查看 MIT 许可", false, () -> {
        try {
          String license = PersonalModel.read(ui.getAssets().open("LICENSE.txt"), 32768);
          new AlertDialog.Builder(ui)
            .setTitle("EMIMAP · 0.5.0-dev.2")
            .setMessage(license)
            .setPositiveButton("关闭", null)
            .show();
        } catch (Exception error) {
          ui.toast("无法读取许可文件");
        }
      }),
      9
    );
  }

  private void website(String site, String path) {
    if (waiting || !site.equals(prefs.getString("server", ""))) return;
    String url = Sites.destination(site, path);
    if (prefs.getBoolean("useBrowser", false)) {
      external(url);
      return;
    }
    pending = url;
    try {
      ui.startActivityForResult(
        new Intent(ui, OnlineActivity.class).putExtra("site", site).putExtra("path", path),
        WEB
      );
    } catch (RuntimeException error) {
      result(WEB, Activity.RESULT_CANCELED);
    }
  }

  private void external(String url) {
    if (!Sites.isWebLink(url)) return;
    try {
      ui.startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)).addCategory(Intent.CATEGORY_BROWSABLE));
    } catch (RuntimeException error) {
      ui.toast("未找到浏览器，请复制地址后在其他设备访问");
      copy(url);
    }
  }

  private void copy(String url) {
    ClipboardManager clip = ui.getSystemService(ClipboardManager.class);
    if (clip != null) {
      clip.setPrimaryClip(ClipData.newPlainText("EMIMAP", url));
      ui.toast("已复制站点地址");
    }
  }

  void result(int request, int result) {
    if (request == CLEAR) {
      ui.toast(
        result == Activity.RESULT_OK ? "已请求清除应用内网页数据" : "无法确认清理结果，请检查系统网页组件"
      );
      return;
    }
    if (request != WEB) return;
    String dest = pending;
    pending = null;
    if (
      result == Activity.RESULT_OK || dest == null || !Sites.sameOrigin(prefs.getString("server", ""), dest)
    ) return;
    new AlertDialog.Builder(ui)
      .setTitle("网页组件意外退出")
      .setMessage("本机检测、原生记录与在线榜单仍可使用。可更新系统网页组件，或在浏览器打开 " + dest + "。")
      .setNegativeButton("返回", null)
      .setNeutralButton("复制地址", (d, i) -> copy(dest))
      .setPositiveButton("系统浏览器", (d, i) -> external(dest))
      .show();
  }
}
