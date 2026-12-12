package com.db.dbworld.download;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.location.LocationManager;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;

import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

/** Activity bridge only. Transfers, persistence and notifications belong to the service engine. */
@CapacitorPlugin(name = "DbWorldDownload", permissions = {
    @Permission(alias = "notifications", strings = {Manifest.permission.POST_NOTIFICATIONS}),
    @Permission(alias = "storage", strings = {Manifest.permission.WRITE_EXTERNAL_STORAGE})
})
public class DbWorldDownloadPlugin extends Plugin {
    public static final String PREFS = DownloadEngine.PREFS;
    public static final String PREF_PENDING_ROUTE = DownloadEngine.PREF_PENDING_ROUTE;
    public static final String ACTION_NOTIF = DownloadEngine.ACTION_NOTIF;
    private DownloadEngine engine;
    private final DownloadEngine.Events events = (name, value) -> notifyListeners(name, value);

    @Override public void load() {
        engine = DownloadEngine.get(getContext());
        engine.setEvents(events);
        DownloadRecoveryJob.schedule(getContext());
    }

    @Override protected void handleOnResume() {
        super.handleOnResume();
        if (engine != null && engine.hasRecoverableWork()) {
            try { DownloadForegroundService.start(getContext(), 1); }
            catch (RuntimeException e) { DownloadRecoveryJob.schedule(getContext()); }
        }
    }

    @Override protected void handleOnDestroy() {
        if (engine != null) engine.clearEvents(events);
        super.handleOnDestroy();
    }

    @PluginMethod public void ensurePermissions(PluginCall call) {
        if (!Boolean.TRUE.equals(call.getBoolean("request", true))) { call.resolve(permissionStatus()); return; }
        if (Build.VERSION.SDK_INT <= 28 && getPermissionState("storage") != PermissionState.GRANTED) {
            requestPermissionForAlias("storage", call, "storageResult");
        } else requestNotifications(call);
    }

    @PermissionCallback private void storageResult(PluginCall call) { requestNotifications(call); }

    @PluginMethod public void requestStoragePermission(PluginCall call) {
        if (Build.VERSION.SDK_INT > 28 || getPermissionState("storage") == PermissionState.GRANTED) {
            call.resolve(permissionStatus());
        } else {
            requestPermissionForAlias("storage", call, "storageOnlyResult");
        }
    }

    @PermissionCallback private void storageOnlyResult(PluginCall call) { call.resolve(permissionStatus()); }

    private void requestNotifications(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 33 && getPermissionState("notifications") != PermissionState.GRANTED) {
            requestPermissionForAlias("notifications", call, "permissionsResult");
        } else call.resolve(permissionStatus());
    }

    @PermissionCallback private void permissionsResult(PluginCall call) { call.resolve(permissionStatus()); }
    @PluginMethod public void getPermissionStatus(PluginCall call) { call.resolve(permissionStatus()); }
    @Override @PluginMethod public void checkPermissions(PluginCall call) { call.resolve(permissionStatus()); }

    private JSObject permissionStatus() {
        Context ctx = getContext();
        boolean notifications = NotificationManagerCompat.from(ctx).areNotificationsEnabled();
        boolean storage = Build.VERSION.SDK_INT >= 29 || granted(Manifest.permission.WRITE_EXTERNAL_STORAGE);
        boolean fine = granted(Manifest.permission.ACCESS_FINE_LOCATION);
        boolean coarse = granted(Manifest.permission.ACCESS_COARSE_LOCATION);
        PowerManager power = (PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
        LocationManager location = (LocationManager) ctx.getSystemService(Context.LOCATION_SERVICE);
        boolean services = false;
        if (location != null) {
            if (Build.VERSION.SDK_INT >= 28) services = location.isLocationEnabled();
            else services = location.isProviderEnabled(LocationManager.NETWORK_PROVIDER)
                    || location.isProviderEnabled(LocationManager.GPS_PROVIDER);
        }
        JSObject channels = new JSObject();
        channels.put("active", notifications && channelEnabled(DownloadForegroundService.CHANNEL_ID));
        channels.put("completed", notifications && channelEnabled(DownloadForegroundService.COMPLETED_CHANNEL));
        channels.put("failed", notifications && channelEnabled(DownloadForegroundService.FAILED_CHANNEL));
        JSObject status = new JSObject();
        status.put("notifications", notifications ? "granted" :
                Build.VERSION.SDK_INT >= 33 ? getPermissionState("notifications").toString() : "denied");
        status.put("storage", storage ? "granted" : getPermissionState("storage").toString());
        status.put("storageRequired", Build.VERSION.SDK_INT <= 28);
        status.put("downloads", storage ? "granted" : "denied");
        status.put("batteryOptimization", power != null && power.isIgnoringBatteryOptimizations(ctx.getPackageName())
                ? "unrestricted" : "optimized");
        status.put("installation", Build.VERSION.SDK_INT < 26 || ctx.getPackageManager().canRequestPackageInstalls()
                ? "granted" : "denied");
        status.put("location", fine || coarse ? "granted" : "denied");
        status.put("locationAccuracy", fine ? "precise" : coarse ? "approximate" : "none");
        status.put("locationServicesEnabled", services);
        status.put("notificationChannels", channels);
        status.put("downloadDirectory", "Downloads/Db-world");
        return status;
    }

    private boolean granted(String permission) {
        return ContextCompat.checkSelfPermission(getContext(), permission) == PackageManager.PERMISSION_GRANTED;
    }

    private boolean channelEnabled(String id) {
        if (Build.VERSION.SDK_INT < 26) return true;
        NotificationManager manager = getContext().getSystemService(NotificationManager.class);
        NotificationChannel channel = manager == null ? null : manager.getNotificationChannel(id);
        return channel == null || channel.getImportance() != NotificationManager.IMPORTANCE_NONE;
    }

    @PluginMethod public void openSettings(PluginCall call) {
        String section = call.getString("section", "app");
        Intent intent;
        switch (section) {
            case "notifications":
                intent = Build.VERSION.SDK_INT >= 26 ? new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                        .putExtra(Settings.EXTRA_APP_PACKAGE, getContext().getPackageName()) : appSettings();
                break;
            case "location": intent = new Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS); break;
            case "battery":
                intent = Build.VERSION.SDK_INT >= 23
                        ? new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                                Uri.parse("package:" + getContext().getPackageName()))
                        : new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
                break;
            case "power-saver":
                intent = Build.VERSION.SDK_INT >= 21
                        ? new Intent(Settings.ACTION_BATTERY_SAVER_SETTINGS)
                        : appSettings();
                break;
            case "installation":
                intent = Build.VERSION.SDK_INT >= 26 ? new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + getContext().getPackageName())) : appSettings();
                break;
            case "app": intent = appSettings(); break;
            default: call.reject("Unknown settings section"); return;
        }
        boolean opened = false;
        boolean directPrompt = "battery".equals(section) && Build.VERSION.SDK_INT >= 23;
        try {
            getContext().startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            opened = true;
        } catch (RuntimeException first) {
            try {
                Intent fallback = "battery".equals(section)
                        ? new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)
                        : appSettings();
                getContext().startActivity(fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                opened = true;
                directPrompt = false;
            } catch (RuntimeException ignored) { }
        }
        JSObject result = new JSObject();
        result.put("opened", opened);
        result.put("section", section);
        result.put("directPrompt", directPrompt);
        call.resolve(result);
    }

    private Intent appSettings() {
        return new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                Uri.parse("package:" + getContext().getPackageName()));
    }

    @PluginMethod public void startDownload(PluginCall call) { engine.startDownload(call); }
    @PluginMethod public void saveDocument(PluginCall call) { engine.saveDocument(call); }
    @PluginMethod public void openFile(PluginCall call) { engine.openFile(call); }
    @PluginMethod public void downloadFileExists(PluginCall call) { engine.downloadFileExists(call); }
    @PluginMethod public void pauseDownload(PluginCall call) { engine.pauseDownload(call); }
    @PluginMethod public void resumeDownload(PluginCall call) { engine.resumeDownload(call); }
    @PluginMethod public void cancelDownload(PluginCall call) { engine.cancelDownload(call); }
    @PluginMethod public void retryDownload(PluginCall call) { engine.retryDownload(call); }
    @PluginMethod public void deleteDownload(PluginCall call) { engine.deleteDownload(call); }
    @PluginMethod public void setNetworkPolicy(PluginCall call) { engine.setNetworkPolicy(call); }
    @PluginMethod public void getSettings(PluginCall call) { engine.getSettings(call); }
    @PluginMethod public void setConcurrentLimit(PluginCall call) { engine.setConcurrentLimit(call); }
    @PluginMethod public void consumePendingRoute(PluginCall call) { engine.consumePendingRoute(call); }
    @PluginMethod public void listDownloads(PluginCall call) { engine.listDownloads(call); }
}
