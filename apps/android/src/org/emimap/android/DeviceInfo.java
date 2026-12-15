package org.emimap.android;

import android.app.ActivityManager;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.hardware.Sensor;
import android.hardware.SensorManager;
import android.hardware.display.DisplayManager;
import android.os.BatteryManager;
import android.os.Build;
import android.os.StatFs;
import android.view.Display;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;

final class DeviceInfo {

  final LinkedHashMap<String, String> details = new LinkedHashMap<>();
  long totalRam, freeRam, totalDisk, freeDisk;
  String product = "Android";
  String platform = "Android " + Build.VERSION.RELEASE;
  long measuredAt = System.currentTimeMillis();

  static String decimal(double value) {
    return String.format(Locale.CHINA, "%.1f", value);
  }

  static String gib(long bytes) {
    return decimal(bytes / 1073741824.0) + " GiB";
  }

  private static String valid(String text) {
    if (text == null || text.trim().isEmpty() || text.equalsIgnoreCase(Build.UNKNOWN)) return "";
    return text.trim().replaceAll("[\\p{Cc}\\p{Cf}]", " ");
  }

  private void put(String key, String value) {
    String s = valid(value);
    if (!s.isEmpty()) details.put(key, s.substring(0, Math.min(200, s.length())));
  }

  String note() {
    StringBuilder tips = new StringBuilder();
    if (totalRam > 0 && freeRam < totalRam / 10) tips.append("当前可用内存不足一成，请先关闭高占用任务。");
    if (totalDisk > 0 && freeDisk < totalDisk / 10) tips.append(
      "数据分区剩余空间不足一成，建议暂缓写入测试。"
    );
    return tips.toString();
  }

  static String text(Map<String, String> fields) {
    StringBuilder s = new StringBuilder();
    for (Map.Entry<String, String> pair : fields.entrySet())
      s.append(pair.getKey()).append("  ").append(pair.getValue()).append('\n');
    return s.toString();
  }

  private void collect(Context ctx) {
    String brand = valid(Build.MANUFACTURER),
      model = valid(Build.MODEL);
    product = (
      model.toLowerCase(Locale.ROOT).startsWith(brand.toLowerCase(Locale.ROOT)) ? model : brand + " " + model
    ).trim();
    if (product.isEmpty()) product = "Android";
    put("设备型号", product);
    put("系统", platform + " · API " + Build.VERSION.SDK_INT);
    if (Build.VERSION.SDK_INT >= 31) put(
      "芯片型号",
      (valid(Build.SOC_MANUFACTURER) + " " + valid(Build.SOC_MODEL)).trim()
    );
    put("硬件平台", Build.HARDWARE);
    put("支持架构", String.join(" · ", Build.SUPPORTED_ABIS));
    put("可用处理器", Integer.toString(Runtime.getRuntime().availableProcessors()));
    try {
      ActivityManager service = ctx.getSystemService(ActivityManager.class);
      ActivityManager.MemoryInfo mem = new ActivityManager.MemoryInfo();
      service.getMemoryInfo(mem);
      totalRam = mem.totalMem;
      freeRam = mem.availMem;
      if (totalRam > 0) put("可用内存", gib(freeRam) + " / " + gib(totalRam));
    } catch (RuntimeException ignored) {}
    try {
      StatFs disk = new StatFs(ctx.getFilesDir().getPath());
      totalDisk = disk.getTotalBytes();
      freeDisk = disk.getAvailableBytes();
      if (totalDisk > 0) put("数据分区可用", gib(freeDisk) + " / " + gib(totalDisk));
    } catch (RuntimeException ignored) {}
    try {
      Display screen = ctx.getSystemService(DisplayManager.class).getDisplay(Display.DEFAULT_DISPLAY);
      Display.Mode mode = screen.getMode();
      put(
        "当前显示模式",
        mode.getPhysicalWidth() +
          " × " +
          mode.getPhysicalHeight() +
          " · " +
          decimal(mode.getRefreshRate()) +
          " Hz"
      );
    } catch (RuntimeException ignored) {}
    try {
      Intent battery = ctx.registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
      if (battery != null && battery.getBooleanExtra(BatteryManager.EXTRA_PRESENT, false)) {
        int level = battery.getIntExtra(BatteryManager.EXTRA_LEVEL, -1),
          scale = battery.getIntExtra(BatteryManager.EXTRA_SCALE, -1);
        if (level >= 0 && level <= scale && scale > 0) put("电量", Math.round((100f * level) / scale) + "%");
        int temperature = battery.getIntExtra(BatteryManager.EXTRA_TEMPERATURE, Integer.MIN_VALUE);
        if (temperature >= -400 && temperature <= 950) put("电池温度", decimal(temperature / 10.0) + " °C");
        int status = battery.getIntExtra(BatteryManager.EXTRA_STATUS, 0);
        String state =
          status == BatteryManager.BATTERY_STATUS_CHARGING
            ? "充电中"
            : status == BatteryManager.BATTERY_STATUS_FULL
              ? "已充满"
              : status == BatteryManager.BATTERY_STATUS_DISCHARGING
                ? "使用电池"
                : status == BatteryManager.BATTERY_STATUS_NOT_CHARGING
                  ? "未在充电"
                  : "";
        put("供电状态", state);
        if (Build.VERSION.SDK_INT >= 34) {
          int cycles = battery.getIntExtra(BatteryManager.EXTRA_CYCLE_COUNT, -1);
          if (cycles > 0) put("电池循环次数", String.valueOf(cycles));
        }
      }
    } catch (RuntimeException ignored) {}
    try {
      SensorManager sensors = ctx.getSystemService(SensorManager.class);
      put("可见传感器", sensors.getSensorList(Sensor.TYPE_ALL).size() + " 项");
      String[] labels = { "加速度计", "陀螺仪", "磁力计", "光线", "气压", "接近" };
      int[] types = {
        Sensor.TYPE_ACCELEROMETER,
        Sensor.TYPE_GYROSCOPE,
        Sensor.TYPE_MAGNETIC_FIELD,
        Sensor.TYPE_LIGHT,
        Sensor.TYPE_PRESSURE,
        Sensor.TYPE_PROXIMITY,
      };
      StringBuilder summary = new StringBuilder();
      for (int i = 0; i < types.length; ++i) if (sensors.getDefaultSensor(types[i]) != null) {
        if (summary.length() > 0) summary.append("、");
        summary.append(labels[i]);
      }
      put("传感器类型", summary.toString());
    } catch (RuntimeException ignored) {}
    put("安全补丁", Build.VERSION.SECURITY_PATCH);
  }

  static DeviceInfo read(Context ctx) {
    DeviceInfo result = new DeviceInfo();
    result.collect(ctx);
    return result;
  }
}
