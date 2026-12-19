package org.emimap.android;

import android.content.SharedPreferences;
import java.util.LinkedHashMap;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

final class RunHistory {

  static final int LIMIT = 12;
  final SharedPreferences store;
  boolean unreadable;
  private JSONArray list;

  RunHistory(SharedPreferences prefs) {
    store = prefs;
    try {
      list = new JSONArray(store.getString("runs", "[]"));
    } catch (JSONException err) {
      list = new JSONArray();
      unreadable = true;
    }
  }

  int size() {
    return Math.min(LIMIT, list.length());
  }

  long time(int index) {
    JSONObject run = list.optJSONObject(index);
    return run != null ? run.optLong("at") : 0;
  }

  int workers(int index) {
    JSONObject row = list.optJSONObject(index);
    if (row == null || !BenchEngine.SUITE.equals(row.optString("version"))) return 0;
    int n = row.optInt("workers", 0);
    return n >= 1 && n <= 4 ? n : 0;
  }

  String portable(int index) {
    double[] rates = new double[BenchEngine.NAMES.length];
    for (int i = 0; i < rates.length; ++i) rates[i] = value(index, i);
    return NativeExport.encode(time(index), workers(index), rates);
  }

  double value(int index, int i) {
    JSONObject entry = list.optJSONObject(index);
    if (entry == null || !BenchEngine.SUITE.equals(entry.optString("version"))) return 0;
    JSONArray rates = entry.optJSONArray("rates");
    double rate = rates == null ? 0 : rates.optDouble(i, 0);
    return Double.isFinite(rate) && rate > 0 ? rate : 0;
  }

  void add(double[] rates) {
    if (unreadable) return;
    try {
      JSONArray recent = new JSONArray();
      JSONObject row = new JSONObject();
      row.put("version", BenchEngine.SUITE);
      row.put("workers", BenchEngine.WORKERS);
      row.put("at", System.currentTimeMillis());
      JSONArray values = new JSONArray();
      for (double rate : rates) values.put(rate > 0 && Double.isFinite(rate) ? rate : JSONObject.NULL);
      row.put("rates", values);
      recent.put(row);
      for (int i = 0; i < Math.min(size(), LIMIT - 1); i++) recent.put(list.get(i));
      list = recent;
      store.edit().putString("runs", list.toString()).apply();
    } catch (JSONException e) {
      unreadable = true;
    }
  }

  void clear() {
    list = new JSONArray();
    unreadable = false;
    store.edit().remove("runs").apply();
  }

  LinkedHashMap<String, String> values(int index) {
    LinkedHashMap<String, String> values = new LinkedHashMap<>();
    for (int i = 0; i < BenchEngine.NAMES.length; i++) {
      double rate = value(index, i);
      if (rate > 0) values.put(BenchEngine.NAMES[i], BenchEngine.pretty(i, rate));
    }
    return values;
  }
}
