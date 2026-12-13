package com.db.dbworld.appupdate;

import android.app.DownloadManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.ActivityManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.PowerManager;
import android.os.StatFs;
import android.provider.Settings;
import android.util.Base64;
import android.webkit.WebView;

import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.FileProvider;

import com.db.dbworld.download.DownloadForegroundService;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.ByteArrayInputStream;
import java.io.FileInputStream;
import java.security.cert.CertificateFactory;
import java.security.MessageDigest;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;

@CapacitorPlugin(name = "AppUpdate")
public class AppUpdatePlugin extends Plugin {
    private static final String PREFS = "app_update_download";
    private static final String DOWNLOAD_ID = "download_id";
    private static final String VERSION = "version_code";
    private static final String CHECKSUM = "sha256";
    private static final String LAST_ERROR = "last_update_error";
    private static final String LAST_ERROR_AT = "last_update_error_at";

    private SharedPreferences preferences() {
        return getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private DownloadManager downloads() {
        DownloadManager manager = (DownloadManager) getContext().getSystemService(Context.DOWNLOAD_SERVICE);
        if (manager == null) throw new IllegalStateException("Android download service is unavailable");
        return manager;
    }

    private File apkFile(long version) {
        File directory = getContext().getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
        if (directory == null) throw new IllegalStateException("Download storage is unavailable");
        return new File(directory, "db-world-update-" + version + ".apk");
    }

    @PluginMethod
    public void stageLiveBundle(PluginCall call) {
        try {
            String bundleId = call.getString("bundleId");
            if (bundleId == null) throw new IllegalArgumentException("Bundle ID is required");
            LiveUpdateRecovery.stage(getContext(), bundleId);
            call.resolve();
        } catch (Exception e) {
            call.reject("Cannot stage live update: " + e.getMessage(), e);
        }
    }

    @PluginMethod
    public void liveBundleReady(PluginCall call) {
        try {
            LiveUpdateRecovery.ready(getContext(), getBridge().getServerBasePath());
            call.resolve();
        } catch (Exception e) {
            call.reject("Cannot record live update readiness: " + e.getMessage(), e);
        }
    }

    @SuppressWarnings("deprecation")
    @PluginMethod
    public void getLiveUpdateKey(PluginCall call) {
        try {
            String configured = getBridge().getConfig().getPluginConfiguration("LiveUpdate")
                    .getString("publicKey", null);
            if (configured == null || configured.isEmpty() || "DISABLED".equals(configured)) {
                throw new IllegalStateException("Live updates are not configured in this build");
            }
            String encoded = configured.replace("-----BEGIN PUBLIC KEY-----", "")
                    .replace("-----END PUBLIC KEY-----", "").replaceAll("\\s", "");
            byte[] configuredKey = Base64.decode(encoded, Base64.DEFAULT);
            PackageManager manager = getContext().getPackageManager();
            int flags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                    ? PackageManager.GET_SIGNING_CERTIFICATES : PackageManager.GET_SIGNATURES;
            PackageInfo installed = manager.getPackageInfo(getContext().getPackageName(), flags);
            Signature[] signatures = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                    ? (installed.signingInfo == null ? null : installed.signingInfo.getApkContentsSigners())
                    : installed.signatures;
            if (signatures == null || signatures.length != 1) {
                throw new IllegalStateException("The installed APK signer is unavailable");
            }
            byte[] signingKey = CertificateFactory.getInstance("X.509")
                    .generateCertificate(new ByteArrayInputStream(signatures[0].toByteArray()))
                    .getPublicKey().getEncoded();
            if (!Arrays.equals(configuredKey, signingKey)) {
                throw new IllegalStateException("Live update key does not match the installed APK signer");
            }
            String fingerprint = getBridge().getConfig().getPluginConfiguration("AppUpdate")
                    .getString("nativeFingerprint", null);
            if (fingerprint == null || !fingerprint.matches("[a-f0-9]{64}")) {
                throw new IllegalStateException("This build has no native compatibility fingerprint");
            }
            JSObject result = new JSObject();
            result.put("publicKey", Base64.encodeToString(signingKey, Base64.NO_WRAP));
            result.put("nativeFingerprint", fingerprint);
            call.resolve(result);
        } catch (Exception e) {
            call.reject("Cannot use live updates: " + e.getMessage(), e);
        }
    }

    /** App-scoped identity and device facts for the admin version-adoption dashboard. */
    @SuppressWarnings("deprecation")
    @PluginMethod
    public void getDeviceInfo(PluginCall call) {
        JSObject result = new JSObject();
        result.put("model", Build.MODEL);
        result.put("manufacturer", Build.MANUFACTURER);
        result.put("osVersion", Build.VERSION.RELEASE);
        result.put("sdkInt", Build.VERSION.SDK_INT);
        // Without a key the check-in falls back to install-id tracking; the other facts still report.
        try {
            String androidId = Settings.Secure.getString(
                    getContext().getContentResolver(), Settings.Secure.ANDROID_ID);
            if (androidId != null && !androidId.trim().isEmpty()) {
                byte[] digest = MessageDigest.getInstance("SHA-256").digest(
                        (getContext().getPackageName() + ":" + androidId).getBytes(StandardCharsets.UTF_8));
                StringBuilder key = new StringBuilder();
                for (byte value : digest) key.append(String.format(java.util.Locale.ROOT, "%02x", value & 0xff));
                result.put("deviceKey", key.toString());
            }
        } catch (Exception ignored) {
        }
        try {
            String fingerprint = getBridge().getConfig().getPluginConfiguration("AppUpdate")
                    .getString("nativeFingerprint", null);
            if (fingerprint != null && fingerprint.matches("[a-f0-9]{64}")) {
                result.put("nativeFingerprint", fingerprint);
            }
        } catch (Exception ignored) {
        }
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                PackageInfo webView = WebView.getCurrentWebViewPackage();
                if (webView != null) {
                    result.put("webViewVersion", trim(webView.versionName, 80));
                    result.put("webViewPackage", trim(webView.packageName, 120));
                }
            }
        } catch (Exception ignored) {
        }
        try {
            result.put("installPermission", Build.VERSION.SDK_INT < Build.VERSION_CODES.O
                    || getContext().getPackageManager().canRequestPackageInstalls() ? "granted" : "denied");
        } catch (Exception ignored) {
        }
        try {
            boolean notificationsEnabled = NotificationManagerCompat.from(getContext()).areNotificationsEnabled();
            result.put("notificationsEnabled", notificationsEnabled);
            JSObject channels = new JSObject();
            channels.put("active", notificationChannelStatus(DownloadForegroundService.CHANNEL_ID));
            channels.put("completed", notificationChannelStatus(DownloadForegroundService.COMPLETED_CHANNEL));
            channels.put("failed", notificationChannelStatus(DownloadForegroundService.FAILED_CHANNEL));
            result.put("notificationChannels", channels);
        } catch (Exception ignored) {
        }
        try {
            PowerManager power = (PowerManager) getContext().getSystemService(Context.POWER_SERVICE);
            if (power != null) result.put("batterySaver", power.isPowerSaveMode());
        } catch (Exception ignored) {
        }
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                ActivityManager activity = (ActivityManager) getContext().getSystemService(Context.ACTIVITY_SERVICE);
                if (activity != null) result.put("backgroundRestricted", activity.isBackgroundRestricted());
            }
        } catch (Exception ignored) {
        }
        try {
            result.put("freeStorageBytes", new StatFs(getContext().getFilesDir().getAbsolutePath()).getAvailableBytes());
        } catch (Exception ignored) {
        }
        String lastError = preferences().getString(LAST_ERROR, null);
        if (lastError != null && !lastError.isEmpty()) {
            result.put("lastUpdateError", lastError);
            long lastErrorAt = preferences().getLong(LAST_ERROR_AT, 0);
            if (lastErrorAt > 0) result.put("lastUpdateErrorAt", lastErrorAt);
        }
        call.resolve(result);
    }

    private String notificationChannelStatus(String id) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return "enabled";
        NotificationManager manager = getContext().getSystemService(NotificationManager.class);
        NotificationChannel channel = manager == null ? null : manager.getNotificationChannel(id);
        if (channel == null) return "missing";
        return channel.getImportance() == NotificationManager.IMPORTANCE_NONE ? "disabled" : "enabled";
    }

    private static String trim(String value, int max) {
        return value == null ? null : value.substring(0, Math.min(value.length(), max));
    }

    private void recordUpdateError(String code, String message) {
        String detail = code + ": " + (message == null ? "" : message.replaceAll("[\\r\\n]+", " ").trim());
        String saved = trim(detail, 400);
        if (saved.equals(preferences().getString(LAST_ERROR, ""))) return;
        preferences().edit()
                .putString(LAST_ERROR, saved)
                .putLong(LAST_ERROR_AT, System.currentTimeMillis())
                .apply();
    }

    private void clearUpdateError() {
        preferences().edit().remove(LAST_ERROR).remove(LAST_ERROR_AT).apply();
    }

    @PluginMethod
    public synchronized void downloadApk(PluginCall call) {
        String url = call.getString("url");
        Long version = UpdateVersion.code(call.getLong("versionCode"), call.getInt("versionCode"));
        String checksumArg = call.getString("sha256", "");
        String expectedSha256 = checksumArg == null ? "" : checksumArg.toLowerCase(java.util.Locale.ROOT);
        Uri uri = url == null ? null : Uri.parse(url);
        if (uri == null || !"https".equalsIgnoreCase(uri.getScheme()) || uri.getHost() == null
                || uri.getUserInfo() != null || version == null || version <= 0) {
            call.reject("A valid HTTPS URL and version code are required");
            return;
        }
        if (!expectedSha256.isEmpty() && !expectedSha256.matches("[a-f0-9]{64}")) {
            call.reject("A valid APK SHA-256 checksum is required");
            return;
        }
        try {
            long existingId = preferences().getLong(DOWNLOAD_ID, -1);
            long existingVersion = preferences().getLong(VERSION, -1);
            String existingChecksum = preferences().getString(CHECKSUM, "");
            if (existingId != -1 && existingVersion == version
                    && existingChecksum.equals(expectedSha256)) {
                JSObject state = downloadState();
                if (!"failed".equals(state.getString("status")) && !"none".equals(state.getString("status"))) {
                    call.resolve(state);
                    return;
                }
            }
            if (existingId != -1) downloads().remove(existingId);
            String fileName = "db-world-update-" + version + ".apk";
            File destinationDirectory = getContext().getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
            if (destinationDirectory != null) {
                File destination = new File(destinationDirectory, fileName);
                if (destination.exists() && !destination.delete()) {
                    call.reject("Could not replace the previous update. Remove the partial update and retry.",
                            "DOWNLOAD_REPLACE_FAILED");
                    recordUpdateError("DOWNLOAD_REPLACE_FAILED",
                            "Could not replace the previous update");
                    return;
                }
            }
            DownloadManager.Request request = new DownloadManager.Request(uri)
                    .setTitle("DB World update")
                    .setDescription("Downloading the Android update")
                    .setMimeType("application/vnd.android.package-archive")
                    .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                    .setDestinationInExternalFilesDir(getContext(), Environment.DIRECTORY_DOWNLOADS, fileName);
            request.setAllowedOverMetered(true);
            request.setAllowedOverRoaming(true);
            request.setAllowedNetworkTypes(DownloadManager.Request.NETWORK_WIFI
                    | DownloadManager.Request.NETWORK_MOBILE);
            long id = downloads().enqueue(request);
            if (!preferences().edit().putLong(DOWNLOAD_ID, id).putLong(VERSION, version)
                    .putString(CHECKSUM, expectedSha256).commit()) {
                downloads().remove(id);
                throw new IllegalStateException("Could not save update download state");
            }
            clearUpdateError();
            call.resolve(downloadState());
        } catch (Exception e) {
            recordUpdateError("DOWNLOAD_START_FAILED", e.getMessage());
            call.reject("Could not start update download: " + e.getMessage(), "DOWNLOAD_START_FAILED", e);
        }
    }

    @PluginMethod
    public void getDownload(PluginCall call) {
        try {
            call.resolve(downloadState());
        } catch (Exception e) {
            call.reject("Could not read update download state: " + e.getMessage(), e);
        }
    }

    private JSObject downloadState() {
        JSObject result = new JSObject();
        long id = preferences().getLong(DOWNLOAD_ID, -1);
        long version = preferences().getLong(VERSION, -1);
        if (id == -1) {
            result.put("status", "none");
            return result;
        }
        result.put("versionCode", version);
        try (Cursor cursor = downloads().query(new DownloadManager.Query().setFilterById(id))) {
            if (cursor == null || !cursor.moveToFirst()) {
                result.put("status", "failed");
                result.put("message", "The download is no longer available. Please try again.");
                recordUpdateError("DOWNLOAD_UNAVAILABLE", result.getString("message"));
                return result;
            }
            int status = cursor.getInt(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS));
            long total = cursor.getLong(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_TOTAL_SIZE_BYTES));
            long received = cursor.getLong(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR));
            result.put("downloadedBytes", received);
            result.put("totalBytes", total);
            if (total > 0) result.put("progress", Math.min(100, (int) (received * 100 / total)));
            switch (status) {
                case DownloadManager.STATUS_SUCCESSFUL:
                    result.put("status", apkFile(version).isFile() ? "ready" : "failed");
                    if (!apkFile(version).isFile()) {
                        result.put("message", "The downloaded update is missing. Please try again.");
                        recordUpdateError("DOWNLOAD_MISSING", result.getString("message"));
                    }
                    break;
                case DownloadManager.STATUS_FAILED:
                    addDownloadFailure(result, cursor);
                    recordUpdateError("DOWNLOAD_FAILED_" +
                            cursor.getInt(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_REASON)),
                            result.getString("message"));
                    break;
                case DownloadManager.STATUS_PAUSED:
                    addDownloadPaused(result, cursor);
                    break;
                default:
                    result.put("status", "downloading");
            }
        }
        return result;
    }

    private void addDownloadFailure(JSObject result, Cursor cursor) {
        int reason = cursor.getInt(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_REASON));
        result.put("status", "failed");
        result.put("failureReasonCode", reason);
        if (reason == DownloadManager.ERROR_INSUFFICIENT_SPACE || reason == DownloadManager.ERROR_DEVICE_NOT_FOUND) {
            result.put("failureReason", "storage");
            result.put("message", "There is not enough storage for the update. Free some space, then retry.");
        } else if (reason == DownloadManager.ERROR_TOO_MANY_REDIRECTS
                || reason == DownloadManager.ERROR_HTTP_DATA_ERROR
                || reason == DownloadManager.ERROR_UNHANDLED_HTTP_CODE) {
            result.put("failureReason", "server");
            result.put("message", "The update server could not complete the download. Please retry.");
        } else if (reason == DownloadManager.ERROR_CANNOT_RESUME) {
            result.put("failureReason", "restart");
            result.put("message", "Android could not resume this update. Restart the download.");
        } else if (reason == DownloadManager.ERROR_FILE_ERROR) {
            result.put("failureReason", "file");
            result.put("message", "Android could not save the update. Check storage, then retry.");
        } else {
            result.put("failureReason", "network");
            result.put("message", "The connection was interrupted. Reconnect, then retry.");
        }
    }

    private void addDownloadPaused(JSObject result, Cursor cursor) {
        int reason = cursor.getInt(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_REASON));
        result.put("status", "paused");
        result.put("pauseReasonCode", reason);
        if (reason == DownloadManager.PAUSED_QUEUED_FOR_WIFI) {
            result.put("pauseReason", "wifi");
            result.put("message", "Waiting for Wi-Fi. Connect to Wi-Fi to continue this update.");
        } else if (reason == DownloadManager.PAUSED_WAITING_TO_RETRY) {
            result.put("pauseReason", "network");
            result.put("message", "The connection is being retried. Keep an internet connection available.");
        } else if (reason == DownloadManager.PAUSED_WAITING_FOR_NETWORK) {
            result.put("pauseReason", "offline");
            result.put("message", "Waiting for an internet connection.");
        } else {
            result.put("pauseReason", "queued");
            result.put("message", "Android is waiting to continue the update.");
        }
    }

    @PluginMethod
    public void installDownloadedApk(PluginCall call) {
        try {
            if (!"ready".equals(downloadState().getString("status"))) {
                call.reject("The update is not ready to install");
                return;
            }
            long version = preferences().getLong(VERSION, -1);
            File apk = apkFile(version);
            try {
                verifyPackage(apk, version, preferences().getString(CHECKSUM, ""));
            } catch (Exception e) {
                downloads().remove(preferences().getLong(DOWNLOAD_ID, -1));
                preferences().edit().remove(DOWNLOAD_ID).remove(VERSION).remove(CHECKSUM).apply();
                recordUpdateError("INVALID_APK", e.getMessage());
                call.reject("Downloaded update failed package verification: " + e.getMessage(), "INVALID_APK", e);
                return;
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                    && !getContext().getPackageManager().canRequestPackageInstalls()) {
                Intent settings = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + getContext().getPackageName()))
                        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(settings);
                JSObject result = new JSObject();
                result.put("status", "needs_permission");
                call.resolve(result);
                return;
            }
            Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", apk);
            Intent intent = new Intent(Intent.ACTION_VIEW)
                    .setDataAndType(uri, "application/vnd.android.package-archive")
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            clearUpdateError();
            JSObject result = new JSObject();
            result.put("status", "installing");
            call.resolve(result);
        } catch (Exception e) {
            recordUpdateError("INSTALL_FAILED", e.getMessage());
            call.reject("Could not open the update installer: " + e.getMessage(), e);
        }
    }

    @SuppressWarnings("deprecation")
    private void verifyPackage(File apk, long expectedVersion, String expectedSha256) throws Exception {
        if (!expectedSha256.isEmpty() && !expectedSha256.equals(sha256(apk))) {
            throw new IllegalStateException("The downloaded APK checksum does not match the release");
        }
        PackageManager manager = getContext().getPackageManager();
        int flags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                ? PackageManager.GET_SIGNING_CERTIFICATES : PackageManager.GET_SIGNATURES;
        PackageInfo archive = manager.getPackageArchiveInfo(apk.getAbsolutePath(), flags);
        PackageInfo installed = manager.getPackageInfo(getContext().getPackageName(), flags);
        if (archive == null || !getContext().getPackageName().equals(archive.packageName)) {
            throw new IllegalStateException("The downloaded APK is not a DB World update");
        }
        long archiveVersion = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                ? archive.getLongVersionCode() : archive.versionCode;
        long installedVersion = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                ? installed.getLongVersionCode() : installed.versionCode;
        if (archiveVersion != expectedVersion || archiveVersion <= installedVersion) {
            throw new IllegalStateException("The downloaded APK version does not match the selected update");
        }
        Signature[] archiveSignatures = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                ? (archive.signingInfo == null ? null : archive.signingInfo.getApkContentsSigners()) : archive.signatures;
        Signature[] installedSignatures = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                ? (installed.signingInfo == null ? null : installed.signingInfo.getApkContentsSigners()) : installed.signatures;
        if (archiveSignatures == null || installedSignatures == null || archiveSignatures.length == 0
                || !sameSigners(archiveSignatures, installedSignatures)) {
            throw new IllegalStateException("The downloaded APK has a different signing certificate");
        }
    }

    private static boolean sameSigners(Signature[] left, Signature[] right) {
        Set<Signature> leftSet = new HashSet<>(Arrays.asList(left));
        Set<Signature> rightSet = new HashSet<>(Arrays.asList(right));
        return leftSet.equals(rightSet);
    }

    private static String sha256(File file) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        try (FileInputStream input = new FileInputStream(file)) {
            byte[] buffer = new byte[8192];
            int count;
            while ((count = input.read(buffer)) != -1) digest.update(buffer, 0, count);
        }
        StringBuilder hex = new StringBuilder(64);
        for (byte value : digest.digest()) hex.append(String.format(java.util.Locale.ROOT, "%02x", value & 0xff));
        return hex.toString();
    }
}
