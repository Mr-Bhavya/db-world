package com.db.dbworld.appupdate;

import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;
import android.util.Log;

import com.getcapacitor.plugin.WebView;

import java.io.File;

public final class LiveUpdateRecovery {
    private static final String PREFS = "live_update_recovery";
    private static final String PENDING = "pending";
    private static final String BOOTING = "booting";
    private static final String VERSION = "version";
    private static final String BLOCKED = "blocked";

    private LiveUpdateRecovery() {}

    enum StartupAction { CLEAR, START, ROLLBACK }

    static StartupAction startupAction(long stagedVersion, long installedVersion, boolean booting,
                                       String pending, String nextPath) {
        if (stagedVersion != installedVersion || pending == null || nextPath == null
                || !pending.equals(new File(nextPath).getName())) return StartupAction.CLEAR;
        return booting ? StartupAction.ROLLBACK : StartupAction.START;
    }

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    @SuppressWarnings("deprecation")
    private static long installedVersion(Context context) throws PackageManager.NameNotFoundException {
        android.content.pm.PackageInfo info = context.getPackageManager().getPackageInfo(context.getPackageName(), 0);
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.P ? info.getLongVersionCode() : info.versionCode;
    }

    public static void onStart(Context context) {
        SharedPreferences state = prefs(context);
        String pending = state.getString(PENDING, null);
        if (pending == null) return;
        try {
            String nextPath = context.getSharedPreferences(WebView.WEBVIEW_PREFS_NAME, Context.MODE_PRIVATE)
                    .getString(WebView.CAP_SERVER_PATH, "");
            StartupAction action = startupAction(state.getLong(VERSION, -1), installedVersion(context),
                    state.getBoolean(BOOTING, false), pending, nextPath);
            if (action == StartupAction.CLEAR) {
                if (!state.edit().remove(PENDING).remove(BOOTING).remove(VERSION).commit()) {
                    throw new IllegalStateException("Could not clear obsolete live update state");
                }
            } else if (action == StartupAction.ROLLBACK) {
                boolean reset = context.getSharedPreferences(WebView.WEBVIEW_PREFS_NAME, Context.MODE_PRIVATE)
                        .edit().putString(WebView.CAP_SERVER_PATH, "").commit();
                if (!reset) throw new IllegalStateException("Could not reset the web bundle");
                if (!state.edit().putString(BLOCKED, pending).remove(PENDING).remove(BOOTING).remove(VERSION).commit()) {
                    throw new IllegalStateException("Could not save live update rollback state");
                }
                Log.w("LiveUpdateRecovery", "Rolled back a live update that did not become ready");
            } else if (!state.edit().putBoolean(BOOTING, true).commit()) {
                throw new IllegalStateException("Could not save live update startup state");
            }
        } catch (PackageManager.NameNotFoundException e) {
            throw new IllegalStateException("Could not determine installed app version", e);
        }
    }

    public static void stage(Context context, String bundleId) throws PackageManager.NameNotFoundException {
        if (!bundleId.matches("[a-f0-9]{64}")) throw new IllegalArgumentException("Invalid bundle ID");
        if (bundleId.equals(prefs(context).getString(BLOCKED, null))) {
            throw new IllegalStateException("This bundle previously failed to start");
        }
        if (!prefs(context).edit().putString(PENDING, bundleId).putBoolean(BOOTING, false)
                .putLong(VERSION, installedVersion(context)).commit()) {
            throw new IllegalStateException("Could not save live update recovery state");
        }
    }

    static boolean isPendingBundleReady(String pending, boolean booting, String currentPath) {
        return pending != null && booting && currentPath != null
                && pending.equals(new File(currentPath).getName());
    }

    public static void ready(Context context, String currentPath) {
        SharedPreferences state = prefs(context);
        String pending = state.getString(PENDING, null);
        if (pending == null) return;
        if (!isPendingBundleReady(pending, state.getBoolean(BOOTING, false), currentPath)) {
            Log.w("LiveUpdateRecovery", "Readiness did not match the pending live update");
            return;
        }
        if (!state.edit().remove(PENDING).remove(BOOTING).remove(VERSION).commit()) {
            throw new IllegalStateException("Could not save live update readiness");
        }
    }
}
