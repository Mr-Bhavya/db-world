package com.db.dbworld.download;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.util.Base64;

import androidx.annotation.NonNull;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.security.SecureRandom;
import java.util.HashMap;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;

/**
 * Application-context transfer engine, owned by a foreground service or a constrained recovery
 * job. Activity bridges only attach event listeners. All queue mutations and poll ticks are
 * serialized, and metadata is authoritative across process death.
 */
final class DownloadEngine {

    interface Events { void emit(String event, JSObject value); }
    @android.annotation.SuppressLint("StaticFieldLeak") // Stores only the application context; bridge listeners detach.
    private static DownloadEngine instance;
    static synchronized DownloadEngine get(Context context) {
        if (instance == null) instance = new DownloadEngine(context.getApplicationContext());
        return instance;
    }
    private final Context context;
    private volatile Events events;
    private volatile boolean permittedToRun;
    void setEvents(Events value) { events = value; }
    void clearEvents(Events value) { if (events == value) events = null; }
    private Context getContext() { return context; }
    private void notifyListeners(String event, JSObject value) {
        Events listener = events;
        if (listener != null) {
            try { listener.emit(event, value); }
            catch (RuntimeException e) { android.util.Log.w(TAG, "Activity listener unavailable", e); }
        }
    }

    private static final String TAG               = "DbWorldDownload";
    private static final int    DEFAULT_CONCURRENT = 1;
    private static final int    MAX_CONCURRENT     = 1;

    public  static final String PREFS              = "dbworld_downloads_prefs";
    public  static final String PREF_PENDING_ROUTE = "pending_route";
    private static final String PREF_WIFI_ONLY     = "wifi_only";
    private static final String PREF_CONCURRENT     = "concurrent_limit";
    private static final String PREF_SECRET        = "aria2_rpc_secret";

    /** Notification-action + FGS-timeout broadcast. Carries "action"
     *  (PAUSE/RESUME/CANCEL/RETRY/PAUSE_ALL) and, for per-download actions, "gid". */
    public  static final String ACTION_NOTIF       = "com.db.dbworld.DOWNLOAD_NOTIF_ACTION";

    private Aria2Daemon       daemon;
    private DownloadMetaStore store;
    private File              downloadDir;
    private File              sessionFile;
    private volatile String   initError = null;

    private final ExecutorService          ioExecutor = Executors.newSingleThreadExecutor();
    private final ScheduledExecutorService poller     = Executors.newSingleThreadScheduledExecutor(r -> {
        Thread t = new Thread(r, "dbworld-aria2-poll");
        t.setDaemon(true);
        return t;
    });
    private ScheduledFuture<?> pollFuture;
    /** Suppresses decaying-speed events until aria2 reflects a requested pause. */
    private final Set<String> pausing = java.util.Collections.newSetFromMap(new ConcurrentHashMap<>());

    private ConnectivityManager.NetworkCallback netCallback;

    /** Dispatches a notification button tap (Pause/Resume/Cancel/Retry) or the FGS PauseAll timeout. */
    void handleNotifAction(Intent intent) {
        if (daemon == null) return;
        String action = intent.getStringExtra("action");
        if (action == null) return;
        String gid = intent.getStringExtra("gid");
        android.util.Log.i(TAG, "notif action: " + action + " gid=" + gid);
        if ("PAUSE_ALL".equals(action)) {
            runIo(() -> {
                try { daemon.rpc().pauseAll(); daemon.rpc().saveSession(); } catch (Exception ignored) {}
                startPolling();
            });
            return;
        }
        if (gid == null) return;
        switch (action) {
            case "PAUSE":  runAction(() -> pauseGid(gid));  break;
            case "RESUME": runAction(() -> resumeGid(gid)); break;
            case "CANCEL": runIo(() -> cancelGid(gid)); break;
            case "RETRY":  runIo(() -> {
                try { retryGid(gid); } catch (Exception e) {
                    store.patch(gid, map("status", "failed", "errorMessage", "Retry failed: " + e.getMessage()));
                    JSONObject failed = store.get(gid);
                    if (failed != null) {
                        emit("downloadError", failed, null);
                        DownloadNotifier.showError(context, gid, failed.optString("title", "Download"));
                    }
                }
            }); break;
            default: break;
        }
    }

    // ─── lifecycle ──────────────────────────────────────────────────────────

    private DownloadEngine(Context context) {
        this.context = context;
        // Never let init throw out of load(): Capacitor would drop the plugin and every call
        // would fail with the opaque "not implemented on android". Surface real errors via initError.
        try {
            store       = new DownloadMetaStore(new File(getContext().getFilesDir(), "dbworld_downloads.json"));
            downloadDir = downloadDir();
            sessionFile = new File(getContext().getFilesDir(), "aria2.session");
            daemon      = new Aria2Daemon(getContext(), getOrCreateSecret(), downloadDir, sessionFile);
            for (JSONObject meta : store.all()) {
                if (!meta.has("manualPaused")) {
                    store.patch(meta.optString("gid"), map("manualPaused", "paused".equals(meta.optString("status"))));
                }
                if ("pending".equals(meta.optString("status")) || "running".equals(meta.optString("status"))) {
                    store.patch(meta.optString("gid"), map("status", "paused", "interrupted", true,
                            "errorMessage", "Transfer interrupted. Automatic recovery is scheduled."));
                }
            }

        } catch (Throwable t) {
            initError = t.getClass().getSimpleName() + ": " + t.getMessage();
            android.util.Log.e(TAG, "aria2 init failed in load(): " + initError, t);
        }
    }

    void start() {
        permittedToRun = true;
        registerNetworkCallback();
        runIo(() -> {
            try {
                permittedToRun = true;
                if (!daemon.ensureStarted(concurrentLimit())) throw new IOException("Download engine unavailable for this device");
                reconcileOnStartup();
                recoverQueue();
                applyPolicyNow();
                startPolling();
            } catch (Exception e) {
                interruptNow("Download engine unavailable: " + e.getMessage());
                DownloadForegroundService.stop(context);
            }
        });
    }

    void interrupt(String reason) {
        permittedToRun = false;
        runIo(() -> interruptNow(reason));
    }

    private void interruptNow(String reason) {
        interruptNow(reason, true);
    }

    void serviceStopped() {
        runIo(() -> interruptNow("Download service stopped while idle.", false));
    }

    private void interruptNow(String reason, boolean markPolicyPausedInterrupted) {
        permittedToRun = false;
        stopPolling();
        try { if (daemon != null) daemon.rpc().pauseAll(); } catch (Exception ignored) {}
        try {
            if (store != null) {
                for (JSONObject m : store.all()) {
                    if (!isTerminal(m.optString("status")) && !m.optBoolean("manualPaused")
                            && (markPolicyPausedInterrupted || !m.optBoolean("policyPaused"))) {
                        String gid = m.optString("gid");
                        store.patch(gid, map("status", "paused", "interrupted", true, "errorMessage", reason));
                        emit("downloadStateChanged", store.get(gid), null);
                    }
                }
            }
        } catch (RuntimeException e) {
            android.util.Log.e(TAG, "Could not persist interrupted download state", e);
        } finally {
            if (daemon != null) daemon.shutdown();
            unregisterNetworkCallback();
            DownloadRecoveryJob.schedule(context);
        }
    }

    boolean hasRecoverableWork() {
        if (store == null) return false;
        for (JSONObject m : store.all()) {
            if (DownloadPolicy.recoverable(m.optString("status"), m.optBoolean("manualPaused"))) return true;
        }
        return false;
    }

    synchronized boolean isPolling() { return pollFuture != null && !pollFuture.isCancelled(); }

    private interface CheckedAction { void run() throws Exception; }
    private void runAction(CheckedAction action) {
        runIo(() -> {
            try { action.run(); }
            catch (Exception e) { android.util.Log.e(TAG, "Notification action failed", e); }
        });
    }

    private JSONObject requireMeta(String gid) {
        JSONObject meta = store.get(gid);
        if (meta == null) throw new IllegalArgumentException("Unknown downloadId");
        return meta;
    }

    private boolean ownedPath(String path) {
        try {
            return path != null && !path.isEmpty() && new File(path).getCanonicalPath()
                    .startsWith(downloadDir.getCanonicalPath() + File.separator);
        } catch (IOException e) { return false; }
    }

    private void ensureSpace(File staging, long bytes, boolean reservePublish) throws IOException {
        long required = DownloadPolicy.requiredSpace(bytes, reservePublish);
        if (staging.getUsableSpace() < required) throw new IOException("Not enough device storage. Free space and retry.");
        File external = Environment.getExternalStorageDirectory();
        if (external.getUsableSpace() < DownloadPolicy.requiredSpace(bytes, false)) {
            throw new IOException("Not enough space in Downloads. Free space and retry.");
        }
    }

    private String policyBlockReason() {
        ConnectivityManager manager = (ConnectivityManager) context.getSystemService(Context.CONNECTIVITY_SERVICE);
        if (manager == null || manager.getActiveNetwork() == null) return "offline";
        NetworkCapabilities capabilities = manager.getNetworkCapabilities(manager.getActiveNetwork());
        if (capabilities == null || !capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                || !capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)) return "offline";
        if (isWifiOnly() && !isUnmetered()) return "wifi-only";
        android.os.PowerManager power = (android.os.PowerManager) context.getSystemService(Context.POWER_SERVICE);
        if (power != null && power.isPowerSaveMode()) return "battery-saver";
        Intent battery = context.registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
        if (battery == null) return null;
        int level = battery.getIntExtra(android.os.BatteryManager.EXTRA_LEVEL, -1);
        int scale = battery.getIntExtra(android.os.BatteryManager.EXTRA_SCALE, 100);
        boolean plugged = battery.getIntExtra(android.os.BatteryManager.EXTRA_PLUGGED, 0) != 0;
        return plugged || level < 0 || scale <= 0 || level * 100L > scale * 15L ? null : "low-battery";
    }

    private void applyPolicyNow() throws IOException {
        String blockReason = permittedToRun ? policyBlockReason() : "service-restricted";
        boolean allow = permittedToRun && blockReason == null;
        Map<String, JSONObject> live = liveStatuses();
        for (JSONObject m : store.all()) {
            String gid = m.optString("gid");
            if (isTerminal(m.optString("status"))) continue;
            JSONObject state = live.get(gid);
            if (state == null) continue;
            boolean paused = "paused".equals(state.optString("status"));
            if (!allow || m.optBoolean("manualPaused")) {
                if (!paused) daemon.rpc().pause(gid);
                store.patch(gid, map(
                        "policyPaused", !allow && !m.optBoolean("manualPaused"),
                        "policyReason", !allow && !m.optBoolean("manualPaused") ? blockReason : ""));
            } else if (paused) {
                daemon.rpc().unpause(gid);
                store.patch(gid, map("status", "pending", "policyPaused", false,
                        "policyReason", "", "interrupted", false));
            }
        }
    }

    private void recoverQueue() throws Exception {
        Map<String, JSONObject> live = liveStatuses();
        for (JSONObject m : store.all()) {
            String gid = m.optString("gid");
            if (isTerminal(m.optString("status"))) continue;
            if (!ownedPath(m.optString("path"))) {
                try { daemon.rpc().forceRemove(gid); } catch (IOException ignored) { }
                store.patch(gid, map("status", "failed", "errorMessage",
                        "Legacy public file retained. Retry to use private staging."));
                continue;
            }
            if (m.optBoolean("transferComplete")) { finalizeComplete(gid, new JSONObject()); continue; }
            if (live.containsKey(gid)) continue;
            JSONObject opts = new JSONObject();
            opts.put("gid", gid);
            opts.put("out", m.optString("fileName"));
            opts.put("dir", m.optString("dir"));
            opts.put("pause", "true");
            String checksum = m.optString("checksum");
            if (!checksum.isEmpty()) { opts.put("checksum", checksum); opts.put("check-integrity", "true"); }
            daemon.rpc().addUri(m.optString("url"), opts);
        }
        daemon.rpc().saveSession();
    }

    // ─── startDownload ──────────────────────────────────────────────────────

    @PluginMethod
    public void startDownload(PluginCall call) {
        final String url      = call.getString("url");
        String fileNameArg    = call.getString("fileName", "download");
        final String title    = call.getString("title", fileNameArg);
        final String thumb    = orEmpty(call.getString("thumbnailUrl", ""));
        final String mediaId  = orEmpty(call.getString("mediaFileId", ""));
        final String recordId = orEmpty(call.getString("recordId", ""));
        final String mimeArg  = orEmpty(call.getString("mimeType", ""));
        final String requestId = orEmpty(call.getString("requestId", ""));
        final String source = orEmpty(call.getString("source", "cinema"));
        final String jobId = orEmpty(call.getString("jobId", ""));

        if (url == null || !(url.startsWith("https://") || url.startsWith("http://"))) {
            call.reject("An HTTP or HTTPS URL is required"); return;
        }
        final String fileName = (fileNameArg == null || fileNameArg.isEmpty()) ? "download" : fileNameArg;
        if (!DownloadPolicy.safeFileName(fileName)) { call.reject("Invalid fileName"); return; }
        final String checksum = call.getString("checksum", "");
        if (!DownloadPolicy.validChecksum(checksum)) { call.reject("checksum must be sha-256=<64 hex characters>"); return; }
        final String mime     = mimeArg.isEmpty() ? guessMime(fileName) : mimeArg;

        runIo(() -> {
            try {
                // De-dup against an existing record for the same file.
                JSONObject existing = store.findByFileName(fileName);
                if (existing != null) {
                    String s = existing.optString("status", "");
                    String gid = existing.optString("gid", "");
                    if ("success".equals(s) && publishedFileExists(existing)) {
                        JSObject r = new JSObject();
                        r.put("downloadId", gid); r.put("queued", false); r.put("alreadyDownloaded", true);
                        call.resolve(r); return;
                    }
                    if ("pending".equals(s) || "running".equals(s) || "paused".equals(s)) {
                        JSObject r = new JSObject();
                        r.put("downloadId", gid); r.put("alreadyActive", true);
                        r.put("queued", "pending".equals(s));
                        call.resolve(r); return;
                    }
                    store.patch(gid, map("url", url, "status", "failed"));
                    String retry = retryGid(gid);
                    JSObject result = new JSObject();
                    result.put("downloadId", retry);
                    result.put("queued", true);
                    call.resolve(result);
                    return;
                }

                if (Build.VERSION.SDK_INT <= 28 && ContextCompat.checkSelfPermission(context,
                        Manifest.permission.WRITE_EXTERNAL_STORAGE) != android.content.pm.PackageManager.PERMISSION_GRANTED) {
                    call.reject("Storage permission is required on Android 9 and earlier.");
                    return;
                }
                startForegroundServiceSafe(1);
                if (!daemon.ensureStarted(concurrentLimit())) {
                    call.reject(initError != null ? initError : "Download engine unavailable");
                    return;
                }
                String policyReason = policyBlockReason();
                boolean startPaused = !permittedToRun || policyReason != null;
                String gid = java.util.UUID.randomUUID().toString().replace("-", "").substring(0, 16);
                File staging = new File(downloadDir, gid);
                if (!staging.mkdirs() && !staging.isDirectory()) throw new IOException("Cannot create download staging directory");
                ensureSpace(staging, Math.max(0L, call.getLong("bytesTotal", 0L)), true);

                JSONObject opts = new JSONObject();
                opts.put("gid", gid);
                opts.put("out", fileName);
                opts.put("dir", staging.getAbsolutePath());
                opts.put("pause", "true");
                if (!checksum.isEmpty()) { opts.put("checksum", checksum); opts.put("check-integrity", "true"); }

                JSONObject meta = new JSONObject();
                meta.put("gid", gid);
                meta.put("url", url);
                meta.put("fileName", fileName);
                meta.put("title", title);
                meta.put("thumbnailUrl", thumb);
                meta.put("mediaFileId", mediaId);
                meta.put("recordId", recordId);
                meta.put("mimeType", mime);
                meta.put("requestId", requestId);
                meta.put("source", source);
                meta.put("jobId", jobId);
                meta.put("dir", staging.getAbsolutePath());
                meta.put("path", new File(staging, fileName).getAbsolutePath());
                meta.put("owned", true);
                meta.put("checksum", checksum);
                meta.put("checksumVerified", false);
                meta.put("manualPaused", false);
                meta.put("policyPaused", startPaused);
                meta.put("policyReason", startPaused ? (policyReason == null ? "service-restricted" : policyReason) : "");
                meta.put("status", startPaused ? "paused" : "pending");
                meta.put("bytesTotal", 0);
                meta.put("localUri", "");
                meta.put("addedAt", System.currentTimeMillis());
                store.upsert(gid, meta);
                DownloadRecoveryJob.schedule(context);
                daemon.rpc().addUri(url, opts);
                if (!startPaused) daemon.rpc().unpause(gid);
                daemon.rpc().saveSession();
                emit("downloadAdded", meta, null);
                startPolling();

                JSObject r = new JSObject();
                r.put("downloadId", gid); r.put("queued", true);
                call.resolve(r);
            } catch (Exception e) {
                android.util.Log.e(TAG, "startDownload failed: " + e.getMessage(), e);
                call.reject("Failed to start download: " + e.getMessage());
            }
        });
    }

    // Document Wallet direct save (not an aria2 transfer).

    /**
     * Writes already-in-hand bytes (base64) into the public Downloads/Db-world collection
     * and returns a shareable URI. Unlike {@link #startDownload}, this bypasses aria2: the wallet has
     * already fetched + decrypted the (authenticated, per-user) file into the WebView, so there is no
     * URL for the native daemon to fetch. Small documents only: the payload is held in memory.
     *
     * <p>API 29+: temp-file → {@link MediaStorePublisher#publish} → {@code content://} URI (visible in
     * the Files app, no storage permission). API <= 28: copies to the public Downloads/Db-world path
     * and returns a {@code file://} URI.
     */
    @PluginMethod
    public void saveDocument(PluginCall call) {
        final String base64   = call.getString("data");
        final String nameArg  = orEmpty(call.getString("fileName", "document"));
        final String mimeArg  = orEmpty(call.getString("mimeType", ""));
        if (base64 == null || base64.isEmpty()) { call.reject("data is required"); return; }
        final String fileName = nameArg.isEmpty() ? "document" : nameArg;
        if (!DownloadPolicy.safeFileName(fileName)) { call.reject("Invalid fileName"); return; }
        final String mime     = mimeArg.isEmpty() ? guessMime(fileName) : mimeArg;

        runIo(() -> {
            File tmp = null;
            try {
                byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
                ensureSpace(downloadDir, bytes.length, true);
                Uri resultUri;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    tmp = File.createTempFile("wallet_", ".tmp", getContext().getCacheDir());
                    try (FileOutputStream out = new FileOutputStream(tmp)) { out.write(bytes); }
                    resultUri = MediaStorePublisher.publish(getContext(), tmp, fileName, mime);
                } else {
                    tmp = File.createTempFile("wallet_", ".tmp", downloadDir);
                    try (FileOutputStream out = new FileOutputStream(tmp)) { out.write(bytes); }
                    resultUri = MediaStorePublisher.publishLegacy(context, tmp, fileName, mime);
                }
                JSObject r = new JSObject();
                r.put("uri", resultUri.toString());
                r.put("mimeType", mime);
                call.resolve(r);
            } catch (Exception e) {
                android.util.Log.e(TAG, "saveDocument failed: " + e.getMessage(), e);
                call.reject("saveDocument failed: " + e.getMessage());
            } finally {
                if (tmp != null) //noinspection ResultOfMethodCallIgnored
                    tmp.delete();
            }
        });
    }

    /**
     * Opens a previously-saved file in the user's default viewer via ACTION_VIEW. Accepts a
     * {@code content://} URI (opened directly) or a {@code file://} URI (re-wrapped through our
     * FileProvider so it's shareable on API 24+).
     */
    @PluginMethod
    public void openFile(PluginCall call) {
        final String uriStr  = call.getString("uri");
        final String mimeArg = orEmpty(call.getString("mimeType", ""));
        if (uriStr == null || uriStr.isEmpty()) { call.reject("uri is required"); return; }
        try {
            Uri uri  = Uri.parse(uriStr);
            String mime = mimeArg.isEmpty() ? guessMime(uriStr) : mimeArg;
            if ("file".equals(uri.getScheme())) {
                File f = new File(uri.getPath());
                uri = FileProvider.getUriForFile(getContext(),
                        getContext().getPackageName() + ".fileprovider", f);
            }
            Intent view = new Intent(Intent.ACTION_VIEW);
            view.setDataAndType(uri, mime);
            view.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(view);
            call.resolve();
        } catch (Exception e) {
            android.util.Log.e(TAG, "openFile failed: " + e.getMessage(), e);
            call.reject("openFile failed: " + e.getMessage());
        }
    }

    @PluginMethod
    public void downloadFileExists(PluginCall call) {
        if (store == null) { call.reject(initError != null ? initError : "Download queue unavailable"); return; }
        final String gid = call.getString("downloadId");
        if (gid == null) { call.reject("downloadId required"); return; }
        runIo(() -> {
            JSONObject meta = store.get(gid);
            boolean exists = meta != null && publishedFileExists(meta);
            if (meta != null && "success".equals(meta.optString("status", "")) && !exists) {
                store.remove(gid);
                emitRemoved(gid);
            }
            JSObject result = new JSObject();
            result.put("exists", exists);
            call.resolve(result);
        });
    }

    // ─── queue actions ──────────────────────────────────────────────────────

    @PluginMethod
    public void pauseDownload(PluginCall call)  { withGid(call, this::pauseGid); }

    @PluginMethod
    public void resumeDownload(PluginCall call) { withGid(call, this::resumeGid); }

    @PluginMethod
    public void cancelDownload(PluginCall call) { withGid(call, this::cancelGid); }

    @PluginMethod
    public void retryDownload(PluginCall call) {
        final String gid = call.getString("downloadId");
        if (gid == null) { call.reject("downloadId required"); return; }
        runIo(() -> {
            try {
                String newGid = retryGid(gid);
                JSObject r = new JSObject();
                r.put("downloadId", newGid);
                call.resolve(r);
            } catch (Exception e) {
                android.util.Log.e(TAG, "retry failed: " + e.getMessage(), e);
                call.reject("Retry failed: " + e.getMessage());
            }
        });
    }

    // Internal actions shared by the @PluginMethods above and the notification buttons.
    // Each runs on the io thread (via withGid/runIo/receiver) and is self-contained + throw-safe.

    private void pauseGid(String gid) throws Exception {
        pausing.add(gid); // stop the poller emitting progress for it right away
        requireMeta(gid);
        store.patch(gid, map("manualPaused", true, "status", "paused",
                "policyPaused", false, "policyReason", "", "interrupted", false));
        if (daemon.isRunning()) { daemon.rpc().pause(gid); daemon.rpc().saveSession(); }
        emit("downloadStateChanged", store.get(gid), null);
        startPolling();
    }

    private void resumeGid(String gid) throws Exception {
        requireMeta(gid);
        pausing.remove(gid);
        startForegroundServiceSafe(1);
        store.patch(gid, map("manualPaused", false, "interrupted", false, "errorMessage", ""));
        String blockReason = policyBlockReason();
        if (blockReason != null) {
            store.patch(gid, map("status", "paused", "policyPaused", true, "policyReason", blockReason));
            emit("downloadStateChanged", store.get(gid), null);
            return;
        }
        if (!daemon.ensureStarted(concurrentLimit())) throw new IOException("Download engine unavailable");
        recoverQueue();
        applyPolicyNow();
        daemon.rpc().saveSession();
        startPolling();
    }

    /** Stop the transfer but keep a CANCELLED record (partial retained) so it's redownloadable. */
    private void cancelGid(String gid) {
        pausing.remove(gid);
        try { daemon.rpc().remove(gid); } catch (Exception ignored) {}
        store.patch(gid, map("status", "cancelled"));
        try { daemon.rpc().saveSession(); } catch (Exception ignored) {}
        DownloadNotifier.cancel(getContext(), gid);
        JSONObject m = store.get(gid);
        if (m != null) emit("downloadStateChanged", m, null);
    }

    /** Persist the retry before asking aria2 to requeue it; retain its partial and stable id. */
    private String retryGid(String gid) throws Exception {
        JSONObject meta = store.get(gid);
        if (meta == null) throw new IllegalStateException("unknown downloadId");
        if ("success".equals(meta.optString("status"))) return gid;
        if (meta.optBoolean("transferComplete") && ownedPath(meta.optString("path"))
                && new File(meta.optString("path")).isFile()) {
            startForegroundServiceSafe(1);
            store.patch(gid, map("status", "pending", "errorMessage", "", "manualPaused", false));
            finalizeComplete(gid, new JSONObject());
            return gid;
        }
        String url = meta.optString("url", "");
        if (url.isEmpty()) throw new IllegalStateException("no URL on record to retry");
        String fileName = meta.optString("fileName", "download");
        if (!DownloadPolicy.safeFileName(fileName)) throw new IOException("Invalid legacy file name; original public data was retained");
        startForegroundServiceSafe(1);
        if (!daemon.ensureStarted(concurrentLimit())) {
            throw new IllegalStateException(initError != null ? initError : "Download engine unavailable");
        }
        JSONObject opts = new JSONObject();
        opts.put("out", fileName);
        File staging = new File(downloadDir, gid);
        if (ownedPath(meta.optString("path"))) staging = new File(meta.optString("dir"));
        if (!staging.mkdirs() && !staging.isDirectory()) throw new IOException("Cannot create staging directory");
        ensureSpace(staging, Math.max(0, meta.optLong("bytesTotal") - new File(staging, fileName).length()), true);
        opts.put("dir", staging.getAbsolutePath());
        opts.put("pause", "true");
        String checksum = meta.optString("checksum");
        if (!checksum.isEmpty()) { opts.put("checksum", checksum); opts.put("check-integrity", "true"); }
        try { daemon.rpc().removeDownloadResult(gid); } catch (Exception ignored) {}
        DownloadNotifier.cancel(getContext(), gid);
        opts.put("gid", gid);
        store.patch(gid, map("status", "pending", "localUri", "", "owned", true,
                "path", new File(staging, fileName).getAbsolutePath(), "dir", staging.getAbsolutePath(),
                "manualPaused", false, "interrupted", false, "errorMessage", "",
                "transferComplete", false, "checksumVerified", false));
        DownloadRecoveryJob.schedule(context);
        daemon.rpc().addUri(url, opts);
        applyPolicyNow();
        daemon.rpc().saveSession();

        JSONObject fresh = store.get(gid);
        if (fresh != null) emit("downloadStateChanged", fresh, null);
        startPolling();
        return gid;
    }

    @PluginMethod
    public void deleteDownload(PluginCall call) {
        final String gid = call.getString("downloadId");
        final boolean deleteFile = Boolean.TRUE.equals(call.getBoolean("deleteFile", true));
        if (gid == null) { call.reject("downloadId required"); return; }
        runIo(() -> {
            try {
                JSONObject meta = store.get(gid);
                // Stop it if still live, then drop aria2's record.
                try { daemon.rpc().forceRemove(gid); } catch (Exception ignored) {}
                try { daemon.rpc().removeDownloadResult(gid); } catch (Exception ignored) {}
                if (deleteFile && meta != null) {
                    String localUri = meta.optString("localUri", "");
                    if (meta.optBoolean("owned") && !localUri.isEmpty()) MediaStorePublisher.delete(getContext(), localUri);
                    String pendingUri = meta.optString("pendingUri");
                    if (meta.optBoolean("owned") && !pendingUri.isEmpty()) MediaStorePublisher.delete(context, pendingUri);
                    String path = meta.optString("path", "");
                    if (ownedPath(path)) {
                        //noinspection ResultOfMethodCallIgnored
                        File staged = new File(path);
                        if (staged.exists() && !staged.delete()) throw new IOException("Could not delete the private staging file");
                        //noinspection ResultOfMethodCallIgnored
                        new File(path + ".aria2").delete(); // aria2 control file
                    }
                }
                pausing.remove(gid);
                store.remove(gid);
                DownloadNotifier.cancel(getContext(), gid);
                emitRemoved(gid);
                call.resolve();
            } catch (Exception e) {
                android.util.Log.e(TAG, "delete failed: " + e.getMessage(), e);
                call.reject("Delete failed: " + e.getMessage());
            }
        });
    }

    // ─── settings ─────────────────────────────────────────────────────────────

    @PluginMethod
    public void setNetworkPolicy(PluginCall call) {
        boolean wifiOnly = Boolean.TRUE.equals(call.getBoolean("wifiOnly", false));
        prefs().edit().putBoolean(PREF_WIFI_ONLY, wifiOnly).apply();
        runIo(() -> {
            try {
                if (daemon != null && daemon.isRunning()) {
                    applyPolicyNow();
                    startPolling();
                }
                DownloadRecoveryJob.schedule(context);
            } catch (Exception e) { call.reject("Network policy failed: " + e.getMessage()); return; }
            call.resolve();
        });
    }

    @PluginMethod
    public void getSettings(PluginCall call) {
        JSObject r = new JSObject();
        r.put("wifiOnly", isWifiOnly());
        r.put("concurrentLimit", concurrentLimit());
        r.put("maxConcurrentLimit", MAX_CONCURRENT);
        call.resolve(r);
    }

    @PluginMethod
    public void setConcurrentLimit(PluginCall call) {
        Integer limit = call.getInt("limit");
        if (limit == null) { call.reject("limit required"); return; }
        int n = Math.max(1, Math.min(MAX_CONCURRENT, limit));
        prefs().edit().putInt(PREF_CONCURRENT, n).apply();
        runIo(() -> {
            try {
                if (daemon != null && daemon.isRunning()) {
                    JSONObject o = new JSONObject();
                    o.put("max-concurrent-downloads", String.valueOf(n));
                    daemon.rpc().changeGlobalOption(o);
                    startPolling(); // a freed slot may start a queued item
                }
            } catch (Exception ignored) {}
            JSObject r = new JSObject();
            r.put("concurrentLimit", n);
            call.resolve(r);
        });
    }

    @PluginMethod
    public void consumePendingRoute(PluginCall call) {
        SharedPreferences p = prefs();
        String route = p.getString(PREF_PENDING_ROUTE, null);
        if (route != null) p.edit().remove(PREF_PENDING_ROUTE).apply();
        JSObject r = new JSObject();
        r.put("route", route == null ? "" : route);
        call.resolve(r);
    }

    // ─── listDownloads ────────────────────────────────────────────────────────

    @PluginMethod
    public void listDownloads(PluginCall call) {
        if (store == null) { call.reject(initError != null ? initError : "Download queue unavailable"); return; }
        runIo(() -> {
            try {
                Map<String, JSONObject> live = liveStatuses();
                JSArray list = new JSArray();
                for (JSONObject meta : store.all()) {
                    String gid    = meta.optString("gid", "");
                    String status = meta.optString("status", "");
                    // Drop completed entries whose published file no longer exists.
                    if ("success".equals(status) && !publishedFileExists(meta)) {
                        store.remove(gid);
                        DownloadNotifier.cancel(getContext(), gid);
                        continue;
                    }
                    list.put(toDto(meta, live.get(gid)));
                }
                JSObject r = new JSObject();
                r.put("downloads", list);
                call.resolve(r);
            } catch (Exception e) {
                // Even if aria2 isn't reachable, return whatever durable history we have.
                android.util.Log.w(TAG, "listDownloads live query failed: " + e.getMessage());
                JSArray list = new JSArray();
                for (JSONObject meta : store.all()) {
                    if ("success".equals(meta.optString("status", "")) && !publishedFileExists(meta)) {
                        store.remove(meta.optString("gid", ""));
                        continue;
                    }
                    list.put(toDto(meta, null));
                }
                JSObject r = new JSObject();
                r.put("downloads", list);
                call.resolve(r);
            }
        });
    }

    // ─── 1 Hz poller (live progress + completion detection) ─────────────────────

    private synchronized void startPolling() {
        if (pollFuture != null && !pollFuture.isCancelled()) return;
        pollFuture = poller.scheduleWithFixedDelay(() -> runIo(this::pollTick), 0, 1, TimeUnit.SECONDS);
    }

    private synchronized void stopPolling() {
        if (pollFuture != null) { pollFuture.cancel(false); pollFuture = null; }
    }

    private void pollTick() {
        try {
            if (daemon == null || !permittedToRun) return;
            if (!daemon.isRunning()) {
                if (!daemon.ensureStarted(concurrentLimit())) throw new IOException("Download engine stopped");
                recoverQueue();
            }
            applyPolicyNow();
            Aria2Rpc rpc = daemon.rpc();
            JSONArray active  = rpc.tellActive(Aria2Rpc.POLL_KEYS);
            JSONArray waiting = rpc.tellWaiting(0, 1000, Aria2Rpc.POLL_KEYS);
            JSONArray stopped = rpc.tellStopped(0, 100, Aria2Rpc.POLL_KEYS);

            int activeCount = active.length();
            int waitingRunnable = 0; // Queued work also requires service ownership.

            for (int i = 0; i < active.length(); i++) {
                JSONObject o = active.optJSONObject(i);
                if (o == null) continue;
                String gid = o.optString("gid", "");
                JSONObject meta = store.get(gid);
                if (meta == null) continue;
                long total = o.optLong("totalLength");
                long completed = o.optLong("completedLength");
                if (downloadDir.getUsableSpace() < DownloadPolicy.requiredTransferSpace(total, completed)) {
                    throw new IOException("Not enough storage for staging and publishing. Free space and resume.");
                }
                ensureSpace(downloadDir, total, false);
                store.patch(gid, map("bytesDownloaded", o.optLong("completedLength")));
                if (pausing.contains(gid)) continue;
                if (!"running".equals(meta.optString("status")) || meta.optLong("bytesTotal", 0) == 0) {
                    store.patch(gid, map("status", "running", "bytesTotal", o.optLong("totalLength", 0)));
                    meta = store.get(gid);
                }
                emit("downloadProgress", meta, o);
                renderNotif(gid, meta, o, "running");
            }

            for (int i = 0; i < waiting.length(); i++) {
                JSONObject o = waiting.optJSONObject(i);
                if (o == null) continue;
                String gid = o.optString("gid", "");
                pausing.remove(gid); // no longer actively downloading
                String js = mapAriaStatus(o.optString("status", "waiting"));
                if ("pending".equals(js)) waitingRunnable++;
                JSONObject meta = store.get(gid);
                if (meta == null) continue;
                if (!js.equals(meta.optString("status"))) {
                    store.patch(gid, map("status", js, "bytesTotal", o.optLong("totalLength", 0)));
                    meta = store.get(gid);
                    emit("downloadStateChanged", meta, o);
                }
                if ("paused".equals(js)) renderNotif(gid, meta, o, "paused");
                else DownloadNotifier.cancel(getContext(), gid); // queued → no ongoing notification
            }

            for (int i = 0; i < stopped.length(); i++) {
                JSONObject o = stopped.optJSONObject(i);
                if (o == null) continue;
                String gid = o.optString("gid", "");
                pausing.remove(gid);
                JSONObject meta = store.get(gid);
                if (meta == null || isTerminal(meta.optString("status", ""))) continue;
                String ast = o.optString("status", "");
                if ("complete".equals(ast))      finalizeComplete(gid, o);
                else if ("error".equals(ast))    finalizeError(gid, o);
                else if ("removed".equals(ast))  finalizeRemoved(gid);
            }

            // Foreground service reflects only actively-downloading items.
            if (activeCount + waitingRunnable > 0) DownloadForegroundService.updateCount(getContext(), activeCount + waitingRunnable);
            else if (DownloadForegroundService.isRunning()) DownloadForegroundService.stop(getContext());

            // Stop polling when nothing is downloading or queued to run (paused items don't
            // change on their own; resume / network callbacks restart polling).
            if (activeCount + waitingRunnable == 0) stopPolling();
        } catch (Throwable t) {
            android.util.Log.w(TAG, "poll tick failed: " + t.getMessage());
            interruptNow("Download interrupted: " + t.getMessage());
            DownloadForegroundService.stop(context);
        }
    }

    /** Build/refresh a per-download progress notification from a live aria2 status object. */
    private void renderNotif(String gid, JSONObject meta, JSONObject o, String status) {
        long total = o.optLong("totalLength", 0);
        long done  = o.optLong("completedLength", 0);
        long speed = o.optLong("downloadSpeed", 0);
        int progress = total > 0 ? (int) Math.min(100, done * 100 / total) : 0;
        String title = meta.optString("title", meta.optString("fileName", "Download"));
        DownloadNotifier.showProgress(getContext(), gid, title, status, progress, speed, done, total,
                meta.optString("policyReason", ""));
    }

    // ─── completion / publishing ────────────────────────────────────────────

    private void finalizeComplete(String gid, JSONObject live) {
        JSONObject meta = store.get(gid);
        if (meta == null) return;
        String fileName = meta.optString("fileName", "download");
        String mime     = meta.optString("mimeType", guessMime(fileName));
        String path     = meta.optString("path", new File(downloadDir, fileName).getAbsolutePath());
        long total = live.optLong("totalLength", meta.optLong("bytesTotal", 0));

        if (!ownedPath(path)) {
            store.patch(gid, map("status", "failed", "errorMessage", "Legacy public file retained. Retry to use private staging."));
            return;
        }
        store.patch(gid, map("transferComplete", true, "bytesTotal", total));
        final Uri published;
        try {
            File source = new File(path);
            if (!source.isFile()) throw new IOException("Completed staging file is missing");
            ensureSpace(source.getParentFile(), source.length(), false);
            Uri recovered = MediaStorePublisher.recoverPublished(context, meta.optString("pendingUri"), source.length());
            published = recovered != null ? recovered : Build.VERSION.SDK_INT >= 29
                    ? MediaStorePublisher.publish(context, source, fileName, mime,
                        uri -> store.patch(gid, map("pendingUri", uri)))
                    : MediaStorePublisher.publishLegacy(context, source, fileName, mime);
        } catch (Exception e) {
            store.patch(gid, map("status", "failed", "errorMessage", "Could not save to Downloads/Db-world: " + e.getMessage()));
            JSONObject failed = store.get(gid);
            emit("downloadError", failed, null);
            emit("downloadStateChanged", failed, null);
            DownloadNotifier.showError(context, gid, meta.optString("title", fileName));
            return;
        }
        long completedAt = System.currentTimeMillis();
        store.patch(gid, map(
                "status", "success",
                "localUri", published.toString(),
                "pendingUri", "",
                "checksumVerified", !meta.optString("checksum").isEmpty(),
                "errorMessage", "",
                "interrupted", false,
                "bytesTotal", total,
                "completedAt", completedAt,
                "durationMs", Math.max(0, completedAt - meta.optLong("addedAt", completedAt))));
        try { daemon.rpc().removeDownloadResult(gid); } catch (Exception ignored) {}

        JSONObject fresh = store.get(gid);
        if (fresh != null) {
            emit("downloadComplete", fresh, null);
            emit("downloadStateChanged", fresh, null);
        }
        DownloadNotifier.showComplete(getContext(), gid, meta.optString("title", fileName), total);
        if (!new File(path).delete()) android.util.Log.w(TAG, "Published download retained a private staging copy");
    }

    private void finalizeError(String gid, JSONObject live) {
        store.patch(gid, map("status", "failed", "errorMessage", live.optString("errorMessage", "")));
        try { daemon.rpc().removeDownloadResult(gid); } catch (Exception ignored) {}
        JSONObject m = store.get(gid);
        if (m != null) {
            emit("downloadError", m, null);
            DownloadNotifier.showError(getContext(), gid, m.optString("title", m.optString("fileName", "Download")));
        }
    }

    private void finalizeRemoved(String gid) {
        store.patch(gid, map("status", "cancelled"));
        try { daemon.rpc().removeDownloadResult(gid); } catch (Exception ignored) {}
        DownloadNotifier.cancel(getContext(), gid);
        JSONObject m = store.get(gid);
        if (m != null) emit("downloadStateChanged", m, null);
    }

    // ─── startup reconcile (re-link session ↔ metadata) ─────────────────────────

    /**
     * After aria2 reloads its saved session, re-link each reloaded download to our stored
     * metadata by on-disk path, including an already-running daemon after process recreation.
     */
    private void reconcileOnStartup() throws IOException {
        Aria2Rpc rpc = daemon.rpc();
        reconcileList(rpc.tellActive(Aria2Rpc.FULL_KEYS));
        reconcileList(rpc.tellWaiting(0, 1000, Aria2Rpc.FULL_KEYS));
    }

    private void reconcileList(JSONArray arr) {
        for (int i = 0; i < arr.length(); i++) {
            JSONObject o = arr.optJSONObject(i);
            if (o == null) continue;
            String gid  = o.optString("gid", "");
            String path = firstFilePath(o);
            if (path == null || path.isEmpty()) continue;
            String storedGid = store.gidForPath(path);
            if (storedGid != null && !storedGid.equals(gid)) {
                store.rekey(storedGid, gid);
            } else if (storedGid == null && store.get(gid) == null) {
                // Retain an orphan record before recovery checks its ownership.
                try {
                    JSONObject meta = new JSONObject();
                    String fileName = new File(path).getName();
                    meta.put("gid", gid);
                    meta.put("fileName", fileName);
                    meta.put("title", fileName);
                    meta.put("path", path);
                    meta.put("dir", downloadDir.getAbsolutePath());
                    meta.put("mimeType", guessMime(fileName));
                    meta.put("status", mapAriaStatus(o.optString("status", "waiting")));
                    meta.put("bytesTotal", o.optLong("totalLength", 0));
                    meta.put("localUri", "");
                    meta.put("addedAt", System.currentTimeMillis());
                    meta.put("url", firstUri(o));
                    store.upsert(gid, meta);
                } catch (Exception ignored) {}
            }
        }
    }

    // ─── DTO / events ────────────────────────────────────────────────────────

    private JSObject toDto(JSONObject meta, JSONObject live) {
        String gid;
        String status;
        long completed, total, speed;
        if (live != null && !isTerminal(meta.optString("status")) && !"complete".equals(live.optString("status"))) {
            gid    = live.optString("gid", meta.optString("gid", ""));
            status = DownloadPolicy.visibleStatus(meta.optString("status", "pending"),
                    mapAriaStatus(live.optString("status", meta.optString("status", "pending"))));
            total     = live.optLong("totalLength", meta.optLong("bytesTotal", 0));
            completed = live.optLong("completedLength", 0);
            speed     = live.optLong("downloadSpeed", 0);
        } else {
            gid    = meta.optString("gid", "");
            status = meta.optString("status", "pending");
            total     = meta.optLong("bytesTotal", 0);
            completed = "success".equals(status) ? total : meta.optLong("bytesDownloaded");
            speed     = 0;
        }
        int progress = total > 0 ? (int) Math.min(100, completed * 100 / total)
                                 : ("success".equals(status) ? 100 : 0);
        // Same smoothed speed the notification uses, so the in-app ETA and the shade agree.
        long etaSpeed = gid.isEmpty() ? speed : DownloadNotifier.peekSpeed(gid, speed);
        long eta = (etaSpeed > 0 && total > completed) ? (total - completed) / etaSpeed : -1;
        String localUri = meta.optString("localUri", "");
        boolean done = "success".equals(status);
        int connections = live != null ? live.optInt("connections", 0) : 0;

        JSObject o = new JSObject();
        o.put("downloadId",       gid);
        o.put("title",            meta.optString("title", meta.optString("fileName", "Download")));
        o.put("fileName",         meta.optString("fileName", "download"));
        o.put("status",           status);
        o.put("progress",         progress);
        o.put("bytesDownloaded",  completed);
        o.put("bytesTotal",       total);
        o.put("speedBytesPerSec", speed);
        o.put("etaSeconds",       eta);
        o.put("localUri",         localUri);
        o.put("playableUri",      localUri);
        o.put("mimeType",         meta.optString("mimeType", ""));
        o.put("thumbnailUrl",     meta.optString("thumbnailUrl", ""));
        o.put("mediaFileId",      meta.optString("mediaFileId", ""));
        o.put("recordId",         meta.optString("recordId", ""));
        o.put("requestId",        meta.optString("requestId", ""));
        o.put("source",           meta.optString("source", "cinema"));
        o.put("jobId",            meta.optString("jobId", ""));
        if ("failed".equals(status)) {
            String code = live != null ? live.optString("errorCode", "") : "";
            o.put("errorMessage", !meta.optString("errorMessage").isEmpty() ? meta.optString("errorMessage") :
                "3".equals(code) ? "The file is unavailable. Prepare it again."
                : "9".equals(code) ? "There is not enough device storage. Free some space and retry."
                : "24".equals(code) ? "The server refused access. Prepare a fresh download link."
                : "The device transfer failed (code " + code + "). Check connectivity and retry.");
        }
        o.put("connections",      connections);
        o.put("addedAt",          meta.optLong("addedAt", 0));
        o.put("completedAt",      meta.optLong("completedAt", 0));
        o.put("durationMs",       meta.optLong("durationMs", 0));
        o.put("canPlay",          done && !localUri.isEmpty());
        o.put("interrupted", meta.optBoolean("interrupted"));
        o.put("pauseReason", meta.optBoolean("manualPaused") ? "manual" :
                meta.optBoolean("interrupted") ? "interrupted" : meta.optBoolean("policyPaused") ? "policy" : "");
        o.put("policyReason", meta.optString("policyReason", ""));
        o.put("checksumVerified", meta.optBoolean("checksumVerified"));
        if (meta.optBoolean("interrupted")) o.put("errorMessage", meta.optString("errorMessage"));
        return o;
    }

    private void emit(String event, JSONObject meta, JSONObject live) {
        notifyListeners(event, toDto(meta, live));
    }

    private void emitRemoved(String gid) {
        JSObject o = new JSObject();
        o.put("downloadId", gid);
        notifyListeners("downloadRemoved", o);
    }

    private static String mapAriaStatus(String s) {
        if (s == null) return "pending";
        switch (s) {
            case "active":   return "running";
            case "waiting":  return "pending";
            case "paused":   return "paused";
            case "complete": return "success";
            case "error":    return "failed";
            case "removed":  return "cancelled";
            default:         return "pending";
        }
    }

    private static boolean isTerminal(String jsStatus) {
        return "success".equals(jsStatus) || "failed".equals(jsStatus) || "cancelled".equals(jsStatus);
    }

    // ─── foreground service ─────────────────────────────────────────────────

    /** Start the FGS from a context we believe is foreground; never let it crash the caller. */
    private void startForegroundServiceSafe(int count) {
        try {
            DownloadForegroundService.start(getContext(), count);
            permittedToRun = true;
        } catch (Exception e) {
            DownloadRecoveryJob.schedule(context);
            throw new IllegalStateException("Android could not start the download service. Open the app and retry.", e);
        }
    }

    // ─── network policy (wifi-only) ─────────────────────────────────────────

    private void registerNetworkCallback() {
        if (netCallback != null) return;
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return; // registerDefaultNetworkCallback: API 24+
        try {
            ConnectivityManager cm = (ConnectivityManager) getContext().getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm == null) return;
            netCallback = new ConnectivityManager.NetworkCallback() {
                @Override public void onAvailable(@NonNull Network n) { applyWifiPolicy(); }
                @Override public void onLost(@NonNull Network n)      { applyWifiPolicy(); }
                @Override public void onCapabilitiesChanged(@NonNull Network n, @NonNull NetworkCapabilities c) { applyWifiPolicy(); }
            };
            cm.registerDefaultNetworkCallback(netCallback);
        } catch (Exception e) {
            android.util.Log.w(TAG, "network callback registration failed: " + e.getMessage());
        }
    }

    private void unregisterNetworkCallback() {
        if (netCallback == null) return;
        try {
            ConnectivityManager cm = (ConnectivityManager) getContext().getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm != null) cm.unregisterNetworkCallback(netCallback);
        } catch (Exception ignored) {}
        netCallback = null;
    }

    /** When wifi-only is on: pause on metered/lost networks, resume on an unmetered (wifi) one. */
    private void applyWifiPolicy() {
        runIo(() -> {
            try {
                if (!permittedToRun || daemon == null || !daemon.isRunning()) return;
                applyPolicyNow();
                startPolling();
            } catch (Exception e) { interruptNow("Network policy interrupted: " + e.getMessage()); }
        });
    }

    private boolean isUnmetered() {
        try {
            ConnectivityManager cm = (ConnectivityManager) getContext().getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm == null) return false;
            Network n = cm.getActiveNetwork();
            if (n == null) return false;
            NetworkCapabilities c = cm.getNetworkCapabilities(n);
            return c != null && c.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED);
        } catch (Exception e) {
            return false;
        }
    }

    // ─── queries / helpers ──────────────────────────────────────────────────

    private Map<String, JSONObject> liveStatuses() throws IOException {
        Map<String, JSONObject> m = new HashMap<>();
        if (!permittedToRun || daemon == null || !daemon.isRunning()) return m;
        Aria2Rpc rpc = daemon.rpc();
        collect(m, rpc.tellActive(Aria2Rpc.POLL_KEYS));
        collect(m, rpc.tellWaiting(0, 1000, Aria2Rpc.POLL_KEYS));
        collect(m, rpc.tellStopped(0, 1000, Aria2Rpc.POLL_KEYS));
        return m;
    }

    private static void collect(Map<String, JSONObject> m, JSONArray a) {
        for (int i = 0; i < a.length(); i++) {
            JSONObject o = a.optJSONObject(i);
            if (o == null) continue;
            String gid = o.optString("gid", null);
            if (gid != null) m.put(gid, o);
        }
    }

    private static String firstFilePath(JSONObject status) {
        JSONArray files = status.optJSONArray("files");
        if (files == null || files.length() == 0) return null;
        JSONObject f = files.optJSONObject(0);
        return f == null ? null : f.optString("path", null);
    }

    private static String firstUri(JSONObject status) {
        JSONArray files = status.optJSONArray("files");
        if (files == null || files.length() == 0) return "";
        JSONObject f = files.optJSONObject(0);
        if (f == null) return "";
        JSONArray uris = f.optJSONArray("uris");
        if (uris == null || uris.length() == 0) return "";
        JSONObject u = uris.optJSONObject(0);
        return u == null ? "" : u.optString("uri", "");
    }

    private interface GidAction { void run(String gid) throws Exception; }

    /** Runs an aria2 action for the call's downloadId on the io thread, then resolves. */
    private void withGid(PluginCall call, GidAction action) {
        final String gid = call.getString("downloadId");
        if (gid == null) { call.reject("downloadId required"); return; }
        if (daemon == null) { call.reject(initError != null ? initError : "Download engine unavailable"); return; }
        runIo(() -> {
            try {
                action.run(gid);
                call.resolve();
            } catch (Exception e) {
                android.util.Log.e(TAG, "action failed for " + gid + ": " + e.getMessage(), e);
                call.reject("Action failed: " + e.getMessage());
            }
        });
    }

    private void runIo(Runnable r) { ioExecutor.execute(r); }

    private static Map<String, Object> map(Object... kv) {
        HashMap<String, Object> m = new HashMap<>();
        for (int i = 0; i + 1 < kv.length; i += 2) m.put((String) kv[i], kv[i + 1]);
        return m;
    }

    private static String orEmpty(String s) { return s == null ? "" : s; }

    /** Never stage in public storage or overwrite legacy public files. */
    private File downloadDir() {
        File dir = new File(getContext().getFilesDir(), "download-staging");
        if (!dir.exists()) //noinspection ResultOfMethodCallIgnored
            dir.mkdirs();
        return dir;
    }

    private boolean publishedFileExists(JSONObject meta) {
        String localUri = meta.optString("localUri", "");
        if (localUri.isEmpty()) return !"success".equals(meta.optString("status"));
        if (localUri.startsWith("content://")) {
            try (android.os.ParcelFileDescriptor pfd =
                         getContext().getContentResolver().openFileDescriptor(Uri.parse(localUri), "r")) {
                return pfd != null;
            } catch (Exception e) {
                return false;
            }
        }
        return new File(localUri.replace("file://", "")).exists();
    }

    private String getOrCreateSecret() {
        SharedPreferences p = prefs();
        String s = p.getString(PREF_SECRET, null);
        if (s == null || s.isEmpty()) {
            byte[] b = new byte[16];
            new SecureRandom().nextBytes(b);
            StringBuilder sb = new StringBuilder();
            for (byte x : b) sb.append(String.format("%02x", x));
            s = sb.toString();
            p.edit().putString(PREF_SECRET, s).apply();
        }
        return s;
    }

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private boolean isWifiOnly() { return prefs().getBoolean(PREF_WIFI_ONLY, false); }

    private int concurrentLimit() {
        int n = prefs().getInt(PREF_CONCURRENT, DEFAULT_CONCURRENT);
        return Math.max(1, Math.min(MAX_CONCURRENT, n));
    }

    private static String guessMime(String fileName) {
        String f = fileName.toLowerCase(java.util.Locale.ROOT);
        if (f.endsWith(".mp4"))  return "video/mp4";
        if (f.endsWith(".mkv"))  return "video/x-matroska";
        if (f.endsWith(".webm")) return "video/webm";
        if (f.endsWith(".avi"))  return "video/x-msvideo";
        if (f.endsWith(".mov"))  return "video/quicktime";
        if (f.endsWith(".m4v"))  return "video/x-m4v";
        if (f.endsWith(".mp3"))  return "audio/mpeg";
        if (f.endsWith(".m4a"))  return "audio/mp4";
        return "application/octet-stream";
    }
}
