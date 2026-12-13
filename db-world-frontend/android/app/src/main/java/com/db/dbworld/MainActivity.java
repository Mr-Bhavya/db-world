package com.db.dbworld;

import android.content.Intent;
import android.content.res.Configuration;
import android.graphics.Color;
import android.os.Bundle;
import android.view.View;

import androidx.annotation.NonNull;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.db.dbworld.appupdate.AppUpdatePlugin;
import com.db.dbworld.appupdate.LiveUpdateRecovery;
import com.db.dbworld.download.DbWorldDownloadPlugin;
import com.db.dbworld.player.HybridPlayerPlugin;
import com.db.dbworld.player.NativePlayerPlugin;
import com.db.dbworld.vaultcrypto.VaultCryptoPlugin;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.PluginHandle;

public class MainActivity extends BridgeActivity {

    private int systemBarColor = Color.BLACK;
    private boolean darkSystemBarIcons;
    private boolean immersive;
    private Insets systemBarInsets = Insets.NONE;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        LiveUpdateRecovery.onStart(this);
        registerPlugin(DbWorldDownloadPlugin.class);
        registerPlugin(HybridPlayerPlugin.class);
        registerPlugin(AppUpdatePlugin.class);
        registerPlugin(VaultCryptoPlugin.class);
        registerPlugin(NativePlayerPlugin.class);
        registerPlugin(NativeAppearancePlugin.class);
        super.onCreate(savedInstanceState);
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        View content = findViewById(android.R.id.content);
        ViewCompat.setOnApplyWindowInsetsListener(content, (view, windowInsets) -> {
            systemBarInsets = windowInsets.getInsetsIgnoringVisibility(
                    WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
            Insets keyboard = windowInsets.getInsets(WindowInsetsCompat.Type.ime());
            view.setPadding(0, 0, 0, keyboard.bottom);
            return WindowInsetsCompat.CONSUMED;
        });
        applySystemBars();
        handleOpenDownloads(getIntent());
        maybeStartHdrProbe(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleOpenDownloads(intent);
        maybeStartHdrProbe(intent);
    }

    /**
     * When launched from a download notification (extra "openDownloads"), persist a
     * one-shot route flag. The web app pulls it via DbWorldDownload.consumePendingRoute()
     * on mount and on resume and navigates itself — robust for both a cold launch (SPA
     * still booting) and a warm app, with no fragile WebView eval timing.
     */
    private void handleOpenDownloads(Intent intent) {
        if (intent == null || !intent.getBooleanExtra("openDownloads", false)) return;
        try {
            getSharedPreferences(DbWorldDownloadPlugin.PREFS, MODE_PRIVATE)
                    .edit()
                    .putString(DbWorldDownloadPlugin.PREF_PENDING_ROUTE, "downloads")
                    .apply();
        } catch (Exception ignored) {}
    }

    // PHASE-0 THROWAWAY — remove after Phase 0. Proves the native SurfaceView + hidden-but-alive
    // WebView model. Launch: adb shell am start -n com.db.dbworld/.MainActivity -e hdrProbe "<hdr10-url>"
    private void maybeStartHdrProbe(Intent intent) {
        if ((getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) == 0
                || intent == null) return;
        String url = intent.getStringExtra("hdrProbe");
        if (url == null || url.isEmpty()) return;
        final android.webkit.WebView wv = getBridge().getWebView();
        com.db.dbworld.player.probe.WebviewHiddenProbe.INSTANCE.start(this, wv, url, n -> {
            wv.evaluateJavascript("console.log('probe-tick ' + " + n + ")", null);
            return kotlin.Unit.INSTANCE;
        });
    }

    @Override
    public void onResume() {
        super.onResume();
        applySystemBars();
    }

    /** Forward PiP enter/exit to the hybrid player so it can hide/show the React overlay. */
    @Override
    public void onPictureInPictureModeChanged(boolean isInPictureInPictureMode, @NonNull Configuration newConfig) {
        super.onPictureInPictureModeChanged(isInPictureInPictureMode, newConfig);
        try {
            PluginHandle h = getBridge().getPlugin("HybridPlayer");
            if (h != null && h.getInstance() instanceof HybridPlayerPlugin) {
                ((HybridPlayerPlugin) h.getInstance()).handlePipModeChanged(isInPictureInPictureMode);
            }
        } catch (Exception ignored) {}
        try {
            PluginHandle nh = getBridge().getPlugin("NativePlayer");
            if (nh != null && nh.getInstance() instanceof NativePlayerPlugin) {
                ((NativePlayerPlugin) nh.getInstance()).handlePipModeChanged(isInPictureInPictureMode);
            }
        } catch (Exception ignored) {}
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) applySystemBars();
    }

    public void setSystemBars(int color, boolean darkIcons, boolean fullscreen) {
        systemBarColor = color;
        darkSystemBarIcons = darkIcons;
        immersive = fullscreen;
        applySystemBars();
    }

    public int cssSystemBarInset(char edge) {
        if (immersive) return 0;
        float density = getResources().getDisplayMetrics().density;
        int pixels = switch (edge) {
            case 'l' -> systemBarInsets.left;
            case 't' -> systemBarInsets.top;
            case 'r' -> systemBarInsets.right;
            case 'b' -> systemBarInsets.bottom;
            default -> 0;
        };
        return Math.round(pixels / density);
    }

    @SuppressWarnings("deprecation")
    private void applySystemBars() {
        View content = findViewById(android.R.id.content);
        if (content == null) return;
        // Android 15 draws transparent bars over this inset surface instead of honoring bar colors.
        content.setBackgroundColor(immersive ? Color.TRANSPARENT : systemBarColor);
        getWindow().setStatusBarColor(Color.TRANSPARENT);
        getWindow().setNavigationBarColor(Color.TRANSPARENT);
        if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.Q) {
            getWindow().setStatusBarContrastEnforced(false);
            getWindow().setNavigationBarContrastEnforced(false);
        }
        WindowInsetsControllerCompat controller =
                WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        controller.setAppearanceLightStatusBars(darkSystemBarIcons);
        controller.setAppearanceLightNavigationBars(darkSystemBarIcons);
        controller.setSystemBarsBehavior(
                WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        if (immersive) controller.hide(WindowInsetsCompat.Type.systemBars());
        else controller.show(WindowInsetsCompat.Type.systemBars());
        ViewCompat.requestApplyInsets(content);
    }
}
