package com.db.dbworld;

import android.graphics.Color;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "NativeAppearance")
public class NativeAppearancePlugin extends Plugin {
    private static final String PREFERENCES = "dbworld_privacy";
    private static final String LOCK_TIMEOUT = "lock_timeout_ms";

    @PluginMethod
    public void setSystemBars(PluginCall call) {
        String color = call.getString("color");
        if (color == null || !color.matches("#[0-9a-fA-F]{6}")) {
            call.reject("A six-digit RGB system-bar color is required");
            return;
        }
        if (!(getActivity() instanceof MainActivity)) {
            call.reject("The Android window is unavailable");
            return;
        }
        int parsedColor = Color.parseColor(color);
        boolean darkIcons = Boolean.TRUE.equals(call.getBoolean("darkIcons", false));
        boolean immersive = Boolean.TRUE.equals(call.getBoolean("immersive", false));
        MainActivity activity = (MainActivity) getActivity();
        activity.runOnUiThread(() -> {
            if (activity.isFinishing() || activity.isDestroyed()) {
                call.reject("The Android window is closing");
                return;
            }
            activity.setSystemBars(parsedColor, darkIcons, immersive);
            JSObject result = new JSObject();
            result.put("left", activity.cssSystemBarInset('l'));
            result.put("top", activity.cssSystemBarInset('t'));
            result.put("right", activity.cssSystemBarInset('r'));
            result.put("bottom", activity.cssSystemBarInset('b'));
            call.resolve(result);
        });
    }

    @PluginMethod
    public void getLockPreferences(PluginCall call) {
        JSObject result = new JSObject();
        result.put("timeoutMs", getContext().getSharedPreferences(PREFERENCES, 0)
                .getInt(LOCK_TIMEOUT, -1));
        call.resolve(result);
    }

    @PluginMethod
    public void setLockPreferences(PluginCall call) {
        Integer timeout = call.getInt("timeoutMs");
        if (timeout == null || (timeout != -1 && timeout != 0 && timeout != 60000 && timeout != 300000)) {
            call.reject("Choose Off, Immediately, 1 minute or 5 minutes");
            return;
        }
        if (!getContext().getSharedPreferences(PREFERENCES, 0).edit()
                .putInt(LOCK_TIMEOUT, timeout).commit()) {
            call.reject("Could not save app-lock settings");
            return;
        }
        JSObject result = new JSObject();
        result.put("timeoutMs", timeout);
        call.resolve(result);
    }
}
