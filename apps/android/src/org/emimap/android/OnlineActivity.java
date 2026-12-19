package org.emimap.android;

import android.app.AlertDialog;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.text.TextUtils;
import android.view.View;
import android.webkit.CookieManager;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;

/** The site has its own web storage. No JavaScript bridge or device data is exposed. */
public final class OnlineActivity extends UiActivity {

  private static final int PICK = 31;
  private WebView web;
  private WebSave exports;
  private String origin;
  private ValueCallback<Uri[]> chooser;
  private ProgressBar progress;
  private TextView loading;
  private FrameLayout frame;
  private String startUrl;
  private boolean clearing;
  private boolean queued;
  private boolean unavailable;

  @Override
  public void onCreate(Bundle state) {
    super.onCreate(state);
    if (getIntent().getBooleanExtra("clear", false)) {
      clearing = true;
      loading = grow(root, label("正在清理应用内网页数据…", 14, muted, false), 1);
      loading.setGravity(android.view.Gravity.CENTER);
      return;
    }
    // This non-exported activity receives an explicit intent from the native panel.
    // Never reuse a potentially stale cross-process SharedPreferences snapshot.
    String path = getIntent().getStringExtra("path");
    if (!Sites.allowedPath(path)) {
      finish();
      return;
    }
    try {
      origin = Sites.origin(getIntent().getStringExtra("site"));
    } catch (RuntimeException e) {
      finish();
      return;
    }
    setResult(RESULT_OK);
    startUrl = Sites.destination(origin, path);
    exports = new WebSave(this, origin);
    LinearLayout bar = add(root, row(), MATCH, 54, 0);
    pad(bar, 10, 4);
    add(bar, action("退出", false, this::finish), WRAP, WRAP, 0);
    gap(bar, 12);
    TextView title = grow(bar, label(origin.substring(8), 14, ink, true), 1);
    title.setSingleLine(true);
    title.setEllipsize(TextUtils.TruncateAt.MIDDLE);
    title.setOnClickListener(v -> toast(origin));
    gap(bar, 6);
    add(
      bar,
      action("刷新", false, () -> {
        if (web != null) web.reload();
      }),
      WRAP,
      WRAP,
      0
    );
    gap(bar, 6);
    add(
      bar,
      action("浏览器", false, () -> {
        String url = web != null && Sites.sameOrigin(origin, web.getUrl()) ? web.getUrl() : startUrl;
        external(url);
      }),
      WRAP,
      WRAP,
      0
    );
    progress = add(root, new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal), MATCH, 2, 0);
    progress.setIndeterminate(true);
    frame = grow(root, new FrameLayout(this), 1);
    loading = label("正在启动系统网页组件…", 14, muted, false);
    frame.addView(loading, new FrameLayout.LayoutParams(MATCH, MATCH));
    loading.setBackgroundColor(canvas);
    loading.setGravity(android.view.Gravity.CENTER);
    if (Build.VERSION.SDK_INT >= 33) getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
      android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT,
      this::back
    );
  }

  // First let Android transfer window focus from the native screen. Cold-starting
  // Chromium in onCreate can block the focus event for several seconds on slow devices.
  @Override
  public void onWindowFocusChanged(boolean focused) {
    super.onWindowFocusChanged(focused);
    if (!focused || queued || unavailable || web != null || loading == null) return;
    queued = true;
    root.postOnAnimationDelayed(() -> {
      queued = false;
      if (unavailable || !hasWindowFocus() || web != null || isFinishing() || isDestroyed()) return;
      if (clearing) clearSiteData();
      else startBrowser();
    }, 150);
  }

  // All entry points into the system WebView run in :online, including storage cleanup.
  private void clearSiteData() {
    try {
      web = new WebView(this);
      web.clearCache(true);
      android.webkit.WebStorage.getInstance().deleteAllData();
      CookieManager manager = CookieManager.getInstance();
      manager.removeAllCookies(removed -> {
        if (isFinishing() || isDestroyed()) return;
        manager.flush();
        setResult(RESULT_OK);
        finish();
      });
    } catch (RuntimeException | LinkageError error) {
      finish();
    }
  }

  private void startBrowser() {
    int older = 0;
    try {
      android.content.pm.PackageInfo current = WebView.getCurrentWebViewPackage();
      if (current != null) older = Sites.olderEngine(current.versionName);
    } catch (RuntimeException | LinkageError ignored) {
      // The constructor below handles unavailable WebView providers.
    }
    if (older == 0) {
      openBrowser();
      return;
    }
    new AlertDialog.Builder(this)
      .setTitle("系统网页组件较旧")
      .setMessage(
        "当前 WebView " + older + " 可能无法显示工作台或响应操作。建议更新到 111 或更高版本，" +
        "也可在系统浏览器打开 " + startUrl + "。浏览器与应用内网页的本机记录各自独立。"
      )
      .setNegativeButton("返回本机", (d, i) -> finish())
      .setNeutralButton("仍在应用内尝试", (d, i) -> openBrowser())
      .setPositiveButton("系统浏览器", (d, i) -> {
        external(startUrl);
        finish();
      })
      .setOnCancelListener(d -> finish())
      .show();
  }

  private void openBrowser() {
    if (isFinishing() || isDestroyed() || web != null || unavailable) return;
    try {
      web = new WebView(this);
      frame.addView(web, 0, new FrameLayout.LayoutParams(MATCH, MATCH));
    } catch (RuntimeException | LinkageError e) {
      browserFallback("当前手机没有可用的 Android 系统网页组件。");
      return;
    }
    progress.setIndeterminate(false);
    web.setBackgroundColor(canvas);
    web.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
    web.setSaveEnabled(false);
    WebSettings settings = web.getSettings();
    settings.setJavaScriptEnabled(true);
    settings.setDomStorageEnabled(true);
    settings.setAllowFileAccess(false);
    settings.setAllowContentAccess(false);
    settings.setGeolocationEnabled(false);
    settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
    settings.setJavaScriptCanOpenWindowsAutomatically(false);
    settings.setMediaPlaybackRequiresUserGesture(true);
    settings.setSafeBrowsingEnabled(true);
    settings.setUserAgentString(settings.getUserAgentString() + " EMIMAPAndroid/0.5 EMIMAPFile/1");
    CookieManager.getInstance().setAcceptThirdPartyCookies(web, false);
    web.setWebViewClient(
      new WebViewClient() {
        @Override
        public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest request) {
          String url = request.getUrl().toString();
          if ("emimap-export".equals(request.getUrl().getScheme())) {
            String id = WebDocument.request(url);
            if (id != null && chooser == null && request.isForMainFrame() && request.hasGesture()) {
              exports.start(v, id);
            }
            return true;
          }
          if (Sites.sameOrigin(origin, url)) return false;
          if (request.isForMainFrame() && request.hasGesture()) confirmExternal(url);
          else if (request.isForMainFrame()) toast("已阻止跨站跳转");
          return true;
        }

        @Override
        public void onPageStarted(WebView v, String url, android.graphics.Bitmap icon) {
          exports.cancel();
          if (!Sites.sameOrigin(origin, url)) {
            v.stopLoading();
            finish();
            return;
          }
          loading.setText("正在加载 " + origin.substring(8) + "…");
          if (chooser != null) {
            chooser.onReceiveValue(null);
            chooser = null;
          }
        }

        @Override
        public void onPageCommitVisible(WebView v, String url) {
          if (Sites.sameOrigin(origin, url)) revealWeb();
        }

        @Override
        public void onPageFinished(WebView v, String url) {
          if (Sites.sameOrigin(origin, url)) revealWeb();
        }

        @Override
        public void onReceivedError(WebView v, WebResourceRequest request, WebResourceError error) {
          if (request.isForMainFrame()) {
            loading.setText("页面不可用，请检查网络和证书后刷新。");
            toast("页面不可用，请检查网络和证书后刷新");
          }
        }

        @Override
        public boolean onRenderProcessGone(WebView v, android.webkit.RenderProcessGoneDetail detail) {
          exports.cancel();
          if (web == v) web = null;
          frame.removeView(v);
          v.destroy();
          browserFallback("系统网页组件已停止响应。");
          return true;
        }
      }
    );
    web.setWebChromeClient(
      new WebChromeClient() {
        @Override
        public void onProgressChanged(WebView v, int value) {
          progress.setVisibility(value < 100 ? View.VISIBLE : View.INVISIBLE);
          progress.setProgress(value);
        }

        @Override
        public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> callback, FileChooserParams params) {
          if (
            exports.busy() || !Sites.sameOrigin(origin, v.getUrl()) || params.getMode() != FileChooserParams.MODE_OPEN
          ) return false;
          if (chooser != null) chooser.onReceiveValue(null);
          chooser = callback;
          try {
            Intent select = new Intent(Intent.ACTION_OPEN_DOCUMENT)
              .addCategory(Intent.CATEGORY_OPENABLE)
              .setType("*/*")
              .putExtra(Intent.EXTRA_MIME_TYPES, WebDocument.accept(params.getAcceptTypes()));
            startActivityForResult(select, PICK);
          } catch (RuntimeException e) {
            chooser.onReceiveValue(null);
            chooser = null;
            toast("系统文件选择器不可用");
          }
          return true;
        }
      }
    );
    web.setDownloadListener((url, agent, content, mime, size) -> {
      if (Sites.sameOrigin(origin, url)) confirmExternal(url);
      else toast("请在浏览器打开页面后执行导出，网页与浏览器的本地记录独立。");
    });
    web.loadUrl(startUrl);
  }

  private void browserFallback(String reason) {
    if (isFinishing() || isDestroyed() || unavailable) return;
    unavailable = true;
    progress.setVisibility(View.INVISIBLE);
    loading.setText("无法显示网页");
    loading.setVisibility(View.VISIBLE);
    new AlertDialog.Builder(this)
      .setTitle("打开在线工作台")
      .setMessage(
        reason +
          "可先更新 Android System WebView，也可在系统浏览器中访问 " +
          startUrl +
          "。本机记录保留在应用内。"
      )
      .setNegativeButton("返回本机", null)
      .setPositiveButton("系统浏览器", (d, i) -> external(startUrl))
      .setNeutralButton("复制地址", (d, i) -> {
        android.content.ClipboardManager clip = getSystemService(android.content.ClipboardManager.class);
        if (clip != null) {
          clip.setPrimaryClip(android.content.ClipData.newPlainText("EMIMAP", startUrl));
          toast("已复制站点地址");
        }
      })
      .setOnDismissListener(d -> finish())
      .show();
  }

  private void revealWeb() {
    if (web == null) return;
    loading.setVisibility(View.GONE);
  }

  private void external(String url) {
    if (!Sites.isWebLink(url)) {
      toast("仅支持 HTTPS 网页");
      return;
    }
    try {
      startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)).addCategory(Intent.CATEGORY_BROWSABLE));
    } catch (RuntimeException e) {
      toast("系统中未找到浏览器");
    }
  }

  private void confirmExternal(String url) {
    if (!Sites.isWebLink(url)) {
      toast("仅支持 HTTPS 网页");
      return;
    }
    new AlertDialog.Builder(this)
      .setTitle("在浏览器中打开？")
      .setMessage(Uri.parse(url).getHost())
      .setNegativeButton("取消", null)
      .setPositiveButton("继续", (d, i) -> external(url))
      .show();
  }

  private void back() {
    if (web != null && web.canGoBack()) web.goBack();
    else finish();
  }

  @Override
  public void onBackPressed() {
    back();
  }

  @Override
  protected void onActivityResult(int request, int result, Intent data) {
    super.onActivityResult(request, result, data);
    if (request == WebSave.SAVE && exports != null) {
      exports.result(result, data, web);
      return;
    }
    if (request != PICK || chooser == null) return;
    Uri uri = result == RESULT_OK && data != null ? data.getData() : null;
    boolean ok =
      web != null &&
      uri != null &&
      "content".equals(uri.getScheme()) &&
      Sites.sameOrigin(origin, web.getUrl());
    chooser.onReceiveValue(ok ? new Uri[] { uri } : null);
    chooser = null;
  }

  @Override
  protected void onPause() {
    if (web != null) web.onPause();
    super.onPause();
  }

  @Override
  protected void onResume() {
    super.onResume();
    if (web != null) web.onResume();
  }

  @Override
  protected void onDestroy() {
    if (exports != null) exports.cancel();
    if (chooser != null) {
      chooser.onReceiveValue(null);
      chooser = null;
    }
    if (web != null) {
      if (frame != null) frame.removeView(web);
      web.destroy();
      web = null;
    }
    super.onDestroy();
  }
}
