package com.db.dbworld;

import android.content.Intent;
import android.content.res.Configuration;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.View;

import androidx.annotation.NonNull;

import com.db.dbworld.appupdate.AppUpdatePlugin;
import com.db.dbworld.appupdate.LiveUpdateRecovery;
import com.db.dbworld.download.DbWorldDownloadPlugin;
import com.db.dbworld.player.HybridPlayerPlugin;
import com.db.dbworld.player.NativePlayerPlugin;
import com.db.dbworld.vaultcrypto.VaultCryptoPlugin;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.PluginHandle;

public class MainActivity extends BridgeActivity {

    private final Handler immersiveHandler = new Handler(Looper.getMainLooper());

    @Override
    public void onCreate(Bundle savedInstanceState) {
        LiveUpdateRecovery.onStart(this);
        registerPlugin(DbWorldDownloadPlugin.class);
        registerPlugin(HybridPlayerPlugin.class);
        registerPlugin(AppUpdatePlugin.class);
        registerPlugin(VaultCryptoPlugin.class);
        registerPlugin(NativePlayerPlugin.class);
        super.onCreate(savedInstanceState);
        setImmersiveMode();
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
        if (intent == null) return;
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
        setImmersiveMode();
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
        if (hasFocus) setImmersiveMode();
    }

    /**
     * IMMERSIVE (not STICKY): the first edge-swipe only reveals the system bars without
     * sending a back-key event to the app. The back event fires only on the *second*
     * gesture while bars are visible — giving the expected "first swipe shows bars,
     * second swipe navigates" UX. The listener auto-rehides after 3 s of inactivity.
     */
    @SuppressWarnings("deprecation")
    private void setImmersiveMode() {
        immersiveHandler.removeCallbacksAndMessages(null);
        View decorView = getWindow().getDecorView();
        decorView.setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                        | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_IMMERSIVE);
        decorView.setOnSystemUiVisibilityChangeListener(visibility -> {
            if ((visibility & View.SYSTEM_UI_FLAG_HIDE_NAVIGATION) == 0) {
                // bars became visible — schedule auto-rehide after 3 s
                immersiveHandler.removeCallbacksAndMessages(null);
                immersiveHandler.postDelayed(this::setImmersiveMode, 3000);
            }
        });
    }
}
