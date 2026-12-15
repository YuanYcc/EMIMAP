package org.emimap.android;

import android.app.AlertDialog;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Bundle;
import android.os.SystemClock;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.webkit.CookieManager;
import android.webkit.WebStorage;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONObject;

public final class MainActivity extends UiActivity {

  private static final int SAVE = 7;
  private final ExecutorService io = Executors.newSingleThreadExecutor();
  private final String[] tabs = { "本机配置", "性能测试", "在线工作台" };
  private LinearLayout content, nav;
  private ScrollView scroll;
  private TextView badge;
  private RunHistory runs;
  private DeviceInfo info;
  private SharedPreferences prefs;
  private int page;
  private BenchEngine active;
  private String pending;
  private String status = "";
  private boolean writing = true;
  private volatile HttpURLConnection network;
  private boolean checkingSite;
  private boolean loading;
  private PersonalModel model;

  @Override
  public void onCreate(Bundle state) {
    super.onCreate(state);
    prefs = getSharedPreferences("emimap-local", MODE_PRIVATE);
    runs = new RunHistory(prefs);
    page = state == null ? 0 : state.getInt("page", 0);
    writing = prefs.getBoolean("write", true);
    model = new PersonalModel(this);
    LinearLayout bar = header();
    badge = add(bar, label("Android", 12, blue, true), WRAP, WRAP, 0);
    badge.setBackground(shape(soft, 9, false));
    pad(badge, 10, 6);
    divide(root, 0);
    scroll = grow(root, new ScrollView(this), 1);
    scroll.setFillViewport(true);
    scroll.setBackgroundColor(canvas);
    content = column();
    scroll.addView(content);
    content.setPadding(dp(15), dp(4), dp(15), dp(24));
    divide(root, 0);
    nav = add(root, row(), MATCH, 66, 0);
    render();
    refresh();
  }

  @Override
  public void onSaveInstanceState(Bundle state) {
    state.putInt("page", page);
    super.onSaveInstanceState(state);
  }

  @Override
  protected void onStop() {
    if (active != null) active.stop();
    super.onStop();
  }

  @Override
  protected void onDestroy() {
    if (active != null) active.stop();
    if (network != null) network.disconnect();
    model.close();
    io.shutdownNow();
    super.onDestroy();
  }

  private void refresh() {
    if (loading) return;
    loading = true;
    io.execute(() -> {
      DeviceInfo next = DeviceInfo.read(getApplicationContext());
      runOnUiThread(() -> {
        if (isDestroyed()) return;
        loading = false;
        info = next;
        if (page == 0) render();
      });
    });
  }

  private void select(int target) {
    if (active != null && target != 1) {
      toast("请先停止正在进行的测试");
      return;
    }
    if (checkingSite) return;
    if (page == target) {
      scroll.smoothScrollTo(0, 0);
      return;
    }
    page = target;
    render();
  }

  private void render() {
    content.removeAllViews();
    nav.removeAllViews();
    scroll.scrollTo(0, 0);
    for (int i = 0; i < tabs.length; i++) {
      final int tab = i;
      int color = page == i ? blue : muted;
      LinearLayout link = grow(nav, column(), 1);
      link.setMinimumHeight(dp(62));
      link.setGravity(Gravity.CENTER);
      link.setClickable(true);
      link.setFocusable(true);
      link.setSelected(page == i);
      add(link, new Glyph(i, color), 23, 23, 0);
      add(link, label(tabs[i], 12, color, page == i), WRAP, WRAP, 4);
      link.setOnClickListener(v -> select(tab));
    }
    badge.setText(page == 2 ? "自选站点" : "本机模式");
    if (page == 0) device();
    else if (page == 1) bench();
    else online();
  }

  private void meter(LinearLayout card, String name, long total, long free) {
    if (total <= 0) return;
    LinearLayout row = place(card, row(), 10);
    grow(row, label(name, 14, ink, true), 1);
    add(row, label(DeviceInfo.gib(free) + " / " + DeviceInfo.gib(total), 13, muted, false), WRAP, WRAP, 0);
    LinearLayout bar = add(card, row(), MATCH, 7, 9);
    bar.setBackground(shape(bg, 8, false));
    View fill = new View(this);
    fill.setBackground(shape(blue, 8, false));
    int used = (int) Math.max(0, Math.min(1000, Math.round((1000.0 * (total - free)) / total)));
    bar.addView(fill, new LinearLayout.LayoutParams(0, MATCH, used));
    bar.addView(new View(this), new LinearLayout.LayoutParams(0, MATCH, 1000 - used));
    bar.setContentDescription(name + "已用 " + Math.round(used * .1) + "%");
  }

  private void device() {
    LinearLayout hero = place(content, column(), 12);
    pad(hero, 20, 20);
    hero.setBackground(navy());
    LinearLayout head = place(hero, row(), 0);
    grow(head, label("ANDMORE   /   ANDROID", 12, 0xffa0e2ff, true), 1);
    add(head, new Glyph(3, 0xffbeeaff), 27, 27, 0);
    place(hero, label(info == null ? "读取本机配置…" : info.product, 24, 0xffffffff, true), 9);
    place(
      hero,
      label(
        info == null
          ? "仅在设备上处理"
          : info.platform + "   ·   " + Runtime.getRuntime().availableProcessors() + " 个可用处理器",
        14,
        0xffe0eeff,
        false
      ),
      7
    );
    LinearLayout actions = place(content, row(), 14);
    grow(actions, action("性能测试", true, () -> select(1)), 1);
    gap(actions, 10);
    grow(
      actions,
      action("重新读取", false, () -> {
        refresh();
        toast("正在更新配置");
      }),
      1
    );
    if (info == null) return;
    LinearLayout capacity = panel(content);
    place(capacity, label("容量与占用", 16, ink, true), 0);
    meter(capacity, "可用内存", info.totalRam, info.freeRam);
    meter(capacity, "数据分区可用", info.totalDisk, info.freeDisk);
    note(capacity, "数字为可用量与系统总量，蓝色表示已用比例。", 13);
    if (!info.note().isEmpty()) note(capacity, info.note(), 10);
    LinearLayout buttons = place(content, row(), 14);
    grow(buttons, action("导出报告", false, this::exportReport), 1);
    gap(buttons, 10);
    grow(buttons, action("个人 AI 解读", false, () -> model.show(info, runs)), 1);
    LinearLayout facts = panel(content);
    LinearLayout top = place(facts, row(), 0);
    grow(top, label("设备详情", 17, ink, true), 1);
    add(top, label(time(info.measuredAt), 12, muted, false), WRAP, WRAP, 0);
    boolean first = true;
    for (Map.Entry<String, String> field : info.details.entrySet()) {
      if (
        field.getKey().equals("设备型号") ||
        field.getKey().equals("可用内存") ||
        field.getKey().equals("数据分区可用")
      ) continue;
      if (!first) divide(facts, 0);
      first = false;
      pair(facts, field.getKey(), field.getValue());
    }
    note(content, "由 Android 系统提供。未开放的字段已省略，内存与存储容量可能小于设备标称值。", 14);
  }

  private final TextView[] numbers = new TextView[BenchEngine.NAMES.length];
  private TextView benchStatus, start;
  private CheckBox disk;

  private void bench() {
    place(content, label("性能测试", 24, ink, true), 15);
    note(content, "Android-1 · 原生测试。请保持前台并关闭多余应用，过热时暂停。", 7);
    LinearLayout card = panel(content);
    for (int i = 0; i < numbers.length; i++) {
      if (i > 0) divide(card, 0);
      LinearLayout row = place(card, row(), 0);
      pad(row, 0, 13);
      LinearLayout key = grow(row, column(), 1);
      place(key, label(BenchEngine.NAMES[i], 14, ink, true), 0);
      double current = runs.value(0, i),
        prior = runs.value(1, i);
      if (current > 0 && prior > 0) place(
        key,
        label(BenchEngine.compare(current, prior), 12, muted, false),
        3
      );
      numbers[i] = add(
        row,
        label(current > 0 ? BenchEngine.pretty(i, current) : "待测", 14, current > 0 ? blue : muted, true),
        WRAP,
        WRAP,
        0
      );
    }
    disk = place(card, new CheckBox(this), 2);
    disk.setText("包含 8 MiB 临时文件读写");
    disk.setTextColor(muted);
    disk.setTextSize(13);
    disk.setChecked(writing);
    disk.setOnCheckedChangeListener((v, b) -> {
      writing = b;
      prefs.edit().putBoolean("write", b).apply();
    });
    start = place(card, action("开始测试", true, this::toggleTest), 10);
    benchStatus = note(
      card,
      status.isEmpty() ? "计算与内存取三轮中位数，图形测试读取实际渲染帧。" : status,
      10
    );
    benchStatus.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
    if (runs.unreadable) note(content, "记录格式异常，暂不覆盖已有数据。", 14);
    LinearLayout history = panel(content);
    place(history, label("本机历史", 17, ink, true), 0);
    note(history, "保留最近 12 次。原生成绩仅在本机比较，公开榜单请进入在线工作台运行统一的浏览器测试。", 7);
    if (runs.size() == 0) note(history, "完成测试后会在这里显示结果。", 12);
    for (int i = 0; i < runs.size(); i++) {
      divide(history, 14);
      place(history, label(time(runs.time(i)) + "   ·   " + BenchEngine.SUITE, 14, ink, true), 14);
      note(history, DeviceInfo.text(runs.values(i)).trim(), 7);
    }
    if (runs.size() > 0 || runs.unreadable) {
      place(history, action("导出报告", false, this::exportReport), 12);
      TextView remove = place(
        history,
        action("清空本机记录", false, () -> {
          if (active != null) return;
          new AlertDialog.Builder(this)
            .setTitle("清空测试历史？")
            .setMessage("本机已保存的成绩将移除。")
            .setNegativeButton("取消", null)
            .setPositiveButton("清空", (d, i) -> {
              runs.clear();
              status = "";
              render();
            })
            .show();
        }),
        8
      );
      remove.setTextColor(dark ? 0xffffafaf : 0xffaf3041);
    }
    note(
      content,
      "并行测试使用 " +
        BenchEngine.WORKERS +
        " 个任务。离屏图形使用 OpenGL ES 2.0 和 256 × 256 画面。临时文件刷新并回读校验后删除。",
      14
    );
  }

  private void toggleTest() {
    if (active != null) {
      active.stop();
      start.setEnabled(false);
      start.setText("正在停止…");
      return;
    }
    final BenchEngine test = new BenchEngine();
    active = test;
    final boolean withDisk = writing;
    start.setText("停止测试");
    disk.setEnabled(false);
    for (TextView number : numbers) {
      number.setText("等待");
      number.setTextColor(muted);
    }
    io.execute(() -> {
      long begin = SystemClock.elapsedRealtime();
      double[] results = new double[BenchEngine.NAMES.length];
      int completed = 0;
      int total = withDisk ? results.length : results.length - 1;
      for (int i = 0; i < total && !test.cancelled(); i++) {
        final int index = i;
        runOnUiThread(() -> {
          if (active != test || isDestroyed()) return;
          numbers[index].setText("测试中");
          benchStatus.setText(index + 1 + " / " + total + "   " + BenchEngine.NAMES[index]);
        });
        try {
          results[i] = test.measure(i, getCacheDir(), () -> GlTest.measure(test));
          if (results[i] > 0) completed++;
        } catch (Exception | OutOfMemoryError err) {
          results[i] = 0;
        }
        if (test.cancelled()) break;
        runOnUiThread(() -> {
          if (active == test && !isDestroyed()) {
            numbers[index].setText(BenchEngine.pretty(index, results[index]));
            if (results[index] > 0) numbers[index].setTextColor(blue);
          }
        });
      }
      final int count = completed;
      String elapsed = DeviceInfo.decimal((SystemClock.elapsedRealtime() - begin) / 1000.0);
      runOnUiThread(() -> {
        if (isDestroyed() || active != test) return;
        active = null;
        if (test.cancelled()) status = "测试已停止。本轮没有写入历史，保留上次完成的记录。";
        else {
          if (count > 0) runs.add(results);
          status =
            "本轮完成 " +
            count +
            " / " +
            total +
            " 项，用时 " +
            elapsed +
            " 秒。" +
            (count < total ? "未完成的项目已跳过，请检查图形支持、可用空间与当前负载。" : "") +
            (!withDisk ? "本轮未写入临时文件。" : "");
        }
        render();
        if (!test.cancelled()) {
          for (int i = 0; i < total; i++) if (results[i] <= 0) numbers[i].setText("未完成");
          if (!withDisk) numbers[4].setText("已跳过");
        }
      });
    });
  }

  private void exportReport() {
    if (info == null || active != null) {
      toast("请等待读取或测试结束");
      return;
    }
    StringBuilder data = new StringBuilder(
      "EMIMAP · Android-1\n来源为本机系统与原生测试，未包含账号或接口设置。\n"
    );
    data.append(new java.util.Date(info.measuredAt)).append("\n\n").append(DeviceInfo.text(info.details));
    for (int i = 0; i < runs.size(); i++) data
      .append("\n")
      .append(new java.util.Date(runs.time(i)))
      .append("\n")
      .append(DeviceInfo.text(runs.values(i)));
    pending = data.toString();
    Intent save = new Intent(Intent.ACTION_CREATE_DOCUMENT)
      .addCategory(Intent.CATEGORY_OPENABLE)
      .setType("text/plain")
      .putExtra(Intent.EXTRA_TITLE, "EMIMAP-Android.txt");
    try {
      startActivityForResult(save, SAVE);
    } catch (RuntimeException e) {
      pending = null;
      toast("当前系统缺少文件选择器");
    }
  }

  @Override
  protected void onActivityResult(int request, int result, Intent data) {
    super.onActivityResult(request, result, data);
    if (request != SAVE) return;
    final String text = pending;
    pending = null;
    if (text == null || result != RESULT_OK || data == null || data.getData() == null) return;
    Uri uri = data.getData();
    if (!"content".equals(uri.getScheme())) {
      toast("请选择系统文档目录");
      return;
    }
    io.execute(() -> {
      try (OutputStream stream = getContentResolver().openOutputStream(uri, "wt")) {
        if (stream == null) throw new java.io.IOException("open");
        stream.write(text.getBytes(StandardCharsets.UTF_8));
        stream.flush();
      } catch (Exception e) {
        runOnUiThread(() -> toast("保存失败，请检查目标目录"));
        return;
      }
      runOnUiThread(() -> toast("已导出本机报告"));
    });
  }

  private void online() {
    place(content, label("在线工作台", 24, ink, true), 16);
    note(
      content,
      "连接可信的 EMIMAP 站点，查看地图、国家简报和在线榜单。手机与原生跑分记录均保留在本机。",
      8
    );
    String saved = prefs.getString("server", "");
    LinearLayout card = panel(content);
    place(card, label("服务器地址", 16, ink, true), 0);
    EditText input = input(
      card,
      "https://你的站点",
      saved,
      InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI
    );
    TextView help = note(card, "仅支持 HTTPS 根地址。验证会请求站点的健康接口，成功后保存地址并打开。", 9);
    TextView open = place(card, action("验证并打开", true, () -> {}), 14);
    open.setOnClickListener(v -> {
      String url;
      try {
        url = Sites.origin(input.getText().toString());
      } catch (Exception e) {
        help.setText("请使用 HTTPS 根地址，不能带路径、凭据或查询参数。");
        return;
      }
      checkingSite = true;
      open.setEnabled(false);
      open.setText("正在验证…");
      io.execute(() -> {
        boolean ok = false;
        try {
          HttpURLConnection req = (HttpURLConnection) new URL(url + "/api/health").openConnection();
          network = req;
          req.setConnectTimeout(7000);
          req.setReadTimeout(9000);
          req.setInstanceFollowRedirects(false);
          req.setRequestProperty("Accept", "application/json");
          if (req.getResponseCode() == 200) {
            String raw = PersonalModel.read(req.getInputStream(), 32768);
            JSONObject state = new JSONObject(raw);
            ok = state.optBoolean("ok") && "healthy".equals(state.getJSONObject("data").optString("status"));
          }
        } catch (Exception ignored) {
        } finally {
          if (network != null) network.disconnect();
          network = null;
        }
        final boolean accepted = ok;
        runOnUiThread(() -> {
          if (isDestroyed()) return;
          checkingSite = false;
          open.setEnabled(true);
          open.setText("验证并打开");
          if (!accepted) {
            help.setText("站点未通过健康检查。请核对 HTTPS 证书、服务版本与网络连接，原设置保留。");
            return;
          }
          prefs.edit().putString("server", url).apply();
          render();
          website(url, "/");
        });
      });
    });
    if (!saved.isEmpty()) {
      LinearLayout shortcuts = panel(content);
      place(shortcuts, label("已保存 · " + saved, 14, ink, true), 0);
      place(shortcuts, action("全球地图与国家简报", false, () -> website(saved, "/map")), 12);
      place(shortcuts, action("浏览器跑分与榜单", false, () -> website(saved, "/andmore")), 8);
      place(shortcuts, action("打开工作台", false, () -> website(saved, "/")), 8);
      place(
        shortcuts,
        action("在系统浏览器打开", false, () -> {
          try {
            startActivity(
              new Intent(Intent.ACTION_VIEW, Uri.parse(Sites.origin(saved))).addCategory(
                Intent.CATEGORY_BROWSABLE
              )
            );
          } catch (RuntimeException e) {
            toast("请检查地址或安装支持 HTTPS 的浏览器");
          }
        }),
        8
      );
      note(
        shortcuts,
        "移除地址后不会自动访问该站点。站点数据单独管理，清理会退出登录并可能影响匿名收藏与历史。",
        12
      );
      place(
        shortcuts,
        action("移除服务器地址", false, () -> {
          if (!checkingSite) {
            prefs.edit().remove("server").apply();
            render();
          }
        }),
        10
      );
    }
    LinearLayout privacy = panel(content);
    place(privacy, label("隐私与许可", 16, ink, true), 0);
    note(
      privacy,
      "网页只访问对应站点，无法直接读取原生配置。个人 AI 费用由你的模型提供商收取。EMIMAP 原创代码采用 MIT 许可。",
      9
    );
    place(
      privacy,
      action("清除所有站点数据", false, () ->
        new AlertDialog.Builder(this)
          .setTitle("清除网页数据？")
          .setMessage(
            "将退出网页登录并清除本应用内的网页缓存、匿名标识和站点存储，可能无法再次访问匿名收藏。请先导出。原生测试历史保留。"
          )
          .setNegativeButton("取消", null)
          .setPositiveButton("确认清除", (d, i) -> {
            try {
              CookieManager.getInstance().removeAllCookies(ok -> CookieManager.getInstance().flush());
              WebStorage.getInstance().deleteAllData();
              android.webkit.WebView helper = new android.webkit.WebView(this);
              helper.clearCache(true);
              helper.destroy();
              toast("已请求清除站点数据");
            } catch (RuntimeException | LinkageError error) {
              toast("系统网页组件不可用，请更新后再清除");
            }
          })
          .show()
      ),
      12
    );
    place(
      privacy,
      action("查看 MIT 许可", false, () -> {
        try {
          String license = PersonalModel.read(getAssets().open("LICENSE.txt"), 32768);
          new AlertDialog.Builder(this)
            .setTitle("EMIMAP · 0.4.0-dev.1")
            .setMessage(license)
            .setPositiveButton("关闭", null)
            .show();
        } catch (Exception e) {
          toast("无法读取许可文件");
        }
      }),
      9
    );
  }

  private void website(String url, String path) {
    if (checkingSite) return;
    try {
      startActivity(new Intent(this, OnlineActivity.class).putExtra("site", url).putExtra("path", path));
    } catch (RuntimeException e) {
      toast("系统网页组件不可用");
    }
  }
}
