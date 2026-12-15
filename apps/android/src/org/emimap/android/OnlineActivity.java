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
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;

/** The site has its own web storage. No JavaScript bridge or device data is exposed. */
public final class OnlineActivity extends UiActivity {

  private static final int PICK = 31;
  private WebView web;
  private String origin;
  private ValueCallback<Uri[]> chooser;
  private ProgressBar progress;

  @Override
  public void onCreate(Bundle state) {
    super.onCreate(state);
    String path = getIntent().getStringExtra("path");
    if (!("/map".equals(path) || "/andmore".equals(path) || "/".equals(path))) {
      finish();
      return;
    }
    try {
      origin = Sites.origin(getIntent().getStringExtra("site"));
    } catch (RuntimeException e) {
      finish();
      return;
    }
    if (!origin.equals(getSharedPreferences("emimap-local", MODE_PRIVATE).getString("server", ""))) {
      finish();
      return;
    }
    LinearLayout bar = add(root, row(), MATCH, 54, 0);
    pad(bar, 10, 4);
    add(bar, action("退出", false, this::finish), WRAP, WRAP, 0);
    gap(bar, 12);
    TextView title = grow(bar, label(origin.substring(8), 14, ink, true), 1);
    title.setSingleLine(true);
    title.setEllipsize(TextUtils.TruncateAt.MIDDLE);
    title.setOnClickListener(v -> toast(origin));
    gap(bar, 6);
    add(bar, action("刷新", false, () -> web.reload()), WRAP, WRAP, 0);
    gap(bar, 6);
    add(
      bar,
      action("浏览器", false, () -> {
        if (Sites.sameOrigin(origin, web.getUrl())) external(web.getUrl());
      }),
      WRAP,
      WRAP,
      0
    );
    progress = add(root, new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal), MATCH, 2, 0);
    try {
      web = grow(root, new WebView(this), 1);
    } catch (RuntimeException | LinkageError e) {
      toast("请安装或更新 Android System WebView");
      finish();
      return;
    }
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
    settings.setUserAgentString(settings.getUserAgentString() + " EMIMAPAndroid/0.4");
    CookieManager.getInstance().setAcceptThirdPartyCookies(web, false);
    web.setWebViewClient(
      new WebViewClient() {
        @Override
        public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest request) {
          String url = request.getUrl().toString();
          if (Sites.sameOrigin(origin, url)) return false;
          if (request.isForMainFrame() && request.hasGesture()) confirmExternal(url);
          else if (request.isForMainFrame()) toast("已阻止跨站跳转");
          return true;
        }

        @Override
        public void onPageStarted(WebView v, String url, android.graphics.Bitmap icon) {
          if (!Sites.sameOrigin(origin, url)) {
            v.stopLoading();
            finish();
            return;
          }
          if (chooser != null) {
            chooser.onReceiveValue(null);
            chooser = null;
          }
        }

        @Override
        public void onReceivedError(WebView v, WebResourceRequest request, WebResourceError error) {
          if (request.isForMainFrame()) toast("页面不可用，请检查网络和证书后刷新");
        }

        @Override
        public boolean onRenderProcessGone(WebView v, android.webkit.RenderProcessGoneDetail detail) {
          toast("网页进程已退出，请重新打开");
          finish();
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
            !Sites.sameOrigin(origin, v.getUrl()) || params.getMode() != FileChooserParams.MODE_OPEN
          ) return false;
          if (chooser != null) chooser.onReceiveValue(null);
          chooser = callback;
          try {
            Intent select = new Intent(Intent.ACTION_OPEN_DOCUMENT)
              .addCategory(Intent.CATEGORY_OPENABLE)
              .setType("*/*")
              .putExtra(Intent.EXTRA_MIME_TYPES, new String[] { "application/json", "text/plain" });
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
    if (Build.VERSION.SDK_INT >= 33) getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
      android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT,
      this::back
    );
    web.loadUrl(origin + path);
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
    if (request != PICK || chooser == null) return;
    Uri uri = result == RESULT_OK && data != null ? data.getData() : null;
    boolean ok = uri != null && "content".equals(uri.getScheme()) && Sites.sameOrigin(origin, web.getUrl());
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
    if (chooser != null) {
      chooser.onReceiveValue(null);
      chooser = null;
    }
    if (web != null) {
      root.removeView(web);
      web.destroy();
      web = null;
    }
    super.onDestroy();
  }
}
