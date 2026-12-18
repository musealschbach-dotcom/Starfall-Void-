#!/bin/bash
# Starfall Void sideload APK: hand-built aapt2/d8 pipeline (same recipe as
# mias-math-app/build_apk_v10.sh). Package com.starfall.void, minSdk 24,
# targetSdk 34, label "Starfall Void", ZERO permissions, WebView over the
# single assembled dist/index.html. Signed with a new dedicated keystore
# (created on first run; password in keystore-password.txt, chmod 600,
# never printed). Idempotent: re-running reuses the same key, so updates
# install over the top.
#
# Usage:
#   ./build_apk.sh                  # strict: fails if any src/ file missing
#   ./build_apk.sh --allow-missing  # pipeline test with stubbed src
#   VERSION_NAME=1.1 VERSION_CODE=2 ./build_apk.sh
set -euo pipefail
export JAVA_HOME=/home/hatch/jdk/jdk-17.0.13+11
export PATH=$JAVA_HOME/bin:$PATH
SDK=/home/hatch/android-sdk
BT=$SDK/build-tools/34.0.0
APP="$(cd "$(dirname "$0")" && pwd)"
OUT=$APP/build/apk
PLATFORM=$SDK/platforms/android-34/android.jar
VERSION_NAME=${VERSION_NAME:-1.0}
VERSION_CODE=${VERSION_CODE:-1}
APK_NAME="Starfall-Void-v${VERSION_NAME}.apk"
KEYSTORE=$APP/starfall-void.keystore
ALIAS=starfallvoid

for tool in "$BT/aapt2" "$BT/d8" "$BT/zipalign" "$BT/apksigner" "$PLATFORM" \
            "$JAVA_HOME/bin/javac" "$JAVA_HOME/bin/keytool"; do
  [ -e "$tool" ] || { echo "MISSING TOOL: $tool" >&2; exit 1; }
done

# 1) Assemble the single-file game (args pass through, e.g. --allow-missing).
python3 "$APP/assemble.py" --check "$@"
[ -s "$APP/dist/index.html" ] || { echo "assemble produced no dist/index.html" >&2; exit 1; }

# 2) Stage the Android wrapper. NOTE: "void" is a Java keyword, so the Java
#    package is com.starfall.voidgame while the APK package stays
#    com.starfall.void; the activity is named fully-qualified in the
#    manifest and no R class is generated/compiled (nothing references it).
rm -rf "$OUT"
mkdir -p "$OUT/compiled_res" "$OUT/classes" "$OUT/dex" "$OUT/assets" \
         "$OUT/java/com/starfall/voidgame" \
         "$OUT/res/values" "$OUT/res/mipmap-anydpi-v26"
cp "$APP/dist/index.html" "$OUT/assets/index.html"

cat > "$OUT/AndroidManifest.xml" <<EOF
<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android"
    package="com.starfall.void"
    android:versionCode="$VERSION_CODE"
    android:versionName="$VERSION_NAME">
    <uses-sdk android:minSdkVersion="24" android:targetSdkVersion="34"/>
    <application
        android:label="Starfall Void"
        android:icon="@mipmap/ic_launcher"
        android:roundIcon="@mipmap/ic_launcher_round"
        android:allowBackup="true"
        android:theme="@android:style/Theme.Material.NoActionBar.Fullscreen">
        <activity android:name="com.starfall.voidgame.MainActivity"
            android:exported="true"
            android:screenOrientation="sensor"
            android:configChanges="orientation|screenSize|screenLayout|keyboardHidden">
            <intent-filter>
                <action android:name="android.intent.action.MAIN"/>
                <category android:name="android.intent.category.LAUNCHER"/>
            </intent-filter>
        </activity>
    </application>
</manifest>
EOF
# Zero-permission guarantee: fail loudly if one ever sneaks in.
if grep -q "uses-permission" "$OUT/AndroidManifest.xml"; then
  echo "ERROR: manifest declares a permission; Starfall Void ships with none" >&2
  exit 1
fi

cat > "$OUT/res/values/colors.xml" <<'EOF'
<?xml version="1.0" encoding="utf-8"?>
<resources><color name="ic_launcher_background">#0B1026</color></resources>
EOF
for name in ic_launcher ic_launcher_round; do
cat > "$OUT/res/mipmap-anydpi-v26/$name.xml" <<'EOF'
<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/ic_launcher_background"/>
    <foreground android:drawable="@mipmap/ic_launcher_foreground"/>
</adaptive-icon>
EOF
done

# Launcher icon: prefer painted art at assets/icon-512.png (legacy/round =
# full-bleed, adaptive foreground = same art at 66% in the safe zone);
# otherwise generate an indigo/crystal placeholder with PIL.
python3 - "$OUT/res" "$APP/assets/icon-512.png" <<'PYEOF'
import os, random, sys
from PIL import Image, ImageDraw
res, icon_src = sys.argv[1], sys.argv[2]
if os.path.isfile(icon_src):
    src = Image.open(icon_src).convert("RGBA")
    for density, size in [("mdpi",48),("hdpi",72),("xhdpi",96),
                          ("xxhdpi",144),("xxxhdpi",192)]:
        d = os.path.join(res, "mipmap-" + density); os.makedirs(d, exist_ok=True)
        full = src.resize((size, size), Image.LANCZOS)
        full.save(os.path.join(d, "ic_launcher.png"))
        full.save(os.path.join(d, "ic_launcher_round.png"))
        fg = Image.new("RGBA", (size, size), (0,0,0,0))
        inner = int(size * 0.66)
        fg.paste(src.resize((inner, inner), Image.LANCZOS),
                 ((size-inner)//2, (size-inner)//2))
        fg.save(os.path.join(d, "ic_launcher_foreground.png"))
    print("icon mipmaps from", icon_src)
    sys.exit(0)
random.seed(7)
for density, size in [("mdpi",48),("hdpi",72),("xhdpi",96),
                      ("xxhdpi",144),("xxxhdpi",192)]:
    d = os.path.join(res, "mipmap-" + density); os.makedirs(d, exist_ok=True)
    s = size * 4  # supersample, then downscale
    for fname, transparent in [("ic_launcher.png", False),
                               ("ic_launcher_round.png", False),
                               ("ic_launcher_foreground.png", True)]:
        img = Image.new("RGBA", (s, s), (0,0,0,0) if transparent else (11,16,38,255))
        dr = ImageDraw.Draw(img)
        if not transparent:
            for _ in range(60):
                x, y = random.uniform(0,s), random.uniform(0,s)
                r = random.uniform(1,3) * s/192
                dr.ellipse([x-r,y-r,x+r,y+r], fill=(190,220,255,200))
        cx, cy = s/2, s/2
        w, h = s*0.20, s*0.34  # crystal shard, inside adaptive safe zone
        top, mid, bot = (cx, cy-h), (cx, cy+h*0.15), (cx, cy+h)
        left, right = (cx-w, cy-h*0.1), (cx+w, cy-h*0.1)
        dr.polygon([top, right, mid], fill=(64,224,255,255))    # cyan facet
        dr.polygon([top, mid, left], fill=(139,92,246,255))     # violet facet
        dr.polygon([left, mid, bot], fill=(56,189,248,255))
        dr.polygon([mid, right, bot], fill=(99,102,241,255))
        dr.line([top, right, bot, left, top], fill=(230,250,255,255),
                width=max(2, s//96))
        img.resize((size, size), Image.LANCZOS).save(os.path.join(d, fname))
print("icon mipmaps generated")
PYEOF

# MainActivity: fullscreen WebView, safe-area insets pushed into CSS vars
# (--sat/--sar/--sab/--sal + --safe-* aliases), external links go to the
# browser, screen kept on. ASCII only (javac here defaults to US-ASCII).
cat > "$OUT/java/com/starfall/voidgame/MainActivity.java" <<'EOF'
package com.starfall.voidgame;
import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
public class MainActivity extends Activity {
    private WebView web;
    private int insetTop, insetRight, insetBottom, insetLeft;
    private boolean pageReady;

    private void pushInsets() {
        if (web == null || !pageReady) return;
        float d = getResources().getDisplayMetrics().density;
        if (d <= 0) d = 1f;
        int t = Math.round(insetTop / d);
        int r = Math.round(insetRight / d);
        int b = Math.round(insetBottom / d);
        int l = Math.round(insetLeft / d);
        String js = "var s=document.documentElement.style;"
            + "s.setProperty('--sat','" + t + "px');"
            + "s.setProperty('--sar','" + r + "px');"
            + "s.setProperty('--sab','" + b + "px');"
            + "s.setProperty('--sal','" + l + "px');"
            + "s.setProperty('--safe-t','" + t + "px');"
            + "s.setProperty('--safe-r','" + r + "px');"
            + "s.setProperty('--safe-b','" + b + "px');"
            + "s.setProperty('--safe-l','" + l + "px');"
            + "window.dispatchEvent(new Event('resize'));";
        web.evaluateJavascript(js, null);
    }

    private boolean openExternal(String url) {
        if (url == null) return false;
        if (url.startsWith("http://") || url.startsWith("https://")) {
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
            } catch (Exception e) {
                // No browser available: stay in the game.
            }
            return true;
        }
        return false;
    }

    @Override protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        if (Build.VERSION.SDK_INT >= 28) {
            WindowManager.LayoutParams lp = getWindow().getAttributes();
            lp.layoutInDisplayCutoutMode =
                WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            getWindow().setAttributes(lp);
        }
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
        }
        web = new WebView(this);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
        web.setWebViewClient(new WebViewClient() {
            @Override public void onPageFinished(WebView view, String url) {
                pageReady = true;
                pushInsets();
            }
            @Override public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return openExternal(url);
            }
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return openExternal(request.getUrl().toString());
            }
        });
        web.setOnApplyWindowInsetsListener(new View.OnApplyWindowInsetsListener() {
            @Override public WindowInsets onApplyWindowInsets(View v, WindowInsets insets) {
                insetTop = insets.getSystemWindowInsetTop();
                insetRight = insets.getSystemWindowInsetRight();
                insetBottom = insets.getSystemWindowInsetBottom();
                insetLeft = insets.getSystemWindowInsetLeft();
                if (Build.VERSION.SDK_INT >= 28 && insets.getDisplayCutout() != null) {
                    insetTop = Math.max(insetTop, insets.getDisplayCutout().getSafeInsetTop());
                    insetRight = Math.max(insetRight, insets.getDisplayCutout().getSafeInsetRight());
                    insetBottom = Math.max(insetBottom, insets.getDisplayCutout().getSafeInsetBottom());
                    insetLeft = Math.max(insetLeft, insets.getDisplayCutout().getSafeInsetLeft());
                }
                pushInsets();
                return insets;
            }
        });
        setContentView(web);
        web.requestApplyInsets();
        web.loadUrl("file:///android_asset/index.html");
    }
    @Override protected void onPause() {
        super.onPause();
        if (web != null) web.onPause();
    }
    @Override protected void onResume() {
        super.onResume();
        if (web != null) web.onResume();
    }
    @Override public void onBackPressed() {
        if (web != null && web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }
}
EOF

# 3) Compile + link. uses-sdk is stamped in BOTH the manifest and the link
#    flags (missing stamp = Play Protect "older version" block, AGENTS.md).
"$BT/aapt2" compile --dir "$OUT/res" -o "$OUT/compiled_res/"
"$BT/aapt2" link -o "$OUT/base.apk" -I "$PLATFORM" \
  --manifest "$OUT/AndroidManifest.xml" \
  --min-sdk-version 24 --target-sdk-version 34 \
  -A "$OUT/assets" \
  "$OUT"/compiled_res/*.flat
javac -source 8 -target 8 -classpath "$PLATFORM" -d "$OUT/classes" \
  "$OUT/java/com/starfall/voidgame/MainActivity.java"
"$BT/d8" --lib "$PLATFORM" --min-api 24 --output "$OUT/dex" \
  $(find "$OUT/classes" -name "*.class")
cp "$OUT/base.apk" "$OUT/unsigned.apk"
(cd "$OUT/dex" && "$BT/aapt" add "$OUT/unsigned.apk" classes.dex)
"$BT/zipalign" -f 4 "$OUT/unsigned.apk" "$OUT/aligned.apk"

# 4) Sign with the dedicated keystore (created once, then reused forever).
if [ ! -f "$KEYSTORE" ]; then
  PASS=$(head -c 24 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 20)
  printf '%s\n' "$PASS" > "$APP/keystore-password.txt"
  chmod 600 "$APP/keystore-password.txt"
  keytool -genkeypair -keystore "$KEYSTORE" -alias "$ALIAS" \
    -keyalg RSA -keysize 2048 -validity 10000 \
    -storepass "$PASS" -keypass "$PASS" \
    -dname "CN=Starfall Void, O=Ian Alschbach, C=US"
  echo "created new keystore: $KEYSTORE (alias $ALIAS)"
fi
PASS=$(cat "$APP/keystore-password.txt")
printf '%s\n%s\n' "$PASS" "$PASS" > "$OUT/pass.txt"
trap 'rm -f "$OUT/pass.txt"' EXIT
mkdir -p "$APP/dist"
"$BT/apksigner" sign --ks "$KEYSTORE" \
  --ks-pass file:"$OUT/pass.txt" --key-pass file:"$OUT/pass.txt" \
  --out "$APP/dist/$APK_NAME" "$OUT/aligned.apk"
rm -f "$OUT/pass.txt"; trap - EXIT

# 5) Verify: signature, alignment, badging (package/sdk/label/permissions).
"$BT/apksigner" verify --verbose --print-certs "$APP/dist/$APK_NAME"
"$BT/zipalign" -c 4 "$APP/dist/$APK_NAME" && echo "zipalign OK"
BADGING=$("$BT/aapt2" dump badging "$APP/dist/$APK_NAME")
echo "$BADGING"
echo "$BADGING" | grep -q "package: name='com.starfall.void'" \
  || { echo "BADGING FAIL: package" >&2; exit 1; }
echo "$BADGING" | grep -q "sdkVersion:'24'" \
  || { echo "BADGING FAIL: minSdk 24" >&2; exit 1; }
echo "$BADGING" | grep -q "targetSdkVersion:'34'" \
  || { echo "BADGING FAIL: targetSdk 34" >&2; exit 1; }
echo "$BADGING" | grep -q "application-label:'Starfall Void'" \
  || { echo "BADGING FAIL: label" >&2; exit 1; }
if echo "$BADGING" | grep -qE "uses-permission|uses-implied-permission"; then
  echo "BADGING FAIL: unexpected permission declared/implied" >&2; exit 1
fi
echo "badging OK: com.starfall.void min24 target34 label='Starfall Void' zero permissions"
ls -la "$APP/dist/$APK_NAME" "$APP/dist/index.html"
md5sum "$APP/dist/$APK_NAME"
