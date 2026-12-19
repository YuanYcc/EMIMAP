package org.emimap.android;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.webkit.WebView;
import java.io.IOException;
import java.io.OutputStream;
import org.json.JSONArray;
import org.json.JSONTokener;

/**
 * Pull text from the currently visible export dialog after a tap. The page never
 * receives a native object, a file handle, an output URI or any data from disk.
 */
final class WebSave {
  static final int SAVE = 32;
  private final OnlineActivity activity;
  private final String origin;
  private final Handler ui = new Handler(Looper.getMainLooper());
  private final Runnable timeout;
  private int generation;
  private boolean capturing;
  private WebDocument document;
  private boolean writing;

  WebSave(OnlineActivity activity, String origin) {
    this.activity = activity;
    this.origin = origin;
    timeout = () -> {
      cancel();
      if (!activity.isDestroyed() && !activity.isFinishing()) {
        activity.toast("网页未响应，已取消导出。请重新打开导出框");
      }
    };
  }

  boolean busy() {
    return capturing || writing;
  }

  void cancel() {
    ui.removeCallbacks(timeout);
    generation++;
    capturing = false;
    document = null;
  }

  void start(WebView view, String id) {
    if (busy() || !Sites.sameOrigin(origin, view.getUrl())) return;
    capturing = true;
    read(view, id, generation, -1);
  }

  private void read(WebView view, String id, int request, int offset) {
    ui.postDelayed(timeout, 30000);
    view.evaluateJavascript(WebDocument.script(id, offset), raw -> {
      // Late replies from a cancelled dialog must not affect a later attempt.
      if (request != generation || activity.isDestroyed() || activity.isFinishing()) return;
      ui.removeCallbacks(timeout);
      if (!Sites.sameOrigin(origin, view.getUrl())) {
        cancel();
        return;
      }
      try {
        if (offset < 0) {
          if (raw == null || raw.length() > 512) throw new IOException();
          JSONArray meta = new JSONArray(raw);
          document = new WebDocument(meta.getString(0), meta.getInt(1), meta.getInt(2));
          if (meta.getInt(2) >= 262144) activity.toast("正在准备文件，请保持导出框打开");
        } else {
          if (raw == null || raw.length() > 6 * WebDocument.CHUNK + 2) throw new IOException();
          Object part = new JSONTokener(raw).nextValue();
          if (!(part instanceof String)) throw new IOException();
          document.append((String) part);
        }
        if (!document.complete()) {
          read(view, id, request, document.offset());
          return;
        }
        Intent select = new Intent(Intent.ACTION_CREATE_DOCUMENT)
          .addCategory(Intent.CATEGORY_OPENABLE)
          .setType(document.type)
          .putExtra(Intent.EXTRA_TITLE, document.name);
        activity.startActivityForResult(select, SAVE);
      } catch (Exception error) {
        cancel();
        activity.toast("无法准备导出，请检查文件大小或重新打开导出框");
      }
    });
  }

  void result(int result, Intent data, WebView view) {
    WebDocument captured = document;
    cancel();
    if (result != Activity.RESULT_OK) return;
    Uri uri = data == null ? null : data.getData();
    if (captured == null || !captured.complete() || view == null ||
      !Sites.sameOrigin(origin, view.getUrl()) || uri == null || !"content".equals(uri.getScheme())) {
      activity.toast("网页已切换或目标不可用，未写入文件");
      return;
    }
    writing = true;
    new Thread(() -> {
      try (OutputStream stream = activity.getContentResolver().openOutputStream(uri, "wt")) {
        if (stream == null) throw new IOException();
        captured.write(stream);
        stream.flush();
      } catch (Exception failure) {
        notifyResult("保存失败，请检查目录权限和剩余空间");
        return;
      }
      notifyResult("已保存 " + captured.name);
    }, "emimap-document").start();
  }

  private void notifyResult(String message) {
    activity.runOnUiThread(() -> {
      writing = false;
      if (!activity.isFinishing() && !activity.isDestroyed()) activity.toast(message);
    });
  }
}
