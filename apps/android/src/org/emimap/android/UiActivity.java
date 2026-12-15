package org.emimap.android;

import android.app.Activity;
import android.content.res.ColorStateList;
import android.content.res.Configuration;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.os.Build;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.widget.EditText;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

abstract class UiActivity extends Activity {

  static final int MATCH = ViewGroup.LayoutParams.MATCH_PARENT,
    WRAP = ViewGroup.LayoutParams.WRAP_CONTENT;
  int canvas, surface, ink, muted, rule, soft, blue, bg;
  boolean dark;
  LinearLayout root;

  @Override
  public void onCreate(Bundle state) {
    dark =
      (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) ==
      Configuration.UI_MODE_NIGHT_YES;
    setTheme(dark ? R.style.DarkTheme : R.style.AppTheme);
    super.onCreate(state);
    canvas = dark ? 0xff0b1421 : 0xfff4f7fb;
    surface = dark ? 0xff101e2f : 0xffffffff;
    ink = dark ? 0xffecf4ff : 0xff112640;
    muted = dark ? 0xffb4c8df : 0xff4c647c;
    rule = dark ? 0xff263b54 : 0xffdce5ef;
    soft = dark ? 0xff123455 : 0xffe7f1ff;
    blue = dark ? 0xff85c4ff : 0xff0765cc;
    bg = dark ? 0xff18273b : 0xfff0f5fb;
    root = column();
    root.setBackgroundColor(surface);
    if (Build.VERSION.SDK_INT >= 30) {
      getWindow().setDecorFitsSystemWindows(false);
      root.setOnApplyWindowInsetsListener((v, insets) -> {
        android.graphics.Insets pad = insets.getInsets(
          WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime()
        );
        v.setPadding(pad.left, pad.top, pad.right, pad.bottom);
        return WindowInsets.CONSUMED;
      });
    }
    getWindow().setStatusBarColor(surface);
    getWindow().setNavigationBarColor(surface);
    if (!dark) getWindow()
      .getDecorView()
      .setSystemUiVisibility(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
    setContentView(root);
  }

  int dp(int value) {
    return (int) (getResources().getDisplayMetrics().density * value + .5f);
  }

  int size(int value) {
    return value <= 0 ? value : dp(value);
  }

  void pad(View v, int x, int y) {
    v.setPadding(dp(x), dp(y), dp(x), dp(y));
  }

  LinearLayout column() {
    LinearLayout box = new LinearLayout(this);
    box.setOrientation(LinearLayout.VERTICAL);
    return box;
  }

  LinearLayout row() {
    LinearLayout box = new LinearLayout(this);
    box.setGravity(Gravity.CENTER_VERTICAL);
    return box;
  }

  <T extends View> T add(LinearLayout box, T item, int width, int height, int marginTop) {
    LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(size(width), size(height));
    lp.topMargin = dp(marginTop);
    box.addView(item, lp);
    return item;
  }

  <T extends View> T place(LinearLayout box, T item, int gap) {
    return add(box, item, MATCH, WRAP, gap);
  }

  <T extends View> T grow(LinearLayout box, T view, int weight) {
    boolean row = box.getOrientation() == LinearLayout.HORIZONTAL;
    box.addView(view, new LinearLayout.LayoutParams(row ? 0 : MATCH, row ? WRAP : 0, weight));
    return view;
  }

  void gap(LinearLayout box, int width) {
    add(box, new View(this), width, 1, 0);
  }

  void divide(LinearLayout box, int margin) {
    View line = new View(this);
    line.setBackgroundColor(rule);
    LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(MATCH, 1);
    lp.topMargin = dp(margin);
    box.addView(line, lp);
  }

  GradientDrawable shape(int color, int radius, boolean border) {
    GradientDrawable d = new GradientDrawable();
    d.setColor(color);
    d.setCornerRadius(dp(radius));
    if (border) d.setStroke(Math.max(1, dp(1)), rule);
    return d;
  }

  GradientDrawable navy() {
    GradientDrawable g = new GradientDrawable(
      GradientDrawable.Orientation.TL_BR,
      new int[] { 0xff0f2546, 0xff094e99, 0xff0966bc }
    );
    g.setCornerRadius(dp(17));
    return g;
  }

  LinearLayout panel(LinearLayout parent) {
    LinearLayout card = place(parent, column(), 14);
    card.setBackground(shape(surface, 15, true));
    pad(card, 16, 16);
    return card;
  }

  TextView label(String raw, int sp, int color, boolean bold) {
    TextView v = new TextView(this);
    v.setText(raw);
    v.setTextSize(sp);
    v.setTextColor(color);
    if (bold) v.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
    v.setIncludeFontPadding(false);
    v.setLineSpacing(0, 1.18f);
    return v;
  }

  TextView note(LinearLayout box, String raw, int gap) {
    TextView v = place(box, label(raw, 13, muted, false), gap);
    v.setLineSpacing(0, 1.35f);
    return v;
  }

  TextView action(String text, boolean primary, Runnable callback) {
    TextView v = label(text, 14, primary ? 0xffffffff : blue, true);
    v.setGravity(Gravity.CENTER);
    pad(v, 12, 10);
    v.setMinHeight(dp(44));
    v.setBackground(
      new RippleDrawable(
        ColorStateList.valueOf(0x33108bff),
        shape(primary ? 0xff0966cc : soft, 11, false),
        null
      )
    );
    v.setFocusable(true);
    v.setOnClickListener(x -> callback.run());
    return v;
  }

  void pair(LinearLayout box, String name, String value) {
    LinearLayout line = place(box, row(), 0);
    pad(line, 0, 12);
    grow(line, label(name, 13, muted, false), 4);
    gap(line, 8);
    TextView right = grow(line, label(value, 14, ink, true), 7);
    right.setGravity(Gravity.END);
    right.setTextIsSelectable(true);
  }

  EditText input(LinearLayout box, String hint, String value, int type) {
    EditText v = new EditText(this);
    v.setSingleLine(true);
    v.setInputType(type);
    v.setHint(hint);
    v.setText(value);
    v.setTextSize(14);
    v.setTextColor(ink);
    v.setHintTextColor(muted);
    v.setBackground(shape(bg, 10, true));
    pad(v, 12, 12);
    v.setMinHeight(dp(48));
    v.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);
    place(box, v, 10);
    return v;
  }

  LinearLayout header() {
    LinearLayout bar = add(root, row(), MATCH, 58, 0);
    pad(bar, 17, 5);
    ImageView icon = new ImageView(this);
    icon.setImageResource(R.drawable.brand);
    add(bar, icon, 31, 31, 0);
    gap(bar, 9);
    grow(bar, label("EMIMAP", 18, ink, true), 1);
    return bar;
  }

  String time(long value) {
    return new SimpleDateFormat("MM-dd HH:mm", Locale.CHINA).format(new Date(value));
  }

  void toast(String text) {
    Toast.makeText(this, text, Toast.LENGTH_SHORT).show();
  }

  final class Glyph extends View {

    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final int kind;

    Glyph(int kind, int color) {
      super(UiActivity.this);
      this.kind = kind;
      paint.setColor(color);
      paint.setStyle(Paint.Style.STROKE);
      paint.setStrokeWidth(1.9f);
      paint.setStrokeCap(Paint.Cap.ROUND);
      paint.setStrokeJoin(Paint.Join.ROUND);
    }

    @Override
    protected void onDraw(Canvas c) {
      super.onDraw(c);
      c.scale(getWidth() / 24f, getHeight() / 24f);
      if (kind == 0) {
        c.drawRoundRect(5, 2, 19, 22, 3, 3, paint);
        c.drawLine(11, 18.5f, 13, 18.5f, paint);
      } else if (kind == 1) {
        c.drawArc(2, 3, 22, 23, 148, 244, false, paint);
        c.drawLine(12, 13, 17, 8, paint);
        c.drawCircle(12, 13, 1.2f, paint);
        c.drawLine(6, 20, 18, 20, paint);
      } else if (kind == 2) {
        c.drawCircle(12, 12, 10, paint);
        c.drawOval(7.5f, 2, 16.5f, 22, paint);
        c.drawLine(2, 12, 22, 12, paint);
      } else {
        c.drawRoundRect(5, 5, 19, 19, 2, 2, paint);
        c.drawRoundRect(9, 9, 15, 15, 1, 1, paint);
        for (int i = 8; i <= 16; i += 4) {
          c.drawLine(i, 2, i, 5, paint);
          c.drawLine(i, 19, i, 22, paint);
          c.drawLine(2, i, 5, i, paint);
          c.drawLine(19, i, 22, i, paint);
        }
      }
    }
  }
}
